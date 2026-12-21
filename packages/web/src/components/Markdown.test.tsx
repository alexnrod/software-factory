// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Expandable, Markdown } from "./Markdown";

afterEach(cleanup);

it("renders Markdown and shows raw HTML as text", () => {
  const { container } = render(<Markdown source={"## Steps\n1. Run `npm test`\n\n<img src=x onerror=alert(1)>"} />);
  expect(screen.getByRole("heading", { name: "Steps" })).toBeTruthy();
  expect(container.querySelector("ol > li code")?.textContent).toBe("npm test");
  expect(container.querySelector("img")).toBeNull();
});

it("opens the reader and closes it on Escape without reaching the page", () => {
  const pageEscape = vi.fn();
  window.addEventListener("keydown", pageEscape);
  render(
    <Expandable title="Plan">
      <Markdown source="Body text" />
    </Expandable>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Expand" }));
  const reader = screen.getByRole("dialog", { name: "Plan" });
  expect(reader.textContent).toContain("Body text");
  fireEvent.keyDown(reader, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Plan" })).toBeNull();
  expect(pageEscape).not.toHaveBeenCalled();
  window.removeEventListener("keydown", pageEscape);
});
