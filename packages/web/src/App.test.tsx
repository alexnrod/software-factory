// @vitest-environment jsdom
// The whole client against a fake API that keeps state, as the engine would: actions change the task and the stream tells the app.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";

class FakeEventSource {
  static CLOSED = 2;
  static last: FakeEventSource | undefined;
  onopen: (() => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 0;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  close() {
    this.readyState = 2;
  }
}

interface T {
  id: number;
  title: string;
  status: string;
  [k: string]: unknown;
}
let tasks: T[];
const json = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status }));
const changed = (id: number) => {
  act(() => {
    FakeEventSource.last?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({ table: "tasks", id, taskId: id, runId: null }) }));
  });
};
const setStatus = (id: number, status: string) => {
  const t = tasks.find((x) => x.id === id);
  if (t) t.status = status;
  changed(id);
};
// The engine's transitions for the web actions; anything else is refused the way the API refuses it.
const ACTIONS: Record<string, [string, string]> = { start: ["backlog", "planning"], approve: ["awaiting_approval", "implementing"], reject: ["awaiting_approval", "rejected"], retry: ["failed", "backlog"] };

const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const post = init?.method === "POST";
  if (url === "/api/tasks" && post) {
    const body = JSON.parse(init.body as string) as object;
    const t: T = { id: tasks.length + 1, epicId: null, description: "", priority: "medium", status: "backlog", attemptCount: 0, readinessStatus: null, prUrl: null, createdAt: "2026-12-20T09:00:00Z", updatedAt: "2026-12-20T09:00:00Z", title: "", ...body };
    tasks.push(t);
    return json(t, 201);
  }
  const m = /^\/api\/tasks\/(\d+)(?:\/(\w+(?:-\w+)?))?$/.exec(url);
  const t = m && tasks.find((x) => x.id === Number(m[1]));
  if (m && !t) return json({ error: "Task not found" }, 404);
  if (t && post) {
    const [from, to] = ACTIONS[m[2] ?? ""] ?? [];
    if (t.status !== from) return json({ error: `Cannot ${String(m[2])} a ${t.status} task` }, 409);
    // The engine answers first and changes the task afterwards; the stream carries the change.
    setTimeout(() => {
      setStatus(t.id, to ?? t.status);
    });
    return json({ ok: true });
  }
  if (t && !m[2]) return json({ ...t, plan: null, readinessReasons: [], cost: 0, tokens: 0, runs: 0, agentSeconds: 0 });
  if (t) return json([]);
  if (url === "/api/tasks") return json(tasks);
  if (url === "/api/projects") return json([{ id: 1, name: "demo" }]);
  if (url === "/api/epics") return json([]);
  return json({}, 404);
});

const go = (hash: string) => {
  act(() => {
    location.hash = hash;
    dispatchEvent(new HashChangeEvent("hashchange"));
  });
};
const header = () => screen.getByRole("article", { name: "Task detail" });

beforeEach(() => {
  tasks = [{ id: 1, projectId: 1, epicId: null, title: "Fix login", description: "", priority: "high", status: "failed", attemptCount: 1, readinessStatus: null, prUrl: null, createdAt: "2026-12-20T09:00:00Z", updatedAt: "2026-12-20T09:00:00Z" }];
  location.hash = "";
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("creates a task, starts it, approves its plan and follows it to the board", async () => {
  render(<App />);
  act(() => FakeEventSource.last?.onopen?.());
  expect(await screen.findByRole("link", { name: /^T-1/ })).toBeTruthy();

  fireEvent.keyDown(window, { key: "n" });
  await screen.findByRole("option", { name: "demo" });
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Add greeting" } });
  fireEvent.click(screen.getByRole("button", { name: /Create task/ }));
  expect(await screen.findByRole("heading", { name: "Add greeting" })).toBeTruthy();
  expect(location.hash).toBe("#/task/2");
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.click(within(header()).getByRole("button", { name: "Start planning" }));
  await waitFor(() => {
    expect(within(header()).queryByRole("button", { name: "Start planning" })).toBeNull();
  });
  expect(tasks[1]?.status).toBe("planning");

  setStatus(2, "awaiting_approval");
  fireEvent.change(await screen.findByLabelText("Your decision on this plan"), { target: { value: "Keep it small" } });
  fireEvent.click(screen.getByRole("button", { name: "Approve plan" }));
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Approve plan" })).toBeNull();
  });
  expect(tasks[1]?.status).toBe("implementing");
  expect(fetchMock).toHaveBeenCalledWith("/api/tasks/2/approve", expect.objectContaining({ body: JSON.stringify({ comment: "Keep it small" }) }));

  fireEvent.keyDown(window, { key: "b" });
  const progress = await screen.findByRole("region", { name: "In progress" });
  expect(within(progress).getByRole("link", { name: /Add greeting/ }).getAttribute("href")).toBe("#/board/2");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "login" } });
  expect(within(progress).queryByRole("link", { name: /Add greeting/ })).toBeNull();
  expect(within(screen.getByRole("region", { name: "Stopped" })).getByRole("link", { name: /Fix login/ })).toBeTruthy();
});

it("retries a failed task, rejects a plan and shows a refused action", async () => {
  tasks.push({ ...tasks[0], id: 2, title: "Add export", status: "awaiting_approval" });
  location.hash = "#/task/1";
  render(<App />);
  act(() => FakeEventSource.last?.onopen?.());
  fireEvent.click(await screen.findByRole("button", { name: "Retry task" }));
  expect(await within(header()).findByRole("button", { name: "Start planning" })).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Backlog" })).getByRole("link", { name: /Fix login/ })).toBeTruthy();

  // Someone else started it meanwhile, but this tab missed the change.
  tasks[0] = { ...tasks[0], status: "planning" } as T;
  fireEvent.click(within(header()).getByRole("button", { name: "Start planning" }));
  expect((await within(header()).findByRole("alert")).textContent).toBe("Cannot start a planning task");

  go("#/task/2");
  fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
  expect(fetchMock).not.toHaveBeenCalledWith("/api/tasks/2/reject", expect.anything());
  fireEvent.change(screen.getByLabelText("Your decision on this plan"), { target: { value: "Too big" } });
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  await waitFor(() => {
    expect(within(screen.getByRole("region", { name: "Recently done" })).queryByRole("link", { name: /Add export/ })).toBeTruthy();
  });
});
