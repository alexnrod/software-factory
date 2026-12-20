import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reconnect, subscribe, type Conn } from "./live";

class FakeEventSource {
  static CLOSED = 2;
  static all: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 0;
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  close() {
    this.readyState = 2;
  }
}

const last = () => {
  const es = FakeEventSource.all.at(-1);
  if (!es) throw new Error("no EventSource");
  return es;
};
let unsubscribe: (() => void)[] = [];

beforeEach(() => {
  FakeEventSource.all = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  for (const u of unsubscribe) u();
  unsubscribe = [];
  vi.unstubAllGlobals();
});

it("shares one stream between listeners and closes it after the last one leaves", () => {
  const a = { onChange: vi.fn(), onOpen: vi.fn() };
  const b = { onChange: vi.fn() };
  const offA = subscribe(a);
  const offB = subscribe(b);
  expect(FakeEventSource.all).toHaveLength(1);
  expect(last().url).toBe("/api/events");

  last().onopen?.();
  expect(a.onOpen).toHaveBeenCalledOnce();
  last().onmessage?.({ data: JSON.stringify({ table: "tasks", id: 1, taskId: null, runId: null }) });
  expect(a.onChange).toHaveBeenCalledWith({ table: "tasks", id: 1, taskId: null, runId: null });
  expect(b.onChange).toHaveBeenCalledOnce();

  offA();
  expect(last().readyState).toBe(0);
  offB();
  expect(last().readyState).toBe(2);
  unsubscribe.push(subscribe({}));
  expect(FakeEventSource.all).toHaveLength(2);
});

it("counts failed tries, goes offline after five, and reconnect starts over", () => {
  const states: [Conn, number][] = [];
  unsubscribe.push(subscribe({ onConn: (c, a) => states.push([c, a]) }));
  const es = last();
  es.onopen?.();
  for (let i = 0; i < 6; i++) es.onerror?.();
  expect(states).toEqual([
    ["loading", 1],
    ["live", 1],
    ["reconnecting", 1],
    ["reconnecting", 2],
    ["reconnecting", 3],
    ["reconnecting", 4],
    ["reconnecting", 5],
    ["offline", 5],
  ]);
  expect(es.readyState).toBe(2);

  states.length = 0;
  reconnect();
  expect(FakeEventSource.all).toHaveLength(2);
  last().onopen?.();
  expect(states).toEqual([
    ["reconnecting", 1],
    ["live", 1],
  ]);
});

it("goes offline at once when the browser gives up", () => {
  const onConn = vi.fn();
  unsubscribe.push(subscribe({ onConn }));
  last().readyState = 2;
  last().onerror?.();
  expect(onConn).toHaveBeenLastCalledWith("offline", 1);
});
