import { useEffect, useState } from "react";

/** A change notification from `/api/events`. */
export interface Change {
  table: string;
  id: number;
  taskId: number | null;
  runId: number | null;
}

export type Conn = "loading" | "live" | "reconnecting" | "offline";

export interface Listener {
  onChange?: (c: Change) => void;
  /** Fires on every (re)connect: reload what may have changed while the stream was down. */
  onOpen?: () => void;
  onConn?: (conn: Conn, attempt: number) => void;
}

const MAX_TRIES = 5;
const listeners = new Set<Listener>();
let source: EventSource | null = null;
let conn: Conn = "loading";
let attempt = 1;

function setConn(c: Conn, a: number) {
  conn = c;
  attempt = a;
  for (const l of listeners) l.onConn?.(c, a);
}

function open() {
  const es = new EventSource("/api/events");
  source = es;
  es.onopen = () => {
    setConn("live", 1);
    for (const l of listeners) l.onOpen?.();
  };
  es.onmessage = (e: MessageEvent<string>) => {
    const c = JSON.parse(e.data) as Change;
    for (const l of listeners) l.onChange?.(c);
  };
  // The browser retries on its own; each error while retrying is one failed try.
  es.onerror = () => {
    const next = conn === "reconnecting" ? attempt + 1 : 1;
    if (es.readyState === EventSource.CLOSED || next > MAX_TRIES) {
      es.close();
      setConn("offline", attempt);
    } else setConn("reconnecting", next);
  };
}

/** One shared stream for the whole app: opened by the first listener, closed after the last one leaves. */
export function subscribe(l: Listener): () => void {
  listeners.add(l);
  if (!source) open();
  l.onConn?.(conn, attempt);
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) {
      source?.close();
      source = null;
      conn = "loading";
      attempt = 1;
    }
  };
}

/** Drops the current stream and connects again, starting the try count over. */
export function reconnect() {
  source?.close();
  setConn("reconnecting", 1);
  open();
}

export function useConn(): { conn: Conn; attempt: number } {
  const [state, setState] = useState({ conn, attempt });
  useEffect(
    () =>
      subscribe({
        onConn: (c, a) => {
          setState({ conn: c, attempt: a });
        },
      }),
    [],
  );
  return state;
}
