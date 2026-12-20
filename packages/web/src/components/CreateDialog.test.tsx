// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreateDialog } from "./CreateDialog";

let failTasks: boolean;
let failStart: boolean;
let nextId: number;
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  if (init?.method === "POST") {
    if (failTasks && url === "/api/tasks") return Promise.resolve(new Response(JSON.stringify({ error: "Project 9 not found" }), { status: 400 }));
    if (failStart && url.endsWith("/start")) return Promise.resolve(new Response(JSON.stringify({ error: "conflict" }), { status: 409 }));
    return Promise.resolve(new Response(JSON.stringify({ id: nextId++ }), { status: 201 }));
  }
  if (url === "/api/projects") return Promise.resolve(new Response(JSON.stringify([{ id: 1, name: "demo" }, { id: 2, name: "pet-diary" }])));
  return Promise.resolve(new Response(JSON.stringify([{ id: 4, title: "Reminders" }])));
});
const onClose = vi.fn();

beforeEach(() => {
  failTasks = false;
  failStart = false;
  nextId = 7;
  location.hash = "";
  fetchMock.mockClear();
  onClose.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([url, init]) => [url, JSON.parse(init?.body as string) as object]);
const setUp = async () => {
  render(<CreateDialog onClose={onClose} />);
  await screen.findByRole("option", { name: "E-4 Reminders" });
};
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

it("needs a title and posts nothing without one", async () => {
  await setUp();
  fireEvent.click(screen.getByRole("button", { name: /Create task/ }));
  expect(screen.getByRole("alert").textContent).toBe("Add a title.");
  expect(screen.getByLabelText("Title").getAttribute("aria-invalid")).toBe("true");
  expect(posts()).toEqual([]);
  type("Title", "x");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("creates a task, starts planning when asked and opens it", async () => {
  await setUp();
  type("Title", "Add export");
  type("Project", "2");
  type("Epic", "4");
  type("Description", "CSV");
  fireEvent.click(screen.getByLabelText("High"));
  fireEvent.click(screen.getByLabelText("Start planning right away"));
  fireEvent.keyDown(screen.getByLabelText("Description"), { key: "Enter", ctrlKey: true });
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
  expect(posts()).toEqual([
    ["/api/tasks", { projectId: 2, epicId: 4, title: "Add export", description: "CSV", priority: "high" }],
    ["/api/tasks/7/start", {}],
  ]);
  expect(location.hash).toBe("#/task/7");
});

it("creates an epic with its first tasks in order and opens it", async () => {
  await setUp();
  fireEvent.click(screen.getByLabelText(/^Epic/, { selector: "input" }));
  expect(screen.queryByLabelText("Start planning right away")).toBeNull();
  type("Title", "Sharing");
  type("Description", "Share with family");
  type("First tasks", "Invite\n\n  Roles \n");
  fireEvent.click(screen.getByRole("button", { name: /Create epic/ }));
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
  expect(posts()).toEqual([
    ["/api/epics", { title: "Sharing", description: "Share with family" }],
    ["/api/tasks", { projectId: 1, epicId: 7, title: "Invite" }],
    ["/api/tasks", { projectId: 1, epicId: 7, title: "Roles" }],
  ]);
  expect(location.hash).toBe("#/epics/7");
});

it("says the epic exists when its tasks fail", async () => {
  failTasks = true;
  await setUp();
  fireEvent.click(screen.getByLabelText(/^Epic/, { selector: "input" }));
  type("Title", "Sharing");
  type("First tasks", "Invite");
  fireEvent.click(screen.getByRole("button", { name: /Create epic/ }));
  expect((await screen.findByRole("alert")).textContent).toBe("Epic E-7 was created, but adding its tasks failed: Project 9 not found");
  expect(onClose).not.toHaveBeenCalled();
});

it("previews the description", async () => {
  await setUp();
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  expect(screen.getByText("Nothing to preview yet.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Write" }));
  type("Description", "- one");
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  expect(screen.getByText("- one", { selector: "div" }).className).toBe("preview md text");
});

it("submits once on a double Ctrl+Enter and says the task exists when start fails", async () => {
  failStart = true;
  await setUp();
  type("Title", "Add export");
  fireEvent.click(screen.getByLabelText("Start planning right away"));
  fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Enter", ctrlKey: true });
  fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Enter", ctrlKey: true });
  expect((await screen.findByRole("alert")).textContent).toBe("Task T-7 was created, but starting planning failed: conflict");
  expect(posts().map(([url]) => url)).toEqual(["/api/tasks", "/api/tasks/7/start"]);
  expect(onClose).not.toHaveBeenCalled();
});
