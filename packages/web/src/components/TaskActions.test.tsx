// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DecisionBar, HeadActions } from "./TaskActions";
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
  const task = { id: 7, projectId: 1, epicId: null, title: "Add greeting", description: "", status, priority: "high", attemptCount: 0, plan: null, readinessStatus: null, readinessReasons: [], prUrl: null, createdAt: "2026-12-20T10:00:00Z", updatedAt: "2026-12-20T10:00:00Z", cost: 0, tokens: 0, runs: 0, agentSeconds: 0 };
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

const detail = () => render(<TaskDetail taskId={7} back="#/" projects={new Map()} epics={new Map()} />);

it("approves with the comment, and the decision bar goes away when the task change arrives", async () => {
  detail();
  fireEvent.change(await screen.findByLabelText("Your decision on this plan"), { target: { value: "Keep it small" } });
  fireEvent.click(screen.getByRole("button", { name: "Approve plan" }));
  await waitFor(() => {
    expect(posts).toEqual([{ url: "/api/tasks/7/approve", body: { comment: "Keep it small" } }]);
  });
  expect(screen.getByLabelText<HTMLTextAreaElement>("Your decision on this plan").value).toBe("");
  status = "implementing";
  act(() => {
    FakeEventSource.last?.emit({ table: "tasks", id: 7, taskId: 7, runId: null });
  });
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Approve plan" })).toBeNull();
  });
});

it("approves without a comment", async () => {
  render(<DecisionBar taskId={7} />);
  fireEvent.click(screen.getByRole("button", { name: "Approve plan" }));
  await waitFor(() => {
    expect(posts).toEqual([{ url: "/api/tasks/7/approve", body: {} }]);
  });
});

it("rejects only with a comment", async () => {
  render(<DecisionBar taskId={7} />);
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(screen.getByRole("alert").textContent).toBe("Write a comment to reject, so the reason is on record.");
  expect(posts).toEqual([]);
  fireEvent.change(screen.getByLabelText("Your decision on this plan"), { target: { value: "Too big" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  await waitFor(() => {
    expect(posts).toEqual([{ url: "/api/tasks/7/reject", body: { comment: "Too big" } }]);
  });
});

it("shows the header action of each state and the API error when it is refused", async () => {
  const { rerender } = render(<HeadActions taskId={7} status="implementing" prUrl={null} />);
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<HeadActions taskId={7} status="review" prUrl="https://github.com/o/r/pull/3" />);
  expect(screen.getByRole("link", { name: "Open PR on GitHub" }).getAttribute("href")).toBe("https://github.com/o/r/pull/3");
  rerender(<HeadActions taskId={7} status="backlog" prUrl={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Start planning" }));
  await waitFor(() => {
    expect(posts).toEqual([{ url: "/api/tasks/7/start", body: {} }]);
  });
  rerender(<HeadActions taskId={7} status="failed" prUrl={null} />);
  reply = { status: 409, body: { error: "Task 7 is backlog, expected failed" } };
  fireEvent.click(screen.getByRole("button", { name: "Retry task" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Task 7 is backlog, expected failed");
  expect(posts.at(-1)).toEqual({ url: "/api/tasks/7/retry", body: {} });
});

it("turns the actions off while the live connection is lost", () => {
  render(
    <>
      <HeadActions taskId={7} status="failed" prUrl={null} />
      <DecisionBar taskId={7} />
    </>,
  );
  const buttons = () => ["Retry task", "Reject", "Approve plan"].map((name) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled);
  expect(buttons()).toEqual([false, false, false]);
  act(() => {
    const es = FakeEventSource.last;
    if (es) es.readyState = 2;
    es?.onerror?.();
  });
  expect(buttons()).toEqual([true, true, true]);
});
