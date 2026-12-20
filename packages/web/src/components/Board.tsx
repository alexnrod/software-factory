import type { ReactNode } from "react";
import { byPrio, type ListTask } from "./TaskCard";

const COLUMNS = [
  { title: "Backlog", states: ["backlog"], tone: "idle" },
  { title: "Plan and approval", states: ["planning", "awaiting_approval"], tone: "plan" },
  { title: "In progress", states: ["implementing", "verifying", "reviewing"], tone: "build" },
  { title: "Ready to merge", states: ["review"], tone: "you" },
  { title: "Done", states: ["done"], tone: "done" },
  { title: "Stopped", states: ["failed", "rejected"], tone: "bad" },
];

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${String(res.status)}`);
  return (await res.json()) as T;
}

// Errors carry the API's `{ error }` message, so the user sees why an action was refused.
export async function postJson<T>(url: string, body: object = {}): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${url}: HTTP ${String(res.status)}`);
  return data;
}

/** The design's six columns; within a column tasks sort by state order, then priority. `tasks` is null while loading. */
export function Board({ tasks, card }: { tasks: ListTask[] | null; card: (t: ListTask) => ReactNode }) {
  return (
    <section className="pane board" aria-label="Board" aria-busy={tasks === null}>
      {COLUMNS.map((c) => {
        const items = (tasks ?? []).filter((t) => c.states.includes(t.status)).sort((a, b) => c.states.indexOf(a.status) - c.states.indexOf(b.status) || byPrio(a, b));
        return (
          <section key={c.title} className="col" data-tone={c.tone} aria-label={c.title}>
            <h2>
              {c.title} <span>{tasks === null ? "" : items.length}</span>
            </h2>
            {tasks === null ? null : items.length > 0 ? (
              <ul>{items.map(card)}</ul>
            ) : (
              <p className="col-empty">{c.title === "Backlog" ? "Backlog is empty. Press N to create a task." : "No tasks here."}</p>
            )}
          </section>
        );
      })}
    </section>
  );
}
