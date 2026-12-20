// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Overview } from "./Overview";

class FakeEventSource {
  onopen: (() => void) | null = null;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  close() {
    // nothing to release
  }
}

let seq = 0;
const task = (status: string, extra: object = {}) => ({
  id: ++seq,
  projectId: 1,
  epicId: null,
  title: `${status} ${String(seq)}`,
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

beforeEach(() => {
  seq = 0;
  api = {
    "/api/tasks": [
      task("awaiting_approval", { title: "approve" }),
      task("planning", { priority: "low", title: "plan low" }),
      task("planning", { priority: "high", title: "plan high" }),
      task("verifying", { title: "verify" }),
      task("rejected", { title: "closed" }),
      task("failed", { title: "broke" }),
      task("done", { title: "merged" }),
    ],
    "/api/projects": [{ id: 1, name: "pet-diary" }],
    "/api/epics": [],
  };
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(url in api ? new Response(JSON.stringify(api[url])) : new Response("[]")));
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const column = (name: string) => screen.getByRole("region", { name });
const titles = (name: string) => within(column(name)).queryAllByRole("link", { name: /^T-/ }).map((a) => a.textContent);

it("groups tasks into the six columns with counts, sorted by state then priority", async () => {
  render(<Overview route={{ view: "board", id: null }} />);
  await screen.findByText("approve");
  const board = screen.getByRole("region", { name: "Board" });
  expect(within(board).getAllByRole("heading").map((h) => h.textContent)).toEqual([
    "Backlog 0",
    "Plan and approval 3",
    "In progress 1",
    "Ready to merge 0",
    "Done 1",
    "Stopped 2",
  ]);
  expect(titles("Plan and approval")).toEqual(["T-3plan high", "T-2plan low", "T-1approve"]);
  expect(titles("Stopped")).toEqual(["T-6broke", "T-5closed"]);
  expect(within(column("Backlog")).getByText("Backlog is empty. Press N to create a task.")).toBeTruthy();
  expect(within(column("Ready to merge")).getByText("No tasks here.")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Tasks" })).toBeNull();
  // the board does not auto-select on a wide screen
  expect(screen.getByRole("article", { name: "Task detail" }).childElementCount).toBe(0);
});

it("links cards to the board drawer and closes it from the scrim and the close link", async () => {
  location.hash = "#/board/4";
  api["/api/tasks/4"] = { ...(api["/api/tasks"] as object[])[3], description: "", plan: null, readinessReasons: [], cost: 0, tokens: 0, runs: 0, agentSeconds: 0 };
  const { container } = render(<Overview route={{ view: "board", id: 4 }} />);
  const link = await screen.findByRole("link", { name: "T-4verify" });
  expect(link.getAttribute("href")).toBe("#/board/4");
  expect(link.getAttribute("aria-current")).toBe("true");
  const drawer = screen.getByRole("article", { name: "Task detail" });
  expect(within(drawer).getByRole("link", { name: "Close" }).getAttribute("href")).toBe("#/board");
  fireEvent.click(container.querySelector(".scrim") as Element);
  expect(location.hash).toBe("#/board");
});
