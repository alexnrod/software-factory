// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PushButton } from "./PushButton";

const subscription = { endpoint: "https://push.example/1", keys: { p256dh: "p", auth: "a" } };
const subscribeMock = vi.fn(() => Promise.resolve({ toJSON: () => subscription }));
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>((url) =>
  Promise.resolve(new Response(JSON.stringify(url === "/api/push/key" ? { publicKey: "vapid-key" } : {}), { status: 200 })),
);
let notification: { permission: NotificationPermission; requestPermission: () => Promise<NotificationPermission> };

beforeEach(() => {
  subscribeMock.mockClear();
  fetchMock.mockClear();
  notification = { permission: "default", requestPermission: () => Promise.resolve("granted") };
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("PushManager", function PushManager() {});
  vi.stubGlobal("Notification", notification);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager: { subscribe: subscribeMock } }) },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

it("asks for permission, subscribes with the server key and registers the subscription", async () => {
  render(<PushButton />);
  fireEvent.click(screen.getByRole("button", { name: "Enable notifications" }));
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  expect(subscribeMock).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: "vapid-key" });
  const [url, init] = fetchMock.mock.calls[1] ?? [];
  expect(url).toBe("/api/push/subscribe");
  expect(JSON.parse(init?.body as string)).toEqual(subscription);
  expect(screen.queryByRole("button")).toBeNull();
});

it("registers again on load once permission is granted", async () => {
  notification.permission = "granted";
  render(<PushButton />);
  expect(screen.queryByRole("button")).toBeNull();
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

it("shows nothing when the user declines or the browser has no push", () => {
  notification.permission = "denied";
  render(<PushButton />);
  expect(screen.queryByRole("button")).toBeNull();
  cleanup();
  vi.unstubAllGlobals();
  render(<PushButton />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows an error when push is not configured on the server", async () => {
  notification.permission = "granted";
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "nope" }), { status: 404 }));
  render(<PushButton />);
  expect((await screen.findByRole("alert")).textContent).toBe("Notifications: /api/push/key: HTTP 404");
});
