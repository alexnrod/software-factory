import { useEffect, useState, type ReactNode } from "react";
import { Board, getJson } from "./Board";
import type { Route } from "./Shell";
import { byPrio, NEEDS, RUNNING, TaskCard, type ListTask, type Live } from "./TaskCard";
import { TaskDetail } from "./TaskDetail";

interface Named {
  id: number;
  name?: string;
  title?: string;
}

interface Change {
  table: string;
  taskId: number | null;
  runId: number | null;
}

interface ToolEvent {
  eventType: string;
  payload: { tool?: string; input?: unknown };
}

/** `Bash npx jest`: the tool and its first string argument (command, file path, pattern). */
export function toolSummary(events: ToolEvent[]): string | null {
  const ev = events.findLast((e) => e.eventType === "tool_use");
  if (!ev) return null;
  const input = ev.payload.input;
  const arg = typeof input === "string" ? input : Object.values(input ?? {}).find((v) => typeof v === "string");
  return `${ev.payload.tool ?? ""} ${typeof arg === "string" ? arg : ""}`.trim();
}

function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia("(min-width: 900px)").matches);
  useEffect(() => {
    const mq = matchMedia("(min-width: 900px)");
    const onChange = () => {
      setWide(mq.matches);
    };
    mq.addEventListener("change", onChange);
    return () => {
      mq.removeEventListener("change", onChange);
    };
  }, []);
  return wide;
}

export function Overview({ route }: { route: Route }) {
  const [tasks, setTasks] = useState<ListTask[] | null>(null);
  const [projects, setProjects] = useState(new Map<number, string>());
  const [epics, setEpics] = useState(new Map<number, string>());
  const [live, setLive] = useState<Record<number, Live>>({});
  const [error, setError] = useState<string | null>(null);
  const wide = useWide();

  useEffect(() => {
    let closed = false;
    let latest = 0;
    let current: ListTask[] = [];
    const liveSeq: Record<number, number> = {};
    const runOf: Record<number, number> = {}; // runId → taskId of each running task's newest run

    // Newest response per task wins, like the list reload below.
    const loadLive = (taskId: number) => {
      const seq = (liveSeq[taskId] = (liveSeq[taskId] ?? 0) + 1);
      getJson<{ id: number; startedAt: string }[]>(`/api/tasks/${String(taskId)}/runs`)
        .then(async (runs) => {
          const run = runs.at(-1);
          if (!run) return undefined;
          // shortcut: refetches the whole event list per event, add an endpoint for the latest event if logs get long.
          const events = await getJson<ToolEvent[]>(`/api/runs/${String(run.id)}/events`);
          return { runId: run.id, startedAt: run.startedAt, lastTool: toolSummary(events) };
        })
        .then(
          (info) => {
            if (closed || seq !== liveSeq[taskId] || !info) return;
            runOf[info.runId] = taskId;
            setLive((l) => ({ ...l, [taskId]: info }));
          },
          () => undefined, // the card falls back to "Starting…"
        );
    };

    const load = () => {
      const seq = ++latest;
      Promise.all([getJson<ListTask[]>("/api/tasks"), getJson<Named[]>("/api/projects"), getJson<Named[]>("/api/epics")]).then(
        ([t, p, e]) => {
          if (closed || seq !== latest) return;
          current = t;
          setTasks(t);
          setProjects(new Map(p.map((x) => [x.id, x.name ?? ""])));
          setEpics(new Map(e.map((x) => [x.id, x.title ?? ""])));
          setError(null);
          for (const task of t) if (RUNNING.includes(task.status)) loadLive(task.id);
        },
        (err: unknown) => {
          if (!closed && seq === latest) setError(err instanceof Error ? err.message : String(err));
        },
      );
    };

    load();
    const events = new EventSource("/api/events");
    events.onopen = load; // after a reconnect, changes made while offline are picked up
    events.onmessage = (e: MessageEvent<string>) => {
      const c = JSON.parse(e.data) as Change;
      const taskId = c.table === "tasks" ? null : c.table === "runs" ? c.taskId : c.runId === null ? undefined : runOf[c.runId];
      if (taskId === null) load();
      else if (taskId !== undefined && current.some((t) => t.id === taskId && RUNNING.includes(t.status))) loadLive(taskId);
    };
    return () => {
      closed = true;
      events.close();
    };
  }, []);

  const all = tasks ?? [];
  const needs = all.filter((t) => NEEDS.includes(t.status)).sort((a, b) => NEEDS.indexOf(a.status) - NEEDS.indexOf(b.status) || byPrio(a, b));
  const running = all.filter((t) => RUNNING.includes(t.status));
  const backlog = all.filter((t) => t.status === "backlog").sort(byPrio);
  const done = all.filter((t) => t.status === "done" || t.status === "rejected").sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const board = route.view === "board";
  // On a wide overview the detail pane is never empty: show the first task that needs attention. The board opens it as a drawer only on selection.
  const selected = route.id ?? (wide && !board ? (needs[0] ?? running[0] ?? all[0])?.id ?? null : null);
  const card = (t: ListTask) => (
    <TaskCard key={t.id} task={t} href={`${board ? "#/board/" : "#/task/"}${String(t.id)}`} project={projects.get(t.projectId) ?? ""} epic={t.epicId === null ? undefined : epics.get(t.epicId)} live={live[t.id]} selected={t.id === selected} />
  );

  const group = (title: string, items: ListTask[], empty: ReactNode) =>
    (items.length > 0 || empty) && (
      <section className="group" aria-label={title}>
        <h2>
          {title} <span>{items.length}</span>
        </h2>
        {items.length > 0 ? (
          <ul>{items.map(card)}</ul>
        ) : (
          empty
        )}
      </section>
    );

  const alert = error && (
    <p className="empty" role="alert">
      {error}
    </p>
  );

  if (board)
    return (
      <main className="body">
        {alert}
        <Board tasks={tasks} card={card} />
        <div className="scrim" aria-hidden="true" onClick={() => (location.hash = "#/board")}></div>
        <article className="pane detail" aria-label="Task detail">
          {selected !== null && (
            <>
              {/* shortcut: a bare close link above the pre-design detail, task 39 moves it into the detail header */}
              <a className="btn btn-quiet" href="#/board">
                Close
              </a>
              <TaskDetail key={selected} taskId={selected} />
            </>
          )}
        </article>
      </main>
    );

  return (
    <main className="body">
      <section className="pane list" aria-label="Tasks" aria-busy={tasks === null}>
        {alert}
        {tasks === null ? (
          <p className="sr-only">Loading tasks</p>
        ) : (
          <>
            {group(
              "Needs you",
              needs,
              <p className="empty">
                <strong>Nothing is waiting for you</strong>Plans to approve, pull requests to merge and failed tasks show up here.
              </p>,
            )}
            {group("Running now", running, <p className="empty">No agent is running.</p>)}
            {group(
              "Backlog",
              backlog,
              <div className="empty">
                <strong>The backlog is empty</strong>Agents pick up work from here in priority order. Describe the next thing to build.
              </div>,
            )}
            {group("Recently done", done, null)}
          </>
        )}
        <p className="keys" aria-hidden="true">
          <span>
            <kbd>N</kbd> create
          </span>
          <span>
            <kbd>B</kbd> board
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
        </p>
      </section>
      {/* shortcut: the pre-design task detail, task 39 replaces it */}
      <article className="pane detail" aria-label="Task detail">
        {selected !== null && <TaskDetail key={selected} taskId={selected} />}
      </article>
    </main>
  );
}
