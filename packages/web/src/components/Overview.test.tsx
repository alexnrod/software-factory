// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Overview, toolSummary } from "./Overview";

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

const NOW = Date.parse("2026-12-20T12:00:00Z");
let seq = 0;
const task = (status: string, extra: object = {}) => ({
  id: ++seq,
  projectId: 1,
  epicId: null,
  title: `${status} ${String(seq)}`,
  description: "",
  priority: "medium",
  status,
  attemptCount: 0,
  readinessStatus: null,
  prUrl: null,
  createdAt: "2026-12-20T09:00:00Z",
  updatedAt: "2026-12-20T11:00:00Z",
  ...extra,
});

let api: Record<string, unknown>;
const fetchMock = vi.fn((url: string) =>
  Promise.resolve(url in api ? new Response(JSON.stringify(api[url])) : new Response("{}", { status: 404 })),
);
let wide = false;

beforeEach(() => {
  seq = 0;
  wide = false;
  api = { "/api/tasks": [], "/api/projects": [{ id: 1, name: "pet-diary" }], "/api/epics": [{ id: 4, title: "Reminders" }] };
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

const titles = (group: string) => within(screen.getByRole("region", { name: group })).queryAllByRole("link", { name: /^T-/ }).map((a) => a.textContent);

it("groups tasks by status and sorts needs, backlog and done", async () => {
  api["/api/tasks"] = [
    task("backlog", { priority: "low", title: "low" }),
    task("failed", { title: "failed" }),
    task("backlog", { priority: "high", title: "high", createdAt: "2026-12-20T10:00:00Z" }),
    task("awaiting_approval", { priority: "low", title: "approve" }),
    task("review", { title: "merge" }),
    task("backlog", { priority: "high", title: "older high" }),
    task("done", { title: "old done", updatedAt: "2026-12-19T11:00:00Z" }),
    task("rejected", { title: "closed" }),
  ];
  render(<Overview route={{ view: "overview", id: null }} />);
  await screen.findByRole("region", { name: "Needs you" });
  expect(titles("Needs you")).toEqual(["T-4approve", "T-5merge", "T-2failed"]);
  expect(titles("Backlog")).toEqual(["T-6older high", "T-3high", "T-1low"]);
  expect(titles("Recently done")).toEqual(["T-8closed", "T-7old done"]);
  expect(screen.getByText("No agent is running.")).toBeTruthy();
});

it("shows the card's id, link, state, project, epic and context", async () => {
  api["/api/tasks"] = [task("awaiting_approval", { epicId: 4, readinessStatus: "ready", title: "Plan me" }), task("review", { prUrl: "https://github.com/o/r/pull/12" })];
  render(<Overview route={{ view: "overview", id: null }} />);
  const link = await screen.findByRole("link", { name: "T-1Plan me" });
  expect(link.getAttribute("href")).toBe("#/task/1");
  const card = link.closest("li") as HTMLElement;
  expect(within(card).getByText("Awaiting approval")).toBeTruthy();
  expect(within(card).getByText("pet-diary")).toBeTruthy();
  expect(within(card).getByRole("link", { name: "Reminders" }).getAttribute("href")).toBe("#/epics/4");
  expect(within(card).getByRole("img", { name: "Station 2 of 6, Approve" })).toBeTruthy();
  expect(within(card).getByText(/^Plan is ready, waiting since/)).toBeTruthy();
  expect(screen.getByText("PR #12 is ready to merge")).toBeTruthy();
});

it("shows elapsed time and the latest tool call of a running task, and updates them live", async () => {
  api["/api/tasks"] = [task("implementing", { title: "Build" })];
  api["/api/tasks/1/runs"] = [
    { id: 3, startedAt: "2026-12-20T10:00:00Z" },
    { id: 9, startedAt: "2026-12-20T11:58:55Z" },
  ];
  api["/api/runs/9/events"] = [
    { eventType: "tool_use", payload: { tool: "Read", input: { file_path: "src/a.ts" } } },
    { eventType: "tool_result", payload: { output: "12 lines" } },
  ];
  render(<Overview route={{ view: "overview", id: null }} />);
  expect(await screen.findByText("Read src/a.ts")).toBeTruthy();
  expect(screen.getByLabelText("Elapsed").textContent).toBe("01:05");
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(screen.getByLabelText("Elapsed").textContent).toBe("01:07");

  api["/api/runs/9/events"] = [{ eventType: "tool_use", payload: { tool: "Bash", input: { command: "npx jest" } } }];
  act(() => {
    FakeEventSource.last?.emit({ table: "run_events", id: 5, taskId: null, runId: 9 });
  });
  expect(await screen.findByText("Bash npx jest")).toBeTruthy();
  fetchMock.mockClear();
  act(() => {
    FakeEventSource.last?.emit({ table: "run_events", id: 6, taskId: null, runId: 77 }); // another task's run
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("reloads on a task change and shows the empty states", async () => {
  render(<Overview route={{ view: "overview", id: null }} />);
  expect(await screen.findByText("Nothing is waiting for you")).toBeTruthy();
  expect(screen.getByText("The backlog is empty")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Recently done" })).toBeNull();
  api["/api/tasks"] = [task("backlog", { title: "New" })];
  act(() => {
    FakeEventSource.last?.emit({ table: "tasks", id: 1, taskId: null, runId: null });
  });
  expect(await screen.findByRole("link", { name: "T-1New" })).toBeTruthy();
  expect(screen.getByText("Added 3 h ago")).toBeTruthy();
});

it("marks the routed task selected, and on a wide screen selects the first task that needs you", async () => {
  api["/api/tasks"] = [task("backlog"), task("failed"), task("implementing")];
  api["/api/tasks/2"] = { ...task("failed", { id: 2, title: "Failed task" }), description: "", plan: null, readinessReasons: [], cost: 0, tokens: 0, runs: 0, agentSeconds: 0 };
  api["/api/tasks/2/review-rounds"] = [];
  api["/api/tasks/2/runs"] = [];
  api["/api/tasks/2/approvals"] = [];
  api["/api/tasks/3/runs"] = [];
  const { unmount } = render(<Overview route={{ view: "overview", id: 1 }} />);
  const sel = await screen.findByRole("link", { name: "T-1backlog 1" });
  expect(sel.getAttribute("aria-current")).toBe("true");
  unmount();

  render(<Overview route={{ view: "overview", id: null }} />);
  await screen.findByRole("link", { name: "T-2failed 2" });
  expect(screen.getByRole("link", { name: "T-2failed 2" }).getAttribute("aria-current")).toBeNull(); // narrow: no detail
  cleanup();

  wide = true;
  render(<Overview route={{ view: "overview", id: null }} />);
  await waitFor(() => {
    expect(screen.getByRole("link", { name: "T-2failed 2" }).getAttribute("aria-current")).toBe("true");
  });
  expect(await screen.findByRole("heading", { name: "Failed task" })).toBeTruthy();
});

it("closes the stream on unmount and shows a load error", async () => {
  delete api["/api/epics"];
  const { unmount } = render(<Overview route={{ view: "overview", id: null }} />);
  expect((await screen.findByRole("alert")).textContent).toContain("/api/epics");
  unmount();
  expect(FakeEventSource.last?.closed).toBe(true);
});

it("filters by search, project, epic, state and priority, counts and clears", async () => {
  api["/api/projects"] = [
    { id: 1, name: "pet-diary" },
    { id: 2, name: "shop" },
  ];
  api["/api/tasks"] = [
    task("backlog", { title: "Add login", priority: "high" }),
    task("failed", { title: "Fix cart", description: "checkout breaks", projectId: 2, epicId: 4 }),
    task("implementing", { title: "Reminder push", epicId: 4 }),
    task("review", { title: "Dark mode", priority: "low" }),
  ];
  render(<Overview route={{ view: "overview", id: null }} />);
  await screen.findByText("4 tasks");
  const pick = (label: string, value: string) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  };
  pick("Search tasks", "CHECKOUT");
  expect(titles("Needs you")).toEqual(["T-2Fix cart"]);
  expect(screen.queryByRole("region", { name: "Backlog" })).toBeNull();
  expect(screen.getByText("1 of 4 tasks")).toBeTruthy();
  pick("Search tasks", "t-1");
  expect(titles("Backlog")).toEqual(["T-1Add login"]);
  pick("Search tasks", "");
  pick("Project", "2");
  expect(screen.getByText("1 of 4 tasks")).toBeTruthy();
  pick("Project", "");
  pick("Epic", "none");
  expect(screen.getByText("2 of 4 tasks")).toBeTruthy();
  pick("Epic", "4");
  pick("State", "running");
  expect(titles("Running now")).toEqual(["T-3Reminder push"]);
  pick("Epic", "");
  pick("State", "needs");
  expect(titles("Needs you")).toEqual(["T-4Dark mode", "T-2Fix cart"]);
  pick("Priority", "low");
  expect(screen.getByText("1 of 4 tasks")).toBeTruthy();
  pick("State", "backlog");
  expect(screen.getByText("No task matches these filters")).toBeTruthy();
  fireEvent.click(within(screen.getByRole("search")).getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("4 tasks")).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>("State").value).toBe("");
  expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
});

it("filters the board too", async () => {
  api["/api/tasks"] = [task("backlog", { title: "Add login" }), task("done", { title: "Ship it" })];
  render(<Overview route={{ view: "board", id: null }} />);
  await screen.findByText("2 tasks");
  fireEvent.change(screen.getByLabelText("Search tasks"), { target: { value: "ship" } });
  expect(within(screen.getByRole("region", { name: "Backlog" })).getByText("Backlog is empty. Press N to create a task.")).toBeTruthy();
  expect(titles("Done")).toEqual(["T-2Ship it"]);
});

it("summarizes the latest tool call", () => {
  expect(toolSummary([])).toBeNull();
  expect(toolSummary([{ eventType: "tool_use", payload: { tool: "Grep", input: { pattern: "foo", path: "src" } } }])).toBe("Grep foo");
  expect(toolSummary([{ eventType: "tool_use", payload: { tool: "TodoWrite", input: { todos: [] } } }])).toBe("TodoWrite");
});
