// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseRoute, Shell, useRoute } from "./Shell";

class FakeEventSource {
  static CLOSED = 2;
  static last: FakeEventSource | undefined;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 0;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  close() {
    this.readyState = 2;
  }
}

function Harness() {
  const route = useRoute();
  return (
    <Shell route={route}>
      <p>body</p>
    </Shell>
  );
}

const go = (hash: string) => {
  act(() => {
    location.hash = hash;
    dispatchEvent(new HashChangeEvent("hashchange"));
  });
};
const app = () => document.querySelector(".app") as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  location.hash = "";
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", () => Promise.resolve(new Response("[]")));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("parses the design's routes", () => {
  expect(parseRoute("")).toEqual({ view: "overview", id: null });
  expect(parseRoute("#/")).toEqual({ view: "overview", id: null });
  expect(parseRoute("#/task/7")).toEqual({ view: "overview", id: 7 });
  expect(parseRoute("#/board")).toEqual({ view: "board", id: null });
  expect(parseRoute("#/board/3")).toEqual({ view: "board", id: 3 });
  expect(parseRoute("#/epics/2")).toEqual({ view: "epics", id: 2 });
  expect(parseRoute("#/task/abc")).toEqual({ view: "overview", id: null });
  expect(parseRoute("#/nope")).toEqual({ view: "overview", id: null });
});

it("sets the view attributes, the current nav link and the title from the route", () => {
  render(<Harness />);
  expect(app().dataset.view).toBe("overview");
  expect(app().dataset.hasTask).toBe("false");
  expect(screen.getByRole("link", { name: "Overview" }).getAttribute("aria-current")).toBe("page");
  expect(document.title).toBe("Overview · Millrace");

  go("#/board/4");
  expect(app().dataset.view).toBe("board");
  expect(app().dataset.hasTask).toBe("true");
  expect(screen.getByRole("link", { name: "Board" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Overview" }).getAttribute("aria-current")).toBeNull();
  expect(document.title).toBe("Board · Millrace");
  expect(screen.getByText("body")).toBeTruthy();
});

it("toggles the theme and stores it", () => {
  localStorage.setItem("millrace-theme", "dark");
  render(<Harness />);
  expect(document.documentElement.dataset.theme).toBe("dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(localStorage.getItem("millrace-theme")).toBe("light");
});

it("shows the live connection state", () => {
  render(<Harness />);
  const conn = screen.getByRole("status");
  expect(conn.textContent).toContain("Connecting");
  act(() => FakeEventSource.last?.onopen?.());
  expect(conn.textContent).toContain("Live");
  expect(app().dataset.conn).toBe("live");
  expect(screen.queryByRole("alert")).toBeNull();
  act(() => FakeEventSource.last?.onerror?.());
  expect(conn.textContent).toContain("Reconnecting");
  act(() => FakeEventSource.last?.onerror?.());
  expect(screen.getByText(/Reconnecting to the live stream/).parentElement?.textContent).toContain("try 2");
  act(() => {
    const es = FakeEventSource.last;
    if (es) es.readyState = 2;
    es?.onerror?.();
  });
  expect(conn.textContent).toContain("Offline");
  expect(screen.getByRole("alert").textContent).toContain("Live connection lost");

  const lost = FakeEventSource.last;
  fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
  expect(FakeEventSource.last).not.toBe(lost);
  expect(screen.getByText(/Reconnecting to the live stream/).parentElement?.textContent).toContain("try 1");
  act(() => FakeEventSource.last?.onopen?.());
  expect(conn.textContent).toContain("Live");
  expect(screen.queryByText(/Reconnecting to the live stream/)).toBeNull();
});

it("opens Create with N, closes it with Escape, and ignores N while typing", () => {
  render(<Harness />);
  fireEvent.keyDown(window, { key: "n" });
  expect(screen.getByRole("dialog", { name: "Create" })).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.keyDown(screen.getByRole("button", { name: /Create/ }), { key: "n", ctrlKey: true });
  expect(screen.queryByRole("dialog")).toBeNull();
  const input = document.body.appendChild(document.createElement("input"));
  fireEvent.keyDown(input, { key: "n" });
  expect(screen.queryByRole("dialog")).toBeNull();
  input.remove();

  fireEvent.click(screen.getByRole("button", { name: /Create/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("toggles the board with B and closes the board drawer with Escape", () => {
  render(<Harness />);
  fireEvent.keyDown(window, { key: "b" });
  expect(location.hash).toBe("#/board");
  go("#/board/5");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(location.hash).toBe("#/board");
  go("#/board");
  fireEvent.keyDown(window, { key: "b" });
  expect(location.hash).toBe("#/");
});

it("focuses the search with /, but not while Create is open", () => {
  render(<Harness />);
  const q = document.body.appendChild(Object.assign(document.createElement("input"), { id: "q" }));
  fireEvent.keyDown(window, { key: "n" });
  fireEvent.keyDown(window, { key: "/" });
  expect(document.activeElement).not.toBe(q);
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.keyDown(window, { key: "/" });
  expect(document.activeElement).toBe(q);
  q.remove();
});

it("shows Worker offline when the heartbeat is missing or older than 2 minutes", async () => {
  const health = (lastHeartbeatAt: string | null) => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify({ api: "ok", worker: { lastHeartbeatAt } }))));
  };
  health(new Date(Date.now() - 3 * 60_000).toISOString());
  render(<Harness />);
  expect(await screen.findByText("Worker offline")).toBeTruthy();
  cleanup();

  health(null);
  render(<Harness />);
  expect(await screen.findByText("Worker offline")).toBeTruthy();
  cleanup();

  health(new Date().toISOString());
  render(<Harness />);
  await act(() => new Promise((r) => setTimeout(r, 10)));
  expect(screen.queryByText("Worker offline")).toBeNull();
});
