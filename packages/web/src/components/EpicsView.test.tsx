// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EpicsView } from "./EpicsView";

class FakeEventSource {
  onopen: (() => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  close() {}
}

const task = (id: number, status: string) => ({
  id,
  projectId: 1,
  epicId: 1,
  title: `Task ${String(id)}`,
  priority: "medium",
  status,
  attemptCount: 0,
  readinessStatus: null,
  prUrl: null,
  createdAt: "2026-12-20T09:00:00Z",
  updatedAt: "2026-12-20T11:00:00Z",
});
const counts = { backlog: 1, done: 2, review: 1, implementing: 1 };

let api: Record<string, unknown>;
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  if (init?.method === "POST") return Promise.resolve(new Response("{}", { status: 201 }));
  return Promise.resolve(url in api ? new Response(JSON.stringify(api[url])) : new Response("{}", { status: 404 }));
});
let wide = false;

beforeEach(() => {
  wide = false;
  api = {
    "/api/epics": [
      { id: 1, title: "Reminders", description: "", createdAt: "2026-12-19T09:00:00Z", taskCounts: counts },
      { id: 2, title: "Export", description: "", createdAt: "2026-12-19T09:00:00Z", taskCounts: {} },
    ],
    "/api/projects": [{ id: 1, name: "pet-diary" }],
    "/api/epics/1": {
      id: 1,
      title: "Reminders",
      description: "Remind owners.",
      createdAt: "2026-12-19T09:00:00Z",
      taskCounts: counts,
      tasks: [task(1, "backlog"), task(2, "done"), task(3, "review"), task(4, "implementing"), task(5, "done")],
      cost: 1.5,
      tokens: 12000,
      runs: 4,
    },
  };
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

it("lists epics with progress text and one colored segment per task", async () => {
  render(<EpicsView route={{ view: "epics", id: null }} />);
  const link = await screen.findByRole("link", { name: /Reminders/ });
  expect(link.getAttribute("href")).toBe("#/epics/1");
  const bar = screen.getByRole("img", { name: "2 of 5 done, 1 needs you, 1 running" });
  expect([...bar.querySelectorAll("i")].map((i) => [i.dataset.s, i.style.background])).toEqual([
    ["done", "var(--c-done)"],
    ["done", "var(--c-done)"],
    ["review", "var(--c-you)"],
    ["implementing", "var(--c-build)"],
    ["backlog", ""],
  ]);
  expect(screen.getByRole("img", { name: "No tasks yet" })).toBeTruthy();
  // Narrow screens show the list alone until an epic is picked.
  expect(screen.getByText("No epic selected")).toBeTruthy();
});

it("opens the first epic on a wide screen and shows its tasks and totals", async () => {
  wide = true;
  render(<EpicsView route={{ view: "epics", id: null }} />);
  const detail = screen.getByRole("article", { name: "Epic detail" });
  await within(detail).findByRole("heading", { name: "Reminders" });
  const tasks = within(detail).getByRole("region", { name: "Tasks" });
  expect(within(tasks).getAllByRole("link").map((a) => a.textContent)).toEqual(["T-2Task 2", "T-5Task 5", "T-3Task 3", "T-4Task 4", "T-1Task 1"]);
  expect(within(tasks).getByRole("link", { name: /Task 3/ }).getAttribute("href")).toBe("#/task/3");
  expect(within(detail).getByText("Remind owners.")).toBeTruthy();
  const totals = within(detail).getByRole("region", { name: "Cost and tokens" });
  expect([...totals.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["$1.50", "12.0k", "4", "5"]);
  expect(screen.getByRole("link", { name: /Reminders/ }).getAttribute("aria-current")).toBe("true");
});

it("Add task opens Create and posts the task with the epic", async () => {
  render(<EpicsView route={{ view: "epics", id: 1 }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add task" }));
  const dialog = screen.getByRole("dialog", { name: "Create" });
  expect(within(dialog).getByText("Task in epic E-1")).toBeTruthy();
  await within(dialog).findByRole("option", { name: "pet-diary" });
  fireEvent.change(within(dialog).getByLabelText("Project"), { target: { value: "1" } });
  fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Snooze" } });
  fireEvent.submit(within(dialog).getByRole("form", { name: "New task" }));
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith("/api/tasks", expect.objectContaining({ method: "POST" }));
  });
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
  expect(JSON.parse(post?.[1]?.body as string)).toMatchObject({ projectId: 1, epicId: 1, title: "Snooze" });
});

it("keeps the list when the selected epic does not exist", async () => {
  render(<EpicsView route={{ view: "epics", id: 9 }} />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "This epic could not be loaded/api/epics/9: HTTP 404");
  expect(screen.getByRole("link", { name: /Export/ })).toBeTruthy();
});

it("shows the empty state without epics", async () => {
  api["/api/epics"] = [];
  render(<EpicsView route={{ view: "epics", id: null }} />);
  expect(await screen.findByText("No epics yet")).toBeTruthy();
});
