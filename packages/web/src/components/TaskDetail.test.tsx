// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../App";
import { TaskDetail } from "./TaskDetail";

class FakeEventSource {
  static last: FakeEventSource | undefined;
  onopen: (() => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  close() {
    this.closed = true;
  }
  emit(data: object) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
}

const event = (id: number, eventType: string, payload: object) => ({ id, sequence: id, eventType, payload });

let api: Record<string, unknown>;
const fetchMock = vi.fn((url: string) =>
  Promise.resolve(url in api ? new Response(JSON.stringify(api[url])) : new Response("{}", { status: 404 })),
);

beforeEach(() => {
  api = {
    "/api/tasks/7": {
      id: 7,
      title: "Add greeting",
      description: "Say hello.",
      status: "review",
      priority: "high",
      plan: "1. Write hello.txt",
      readinessStatus: "needs_info",
      readinessReasons: ["Which greeting?"],
      prUrl: "https://github.com/o/demo/pull/3",
    },
    "/api/tasks/7/runs": [
      { id: 1, stage: "planning", status: "succeeded", cost: 0.5, tokens: 100, exitReason: null },
      { id: 2, stage: "implementing", status: "running", cost: null, tokens: null, exitReason: null },
    ],
    "/api/tasks/7/approvals": [{ id: 1, decision: "approve", comment: "go", createdAt: "2026-12-20T10:00:00Z" }],
    "/api/runs/1/events": [event(1, "assistant", { message: "Planning" })],
    "/api/runs/2/events": [
      event(2, "tool_use", { tool: "Write", input: { file: "hello.txt" } }),
      event(3, "assistant", { message: "Done" }),
    ],
  };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  location.hash = "";
});

const runLog = (id: number) => within(screen.getByRole("group", { name: `Run ${String(id)}` }));

it("shows description, plan, approvals, PR link and cost per run and in total", async () => {
  render(<TaskDetail taskId={7} />);
  expect(await screen.findByRole("heading", { name: "Add greeting" })).toBeTruthy();
  expect(screen.getByText("Say hello.")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Plan" })).getByText("1. Write hello.txt")).toBeTruthy();
  expect(screen.getByText("Readiness: needs_info")).toBeTruthy();
  expect(screen.getByText("Which greeting?")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Approvals" })).getByText(/approve .*: go/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Pull request" }).getAttribute("href")).toBe("https://github.com/o/demo/pull/3");
  expect(screen.getByText("review · high · $0.50")).toBeTruthy();
  expect(screen.getByText("planning · succeeded · $0.50 · 100 tokens")).toBeTruthy();
});

it("hides plan, approvals and PR link when the task has none", async () => {
  api["/api/tasks/7"] = { ...(api["/api/tasks/7"] as object), plan: null, prUrl: null };
  api["/api/tasks/7/approvals"] = [];
  render(<TaskDetail taskId={7} />);
  await screen.findByRole("heading", { name: "Add greeting" });
  expect(screen.queryByRole("region", { name: "Plan" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Approvals" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Pull request" })).toBeNull();
});

it("shows each run's events in order", async () => {
  render(<TaskDetail taskId={7} />);
  await waitFor(() => {
    expect(runLog(2).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      'tool_use Write {"file":"hello.txt"}',
      "assistant Done",
    ]);
  });
  expect(runLog(1).getByText("Planning")).toBeTruthy();
});

it("appends live events of its runs and reloads on its own task and run changes", async () => {
  render(<TaskDetail taskId={7} />);
  await waitFor(() => {
    expect(runLog(2).getAllByRole("listitem")).toHaveLength(2);
  });
  const es = FakeEventSource.last;
  if (!es) throw new Error("no EventSource");
  expect(es.url).toBe("/api/events");

  (api["/api/runs/2/events"] as unknown[]).push(event(4, "result", { cost: 0.25, tokens: 40 }));
  fetchMock.mockClear();
  act(() => {
    es.emit({ table: "run_events", id: 4, runId: 2, taskId: null });
    es.emit({ table: "run_events", id: 9, runId: 99, taskId: null }); // another task's run
    es.emit({ table: "tasks", id: 8, taskId: null, runId: null }); // another task
  });
  expect(await runLog(2).findByText("$0.25, 40 tokens")).toBeTruthy();
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/runs/2/events"]);

  api["/api/tasks/7"] = { ...(api["/api/tasks/7"] as object), status: "done" };
  act(() => {
    es.emit({ table: "tasks", id: 7, taskId: null, runId: null });
  });
  expect(await screen.findByText("done · high · $0.50")).toBeTruthy();
});

it("keeps the latest log line in view until the owner scrolls up", async () => {
  render(<TaskDetail taskId={7} />);
  await waitFor(() => {
    expect(runLog(2).getAllByRole("listitem")).toHaveLength(2);
  });
  const log = runLog(2).getByRole("list");
  // jsdom has no layout: each line is 100px high in a 100px window.
  Object.defineProperty(log, "scrollHeight", { get: () => log.children.length * 100 });
  Object.defineProperty(log, "clientHeight", { value: 100 });
  Object.defineProperty(log, "scrollTop", { value: 0, writable: true });
  const append = async (id: number) => {
    (api["/api/runs/2/events"] as unknown[]).push(event(id, "assistant", { message: `line ${String(id)}` }));
    act(() => {
      FakeEventSource.last?.emit({ table: "run_events", id, runId: 2, taskId: null });
    });
    await runLog(2).findByText(`line ${String(id)}`);
  };

  await append(4);
  expect(log.scrollTop).toBe(300);
  log.scrollTop = 0;
  fireEvent.scroll(log);
  await append(5);
  expect(log.scrollTop).toBe(0);
  log.scrollTop = 300; // back at the end
  fireEvent.scroll(log);
  await append(6);
  expect(log.scrollTop).toBe(500);
});

it("shows an error for an unknown task and closes the stream on unmount", async () => {
  const { unmount } = render(<TaskDetail taskId={404} />);
  expect((await screen.findByRole("alert")).textContent).toContain("HTTP 404");
  unmount();
  expect(FakeEventSource.last?.closed).toBe(true);
});

it("routes #/task/<id> to the task detail and back to the board", async () => {
  location.hash = "#/task/7";
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Add greeting" })).toBeTruthy();
  api["/api/tasks"] = [];
  api["/api/projects"] = [];
  act(() => {
    location.hash = "#/board";
    dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(await screen.findByRole("heading", { name: "Backlog" })).toBeTruthy();
});
