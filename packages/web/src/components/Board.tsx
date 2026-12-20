import { useEffect, useState } from "react";
import "./Board.css";
import { NewTaskForm } from "./NewTaskForm";
import { PushButton } from "./PushButton";

export interface Task {
  id: number;
  projectId: number;
  title: string;
  priority: "high" | "medium" | "low";
  status: string;
}

interface Project {
  id: number;
  name: string;
}

// The PRD's seven columns; verifying and reviewing are agent work, a rejected (closed) PR is finished.
export const COLUMNS = [
  { title: "Backlog", statuses: ["backlog"] },
  { title: "Planning", statuses: ["planning"] },
  { title: "Awaiting approval", statuses: ["awaiting_approval"] },
  { title: "Implementing", statuses: ["implementing", "verifying", "reviewing"] },
  { title: "Review", statuses: ["review"] },
  { title: "Done", statuses: ["done", "rejected"] },
  { title: "Failed", statuses: ["failed"] },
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

export function Board() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState(new Map<number, string>());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let latest = 0;
    let closed = false;
    // Refetch on every task change; only the newest response is applied, so a slow older one cannot overwrite it.
    const load = () => {
      const seq = ++latest;
      Promise.all([getJson<Task[]>("/api/tasks"), getJson<Project[]>("/api/projects")]).then(
        ([t, p]) => {
          if (closed || seq !== latest) return;
          setTasks(t);
          setProjects(new Map(p.map((x) => [x.id, x.name])));
          setError(null);
        },
        (e: unknown) => {
          if (!closed && seq === latest) setError(e instanceof Error ? e.message : String(e));
        },
      );
    };
    load();
    const events = new EventSource("/api/events");
    events.onopen = load; // after a reconnect, changes made while offline are picked up
    events.onmessage = (e: MessageEvent<string>) => {
      if ((JSON.parse(e.data) as { table: string }).table === "tasks") load();
    };
    return () => {
      closed = true;
      events.close();
    };
  }, []);

  return (
    <div className="legacy-board">
      {error && <p role="alert">{error}</p>}
      <PushButton />
      <NewTaskForm projects={projects} />
      <div className="columns">
        {COLUMNS.map((col) => (
          <section key={col.title} className="column" aria-label={col.title}>
            <h2>{col.title}</h2>
            {tasks
              .filter((t) => col.statuses.includes(t.status))
              .map((t) => (
                <a key={t.id} className="card" href={`#/task/${String(t.id)}`}>
                  <span className="title">{t.title}</span>
                  <span className={`priority ${t.priority}`}>{t.priority}</span>
                  <span className="project">{projects.get(t.projectId) ?? ""}</span>
                  {t.status !== col.statuses[0] && <span className="status">{t.status}</span>}
                </a>
              ))}
          </section>
        ))}
      </div>
    </div>
  );
}
