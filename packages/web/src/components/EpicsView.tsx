import { Attachments } from "./Attachments";
import { Markdown } from "./Markdown";
import { useEffect, useState } from "react";
import { getJson } from "./Board";
import { subscribe } from "../live";
import { useWide } from "./Overview";
import { CreateDialog } from "./CreateDialog";
import type { Route } from "./Shell";
import { Icon, NEEDS, RUNNING, TaskCard, type ListTask } from "./TaskCard";
import { tok, usd, When } from "./TaskDetail";

interface Epic {
  id: number;
  title: string;
  description: string;
  createdAt: string;
  taskCounts: Record<string, number>;
}

interface EpicDetail extends Epic {
  tasks: ListTask[];
  cost: number;
  tokens: number;
  runs: number;
}

const FILL: Record<string, string> = { done: "--c-done", awaiting_approval: "--c-you", review: "--c-you", planning: "--c-plan", implementing: "--c-build", verifying: "--c-verify", reviewing: "--c-review", failed: "--c-bad" };
const RANK = ["done", "review", "reviewing", "verifying", "implementing", "awaiting_approval", "planning", "failed", "backlog", "rejected"];
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const byRank = (a: ListTask, b: ListTask) => RANK.indexOf(a.status) - RANK.indexOf(b.status);

/** "2 of 5 done, 1 needs you, 1 running" and one bar segment per task, in the design's state order. */
export function progress(counts: Record<string, number>, large = false) {
  const n = (states: string[]) => states.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
  const total = n(RANK);
  const [done, needs, running] = [n(["done"]), n(NEEDS), n(RUNNING)];
  const text = total ? `${String(done)} of ${String(total)} done${needs ? `, ${String(needs)} need${needs === 1 ? "s" : ""} you` : ""}${running ? `, ${String(running)} running` : ""}` : "No tasks yet";
  const segments = RANK.flatMap((s) => Array.from({ length: counts[s] ?? 0 }, () => s));
  return {
    text,
    bar: (
      <span className={large ? "prog prog-lg" : "prog"} role="img" aria-label={text}>
        {(segments.length ? segments : [""]).map((s, i) => (
          <i key={i} data-s={s} style={FILL[s] ? { background: `var(${FILL[s]})` } : undefined}></i>
        ))}
      </span>
    ),
  };
}

function EpicPane({ epic, projects }: { epic: EpicDetail; projects: Map<number, string> }) {
  const [adding, setAdding] = useState(false);
  const x = progress(epic.taskCounts, true);
  const names = [...new Set(epic.tasks.map((t) => projects.get(t.projectId) ?? ""))].filter(Boolean);
  return (
    <>
      <header className="d-head">
        <div className="d-top">
          <a className="btn btn-quiet only-narrow" href="#/epics">
            <Icon>
              <path d="M10 4L6 8l4 4" />
            </Icon>
            Epics
          </a>
          <span className="mono">E-{epic.id}</span>
          <span>Epic</span>
        </div>
        <div className="d-title">
          <h1>{epic.title}</h1>
          <div className="d-acts">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                setAdding(true);
              }}
            >
              <Icon>
                <path d="M8 3v10M3 8h10" />
              </Icon>
              Add task
            </button>
          </div>
        </div>
        <div className="d-meta">
          <span>{x.text}</span>
          {names.length > 0 && <span>{names.join(", ")}</span>}
          <span>
            Created <When iso={epic.createdAt} />
          </span>
        </div>
        {x.bar}
      </header>
      <div className="d-cols">
        <div>
          <section className="sec" aria-label="Tasks">
            <h2>
              Tasks<span className="sec-x">{epic.tasks.length}</span>
            </h2>
            {epic.tasks.length ? (
              <ul className="epic-tasks">
                {epic.tasks.toSorted(byRank).map((t) => (
                  // shortcut: running cards show "Starting…" without the live tool line and clock, which the overview loads per run.
                  <TaskCard key={t.id} task={t} href={`#/task/${String(t.id)}`} project={projects.get(t.projectId) ?? ""} selected={false} />
                ))}
              </ul>
            ) : (
              <div className="empty" style={{ margin: 0 }}>
                <strong>This epic has no tasks yet</strong>Agents work on tasks. Break the goal into the first change you want to see.
              </div>
            )}
          </section>
        </div>
        <div>
          <section className="sec" aria-label="Description">
            <h2>Description</h2>
            {epic.description ? <Markdown source={epic.description} /> : <p className="muted">No description.</p>}
          </section>
          <section className="sec attach" aria-label="Attachments">
            <Attachments owner="epic" id={epic.id} />
          </section>
          <section className="sec" aria-label="Cost and tokens">
            <h2>Cost and tokens</h2>
            <dl className="totals">
              <div>
                <dt>Cost</dt>
                <dd>{usd(epic.cost)}</dd>
              </div>
              <div>
                <dt>Tokens</dt>
                <dd>{tok(epic.tokens)}</dd>
              </div>
              <div>
                <dt>Runs</dt>
                <dd>{epic.runs}</dd>
              </div>
              <div>
                <dt>Tasks</dt>
                <dd>{epic.tasks.length}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
      {adding && (
        <CreateDialog
          epicId={epic.id}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

export function EpicsView({ route }: { route: Route }) {
  const [epics, setEpics] = useState<Epic[] | null>(null);
  const [projects, setProjects] = useState(new Map<number, string>());
  const [detail, setDetail] = useState<EpicDetail | string | null>(null); // a string is the detail's load error
  const [error, setError] = useState<string | null>(null);
  const wide = useWide();
  // A wide screen always shows an epic; a narrow one shows the list until one is picked.
  const selected = route.id ?? (wide ? (epics?.[0]?.id ?? null) : null);

  useEffect(() => {
    let closed = false;
    let latest = 0;
    const load = () => {
      const seq = ++latest;
      Promise.all([getJson<Epic[]>("/api/epics"), getJson<{ id: number; name: string }[]>("/api/projects"), selected === null ? null : getJson<EpicDetail>(`/api/epics/${String(selected)}`).catch(message)]).then(
        ([e, p, d]) => {
          if (closed || seq !== latest) return;
          setEpics(e);
          setProjects(new Map(p.map((x) => [x.id, x.name])));
          setDetail(d);
          setError(null);
        },
        (err: unknown) => {
          if (!closed && seq === latest) setError(message(err));
        },
      );
    };
    load();
    // Task changes move the counts; run changes move the cost.
    const unsubscribe = subscribe({
      onOpen: load,
      onChange: (c) => {
        if (c.table === "tasks" || c.table === "runs") load();
      },
    });
    return () => {
      closed = true;
      unsubscribe();
    };
  }, [selected]);

  const shown = typeof detail === "object" && detail?.id === selected ? detail : null;
  return (
    <main className="body">
      <section className="pane list" aria-label="Epics" aria-busy={epics === null}>
        {error && (
          <p className="empty" role="alert">
            {error}
          </p>
        )}
        {epics === null ? (
          <p className="sr-only">Loading epics</p>
        ) : epics.length === 0 ? (
          <div className="empty">
            <strong>No epics yet</strong>An epic groups the tasks for one goal. Create one with <code>factory epic add</code>.
          </div>
        ) : (
          <section className="group" aria-label="Epics">
            <h2>
              Epics <span>{epics.length}</span>
            </h2>
            <ul>
              {epics.map((e) => {
                const x = progress(e.taskCounts);
                const sel = e.id === selected;
                return (
                  <li key={e.id} className={sel ? "card is-sel" : "card"}>
                    <div>
                      <a className="card-title" href={`#/epics/${String(e.id)}`} aria-current={sel ? "true" : undefined}>
                        <span className="tid">E-{e.id}</span>
                        {e.title}
                      </a>
                      <div className="card-meta">{x.bar}</div>
                      <div className="card-ctx">{x.text}</div>
                    </div>
                    <div className="card-act"></div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </section>
      <article className="pane detail" aria-label="Epic detail">
        {shown ? (
          <EpicPane epic={shown} projects={projects} />
        ) : typeof detail === "string" ? (
          <div className="empty" role="alert">
            <strong>This epic could not be loaded</strong>
            {detail}
          </div>
        ) : (
          selected === null &&
          Boolean(epics?.length) && (
            <div className="empty" style={{ margin: "var(--sp-5)" }}>
              <strong>No epic selected</strong>Select an epic to see its tasks and progress.
            </div>
          )
        )}
      </article>
    </main>
  );
}
