// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../App";
import { TaskDetail } from "./TaskDetail";
import { Line } from "./TaskCard";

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

const event = (id: number, eventType: string, payload: object) => ({ id, sequence: id, eventType, payload, timestamp: `2026-12-20T10:00:0${String(id)}Z` });
const run = (id: number, stage: string, status: string, more: object = {}) => ({
  id,
  stage,
  status,
  startedAt: "2026-12-20T10:00:00Z",
  finishedAt: status === "running" ? null : "2026-12-20T10:01:30Z",
  cost: null,
  tokens: null,
  exitReason: null,
  ...more,
});
const task = (more: object = {}) => ({
  id: 7,
  projectId: 1,
  epicId: 2,
  title: "Add greeting",
  description: "Say hello.",
  status: "review",
  priority: "high",
  attemptCount: 1,
  plan: "1. Write hello.txt",
  readinessStatus: "needs_info",
  readinessReasons: ["Which greeting?"],
  prUrl: "https://github.com/o/demo/pull/3",
  createdAt: "2026-12-20T10:00:00Z",
  updatedAt: "2026-12-20T10:00:00Z",
  cost: 1.5,
  tokens: 12345,
  runs: 2,
  agentSeconds: 600,
  ...more,
});

let api: Record<string, unknown>;
const fetchMock = vi.fn((url: string) =>
  Promise.resolve(url in api ? new Response(JSON.stringify(api[url])) : new Response("{}", { status: 404 })),
);

beforeEach(() => {
  api = {
    "/api/tasks/7": task(),
    "/api/tasks/7/runs": [run(1, "planning", "succeeded", { cost: 0.5, tokens: 100, exitReason: "completed" }), run(2, "implementing", "running")],
    "/api/tasks/7/attachments": [],
    "/api/tasks/7/approvals": [{ id: 1, decision: "approve", comment: "go", createdAt: "2026-12-20T10:00:00Z" }],
    "/api/tasks/7/review-rounds": [
      {
        round: 1,
        reviewUrl: "https://github.com/o/demo/pull/3#review-1",
        findings: [
          { path: "a.ts", line: 1, severity: "must", comment: "Null check", resolution: "fixed" },
          { path: "b.ts", line: 2, severity: "nice", comment: "Rename", resolution: "rejected" },
        ],
        decisions: [
          { finding: "a.ts:1 Null check", judgment: "real_issue", reason: "Fixed" },
          { finding: "b.ts:2 Rename", judgment: "intended", reason: "Name matches the API" },
        ],
      },
    ],
    "/api/runs/1/events": [event(1, "assistant", { message: "Planning" })],
    "/api/runs/2/events": [event(2, "tool_use", { tool: "Write", input: { file: "hello.txt" } }), event(3, "assistant", { message: "Done" })],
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

const runLog = (id: number) => within(screen.getByRole("list", { name: new RegExp(`run ${String(id)}$`) }));
const detail = (taskId = 7, back: "#/" | "#/board" = "#/") =>
  render(<TaskDetail taskId={taskId} back={back} projects={new Map([[1, "pet-diary"]])} epics={new Map([[2, "Reminders"]])} />);
const section = (name: string) => within(screen.getByRole("region", { name }));
const stations = () => [...screen.getByRole("list", { name: "Progress on the line" }).children].map((li) => li.getAttribute("data-s"));

it("shows header, description, plan, approvals, review rounds and totals", async () => {
  detail();
  expect(await screen.findByRole("heading", { name: "Add greeting" })).toBeTruthy();
  expect(screen.getByText("T-7")).toBeTruthy();
  expect(screen.getByText("pet-diary")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Reminders" }).getAttribute("href")).toBe("#/epics/2");
  expect(screen.getByText("Ready to merge")).toBeTruthy();
  expect(screen.getByText("Attempt 1")).toBeTruthy();
  expect(screen.getByRole("link", { name: "#3" }).getAttribute("href")).toBe("https://github.com/o/demo/pull/3");
  expect(screen.getByRole("link", { name: "Open PR on GitHub" })).toBeTruthy();
  expect(section("Next step").getByText(/yours to merge or close/)).toBeTruthy();
  expect(stations()).toEqual(["done", "done", "done", "done", "done", "you"]);
  expect(section("Description").getByText("Say hello.")).toBeTruthy();

  const plan = section("Plan");
  expect(plan.getByText("Write hello.txt", { selector: "ol > li" })).toBeTruthy();
  expect(plan.getByText("Agent's assessment: needs more information").closest(".note")?.getAttribute("data-tone")).toBe("you");
  expect(plan.getByText("Which greeting?")).toBeTruthy();
  expect(section("Approvals").getByText("Approved")).toBeTruthy();
  expect(section("Approvals").getByText("go")).toBeTruthy();

  const review = section("Review rounds");
  expect(review.getByText("1 must fix, 1 nice to have")).toBeTruthy();
  expect(review.getByText("Fixed")).toBeTruthy();
  expect(review.getByText("Declined by agent")).toBeTruthy();
  expect(review.getByText("b.ts:2")).toBeTruthy();
  expect(review.getByText(/Name matches the API/)).toBeTruthy();
  expect(review.queryByText(/a\.ts:1 Null check/)).toBeNull(); // only declined findings get a decision note
  expect(review.getByRole("link", { name: "Review on GitHub" }).getAttribute("href")).toBe("https://github.com/o/demo/pull/3#review-1");

  expect([...section("Cost and tokens").getAllByRole("definition")].map((d) => d.textContent)).toEqual(["$1.50", "12.3k", "2", "10 min"]);
  expect(screen.queryByRole("button", { name: "Approve plan" })).toBeNull();
});

it("shows the empty texts and a ready assessment for a task awaiting approval", async () => {
  api["/api/tasks/7"] = task({ status: "awaiting_approval", readinessStatus: "ready", readinessReasons: ["Small"], prUrl: null, epicId: null });
  api["/api/tasks/7/approvals"] = [];
  api["/api/tasks/7/review-rounds"] = [];
  api["/api/tasks/7/runs"] = [];
  detail();
  await screen.findByRole("heading", { name: "Add greeting" });
  expect(screen.getByText("Agent's assessment: ready to implement").closest(".note")?.getAttribute("data-tone")).toBe("run");
  expect(section("Approvals").getByText(/Waiting for your decision/)).toBeTruthy();
  expect(section("Review rounds").getByText(/No review yet/)).toBeTruthy();
  expect(section("Runs").getByText("No runs yet.")).toBeTruthy();
  expect(stations()).toEqual(["done", "you", "todo", "todo", "todo", "todo"]);
  expect(screen.getByRole("button", { name: "Approve plan" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "#3" })).toBeNull();
});

it("shows the failure, the stopped station of the last run and Retry for a failed task", async () => {
  api["/api/tasks/7"] = task({ status: "failed" });
  api["/api/tasks/7/runs"] = [run(1, "planning", "succeeded"), run(2, "verifying", "failed", { exitReason: "npm test failed" })];
  detail();
  expect(await screen.findByText("npm test failed", { selector: "pre" })).toBeTruthy();
  expect(stations()).toEqual(["done", "done", "done", "bad", "todo", "todo"]);
  expect(screen.getByRole("button", { name: "Retry task" })).toBeTruthy();
});

it("shows Start planning and no plan for a backlog task", async () => {
  api["/api/tasks/7"] = task({ status: "backlog", plan: null, prUrl: null });
  detail();
  expect(await screen.findByRole("button", { name: "Start planning" })).toBeTruthy();
  expect(section("Plan").getByText(/No plan yet/)).toBeTruthy();
  expect(stations()).toEqual(["todo", "todo", "todo", "todo", "todo", "todo"]);
});

it("marks the station of each state on the stage bar", () => {
  const cases: [string, string | undefined, string[]][] = [
    ["planning", undefined, ["run", "todo", "todo", "todo", "todo", "todo"]],
    ["reviewing", undefined, ["done", "done", "done", "done", "run", "todo"]],
    ["done", undefined, ["done", "done", "done", "done", "done", "done"]],
    ["rejected", undefined, ["done", "done", "done", "done", "done", "bad"]],
    ["failed", "planning", ["bad", "todo", "todo", "todo", "todo", "todo"]],
    ["failed", undefined, ["done", "done", "bad", "todo", "todo", "todo"]],
  ];
  for (const [status, stage, expected] of cases) {
    const { unmount } = render(<Line status={status} failedStage={stage} />);
    expect(stations(), status).toEqual(expected);
    unmount();
  }
});

it("opens running runs, and a click expands or collapses a run", async () => {
  detail();
  await waitFor(() => {
    expect(runLog(2).getAllByRole("listitem")).toHaveLength(2);
  });
  expect(runLog(2).getAllByRole("listitem").map((li) => li.textContent)).toEqual(['00:02Write{"file":"hello.txt"}', "00:03AgentDone"]);
  const head = screen.getByRole("button", { name: /^Planning Succeeded/ });
  expect(head.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("list", { name: /run 1$/ })).toBeNull();
  fireEvent.click(head);
  expect(runLog(1).getByText("Planning")).toBeTruthy();
  expect(screen.getByText("Exit: completed")).toBeTruthy();
  expect(head.textContent).toContain("1 min 30 s");
  fireEvent.click(screen.getByRole("button", { name: /^Implementing Running/ }));
  expect(screen.queryByRole("list", { name: /run 2$/ })).toBeNull();
});

it("appends live events of its runs and reloads on its own task and run changes", async () => {
  detail();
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

  api["/api/tasks/7"] = task({ status: "done" });
  act(() => {
    es.emit({ table: "tasks", id: 7, taskId: null, runId: null });
  });
  expect(await screen.findByText("Done", { selector: ".chip" })).toBeTruthy();
});

it("keeps the latest log line in view until the owner scrolls up", async () => {
  detail();
  await waitFor(() => {
    expect(runLog(2).getAllByRole("listitem")).toHaveLength(2);
  });
  const log = screen.getByRole("list", { name: /run 2$/ });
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

it("shows an error and the back link for an unknown task and closes the stream on unmount", async () => {
  const { unmount } = detail(404, "#/board");
  expect((await screen.findByRole("alert")).textContent).toContain("HTTP 404");
  expect(screen.getByRole("link", { name: "Close" }).getAttribute("href")).toBe("#/board");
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
