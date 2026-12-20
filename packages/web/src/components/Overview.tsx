import { useEffect, useState, type ReactNode } from "react";
import { Board, getJson } from "./Board";
import { FilterBar, filterTasks, filtersActive, NO_FILTERS } from "./FilterBar";
import { subscribe } from "../live";
import type { Route } from "./Shell";
import { byPrio, NEEDS, RUNNING, TaskCard, type ListTask, type Live } from "./TaskCard";
import { TaskDetail } from "./TaskDetail";

interface Named {
  id: number;
  name?: string;
  title?: string;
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

export function useWide(): boolean {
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
  const [filters, setFilters] = useState(NO_FILTERS);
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
          return {
            runId: run.id,
            startedAt: run.startedAt,
            lastTool: toolSummary(events),
          };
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
    const unsubscribe = subscribe({
      onOpen: load,
      onChange: (c) => {
        const taskId = c.table === "tasks" ? null : c.table === "runs" ? c.taskId : c.runId === null ? undefined : runOf[c.runId];
        if (taskId === null) load();
        else if (taskId !== undefined && current.some((t) => t.id === taskId && RUNNING.includes(t.status))) loadLive(taskId);
      },
    });
    return () => {
      closed = true;
      unsubscribe();
    };
  }, []);

  const all = filterTasks(tasks ?? [], filters);
  const active = filtersActive(filters);
  const needs = all.filter((t) => NEEDS.includes(t.status)).sort((a, b) => NEEDS.indexOf(a.status) - NEEDS.indexOf(b.status) || byPrio(a, b));
  const running = all.filter((t) => RUNNING.includes(t.status));
  const backlog = all.filter((t) => t.status === "backlog").sort(byPrio);
  const done = all.filter((t) => t.status === "done" || t.status === "rejected").sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const board = route.view === "board";
  // On a wide overview the detail pane is never empty: show the first task that needs attention. The board opens it as a drawer only on selection.
  const selected = route.id ?? (wide && !board ? ((needs[0] ?? running[0] ?? all[0])?.id ?? null) : null);
  const card = (t: ListTask) => (
    <TaskCard
      key={t.id}
      task={t}
      href={`${board ? "#/board/" : "#/task/"}${String(t.id)}`}
      project={projects.get(t.projectId) ?? ""}
      epic={t.epicId === null ? undefined : epics.get(t.epicId)}
      live={live[t.id]}
      selected={t.id === selected}
    />
  );

  // While filtering, empty groups hide instead of showing their empty-state copy.
  const group = (title: string, items: ListTask[], empty: ReactNode) =>
    (items.length > 0 || (empty && !active)) && (
      <section className="group" aria-label={title}>
        <h2>
          {title} <span>{items.length}</span>
        </h2>
        {items.length > 0 ? <ul>{items.map(card)}</ul> : empty}
      </section>
    );

  const alert = error && (
    <p className="empty" role="alert">
      {error}
    </p>
  );

  const filterBar = <FilterBar filters={filters} onChange={setFilters} shown={all.length} total={tasks?.length ?? 0} projects={projects} epics={epics} />;

  if (board)
    return (
      <>
        {filterBar}
        <main className="body">
          {alert}
          <Board tasks={tasks && all} card={card} />
          <div className="scrim" aria-hidden="true" onClick={() => (location.hash = "#/board")}></div>
          <article className="pane detail" aria-label="Task detail">
            {selected !== null && <TaskDetail key={selected} taskId={selected} back="#/board" projects={projects} epics={epics} />}
          </article>
        </main>
      </>
    );

  return (
    <>
      {filterBar}
      <main className="body">
        <section className="pane list" aria-label="Tasks" aria-busy={tasks === null}>
          {alert}
          {tasks === null ? (
            <p className="sr-only">Loading tasks</p>
          ) : all.length === 0 && active ? (
            <div className="empty">
              <strong>No task matches these filters</strong>Change the search text or clear the filters to see all {tasks.length} tasks.
              <br />
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setFilters(NO_FILTERS);
                }}
              >
                Clear filters
              </button>
            </div>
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
              <kbd>/</kbd> search
            </span>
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
        <article className="pane detail" aria-label="Task detail">
          {selected !== null && <TaskDetail key={selected} taskId={selected} back="#/" projects={projects} epics={epics} />}
        </article>
      </main>
    </>
  );
}
