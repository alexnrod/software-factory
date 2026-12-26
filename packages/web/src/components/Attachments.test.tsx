// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Attachments } from "./Attachments";

let files: { name: string; size: number; addedAt: string }[];
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const name = decodeURIComponent(url.split("/").at(-1) ?? "");
  if (init?.method === "PUT") files.push({ name, size: 2048, addedAt: "2026-12-26T10:00:00Z" });
  if (init?.method === "DELETE") files = files.filter((f) => f.name !== name);
  if (init?.method === "PUT" && !name.endsWith(".html")) return Promise.resolve(new Response(JSON.stringify({ error: "Invalid file name" }), { status: 400 }));
  return Promise.resolve(new Response(init?.method ? null : JSON.stringify(files), { status: init?.method === "DELETE" ? 204 : 200 }));
});

beforeEach(() => {
  files = [];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("uploads a file as text/html, links it and removes it", async () => {
  const { container } = render(<Attachments owner="task" id={7} />);
  expect(await screen.findByText(/No attachments/)).toBeTruthy();

  const input = container.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["<h1>x</h1>"], "Home screen.html", { type: "text/html" })] } });
  const link = await screen.findByRole("link", { name: "Home screen.html" });
  expect(link.getAttribute("href")).toBe("/api/tasks/7/attachments/Home%20screen.html");
  expect(link.getAttribute("target")).toBe("_blank");
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
  expect(put?.[0]).toBe("/api/tasks/7/attachments/Home%20screen.html");
  expect(put?.[1]?.headers).toEqual({ "Content-Type": "text/html" });

  fireEvent.click(screen.getByRole("button", { name: "Remove Home screen.html" }));
  await waitFor(() => {
    expect(screen.queryByRole("link")).toBeNull();
  });
});

it("shows the API's reason when an upload is refused", async () => {
  const { container } = render(<Attachments owner="epic" id={2} />);
  await screen.findByText(/every task in this epic/);
  const input = container.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "notes.txt")] } });
  expect((await screen.findByRole("alert")).textContent).toBe("Invalid file name");
});
