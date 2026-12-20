// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Board, type Task } from "./Board";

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

const task = (id: number, status: string, title = `Task ${String(id)}`): Task => ({
  id,
  projectId: 1,
  title,
  priority: "high",
  status,
});

let tasks: Task[];
const fetchMock = vi.fn((url: string) => {
  const body = url === "/api/tasks" ? tasks : [{ id: 1, name: "pet-diary" }];
  return Promise.resolve(new Response(JSON.stringify(body)));
});

beforeEach(() => {
  tasks = [task(1, "backlog"), task(2, "verifying"), task(3, "rejected"), task(4, "failed")];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const column = (name: string) => screen.getByRole("region", { name });

it("renders the seven columns with tasks grouped by status", async () => {
  render(<Board />);
  await screen.findByText("Task 1");
  expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
    "Backlog",
    "Planning",
    "Awaiting approval",
    "Implementing",
    "Review",
    "Done",
    "Failed",
  ]);
  expect(within(column("Backlog")).getByText("Task 1")).toBeTruthy();
  expect(within(column("Implementing")).getByText("Task 2")).toBeTruthy();
  expect(within(column("Implementing")).getByText("verifying")).toBeTruthy();
  expect(within(column("Done")).getByText("Task 3")).toBeTruthy();
  expect(within(column("Failed")).getByText("Task 4")).toBeTruthy();
  expect(within(column("Planning")).queryAllByRole("link")).toHaveLength(0);
});

it("shows title, priority and project name and links to the task detail", async () => {
  render(<Board />);
  const card = (await screen.findByText("Task 1")).closest("a");
  expect(card?.getAttribute("href")).toBe("#/tasks/1");
  expect(within(card as HTMLElement).getByText("high")).toBeTruthy();
  expect(within(card as HTMLElement).getByText("pet-diary")).toBeTruthy();
});

it("refetches on a task change event and ignores other tables", async () => {
  render(<Board />);
  await screen.findByText("Task 1");
  const es = FakeEventSource.last;
  expect(es?.url).toBe("/api/events");
  const calls = fetchMock.mock.calls.length;

  act(() => es?.emit({ table: "run_events", op: "INSERT", id: 9 }));
  expect(fetchMock.mock.calls.length).toBe(calls);

  tasks = [task(1, "planning")];
  act(() => es?.emit({ table: "tasks", op: "UPDATE", id: 1, status: "planning" }));
  await waitFor(() => {
    expect(within(column("Planning")).getByText("Task 1")).toBeTruthy();
  });
  expect(within(column("Backlog")).queryAllByRole("link")).toHaveLength(0);
});

it("shows an error when the API fails and closes the stream on unmount", async () => {
  fetchMock.mockImplementationOnce(() => Promise.resolve(new Response("", { status: 500 })));
  const { unmount } = render(<Board />);
  expect((await screen.findByRole("alert")).textContent).toBe("/api/tasks: HTTP 500");
  unmount();
  expect(FakeEventSource.last?.closed).toBe(true);
});
