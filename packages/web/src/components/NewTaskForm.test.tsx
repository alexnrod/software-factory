// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NewTaskForm } from "./NewTaskForm";

let reply: { status: number; body: object };
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
  Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status })),
);

beforeEach(() => {
  reply = { status: 201, body: { id: 1 } };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fill = () => {
  fireEvent.change(screen.getByLabelText("Project"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Add export" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "CSV" } });
  fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "high" } });
  fireEvent.click(screen.getByRole("button", { name: "Create task" }));
};

it("posts the task and clears the form", async () => {
  render(<NewTaskForm projects={new Map([[1, "demo"], [2, "pet-diary"]])} />);
  fill();
  await waitFor(() => {
    expect(screen.getByLabelText<HTMLInputElement>("Title").value).toBe("");
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe("/api/tasks");
  expect(JSON.parse(init?.body as string)).toEqual({ projectId: 2, title: "Add export", description: "CSV", priority: "high" });
});

it("keeps the input and shows the API error", async () => {
  reply = { status: 400, body: { error: "Project 2 not found" } };
  render(<NewTaskForm projects={new Map([[2, "pet-diary"]])} />);
  fill();
  expect((await screen.findByRole("alert")).textContent).toBe("Project 2 not found");
  expect(screen.getByLabelText<HTMLInputElement>("Title").value).toBe("Add export");
});
