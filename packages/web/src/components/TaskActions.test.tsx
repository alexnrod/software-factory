// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TaskActions } from "./TaskActions";
import { TaskDetail } from "./TaskDetail";

class FakeEventSource {
  static CLOSED = 2;
  static last: FakeEventSource | undefined;
  readyState = 0;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  close() {
    // nothing to release
  }
  emit(data: object) {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
}

let status: string;
let reply: { status: number; body: object };
const posts: { url: string; body: unknown }[] = [];
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  if (init?.method === "POST") {
    posts.push({ url, body: JSON.parse(init.body as string) });
    return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status }));
  }
  const task = { id: 7, title: "Add greeting", description: "", status, priority: "high", plan: null, readinessStatus: null, readinessReasons: [], prUrl: null };
  return Promise.resolve(new Response(JSON.stringify(url === "/api/tasks/7" ? task : [])));
});

beforeEach(() => {
  status = "awaiting_approval";
  reply = { status: 201, body: {} };
  posts.length = 0;
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("approves, and the buttons go away when the task change arrives", async () => {
  render(<TaskDetail taskId={7} />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
  await waitFor(() => {
    expect(posts).toEqual([{ url: "/api/tasks/7/approve", body: {} }]);
  });
  status = "implementing";
  act(() => {
    FakeEventSource.last?.emit({ table: "tasks", id: 7, taskId: 7, runId: null });
  });
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });
  expect(screen.getByText("implementing · high · $0.00")).toBeTruthy();
});

it("rejects only with a comment", async () => {
  render(<TaskActions taskId={7} status="awaiting_approval" />);
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit rejection" }));
  expect(posts).toEqual([]); // the required textarea blocks the submit
  fireEvent.change(screen.getByLabelText("Reject comment"), { target: { value: "Too big" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit rejection" }));
  await waitFor(() => {
    expect(posts).toEqual([{ url: "/api/tasks/7/reject", body: { comment: "Too big" } }]);
  });
});

it("shows retry only for a failed task and the API error when it is refused", async () => {
  const { rerender } = render(<TaskActions taskId={7} status="review" />);
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<TaskActions taskId={7} status="failed" />);
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  reply = { status: 409, body: { error: "Task 7 is backlog, expected failed" } };
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Task 7 is backlog, expected failed");
  expect(posts).toEqual([{ url: "/api/tasks/7/retry", body: {} }]);
});

it("turns the actions off while the live connection is lost", () => {
  render(<TaskActions taskId={7} status="failed" />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Retry" }).disabled).toBe(false);
  act(() => {
    const es = FakeEventSource.last;
    if (es) es.readyState = 2;
    es?.onerror?.();
  });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Retry" }).disabled).toBe(true);
});
