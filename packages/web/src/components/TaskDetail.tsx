import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { subscribe } from "../live";
import { getJson } from "./Board";
import "./TaskDetail.css";
import { TaskActions } from "./TaskActions";

interface Task {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  plan: string | null;
  readinessStatus: "ready" | "needs_info" | null;
  readinessReasons: string[];
  prUrl: string | null;
}

interface Run {
  id: number;
  stage: string;
  status: string;
  cost: number | null;
  tokens: number | null;
  exitReason: string | null;
}

interface Approval {
  id: number;
  decision: string;
  comment: string | null;
  createdAt: string;
}

// The payload is the engine's RunEvent.
interface RunEvent {
  id: number;
  eventType: string;
  payload: { message?: string; tool?: string; input?: unknown; output?: string; cost?: number; tokens?: number };
}

const usd = (cost: number | null) => (cost === null ? "–" : `$${cost.toFixed(2)}`);
const clip = (text: string) => (text.length > 500 ? `${text.slice(0, 500)}…` : text);

function describeEvent({ eventType, payload: p }: RunEvent): string {
  if (eventType === "tool_use") return `${p.tool ?? ""} ${clip(JSON.stringify(p.input))}`;
  if (eventType === "tool_result") return clip(p.output ?? "");
  if (eventType === "result") return `${usd(p.cost ?? null)}, ${String(p.tokens)} tokens`;
  return p.message ?? "";
}

/** A run's event log that keeps the latest line in view until the owner scrolls up. */
function Log({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const log = ref.current;
    if (log && follow.current) log.scrollTop = log.scrollHeight;
  }, [count]);
  return (
    <ol
      className="log"
      ref={ref}
      onScroll={(e) => {
        const log = e.currentTarget;
        follow.current = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      }}
    >
      {children}
    </ol>
  );
}

export function TaskDetail({ taskId }: { taskId: number }) {
  const [task, setTask] = useState<Task | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [events, setEvents] = useState<Record<number, RunEvent[]>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const base = `/api/tasks/${String(taskId)}`;
    let latest = 0;
    let closed = false;
    let runIds = new Set<number>();
    const fail = (e: unknown) => {
      if (!closed) setError(e instanceof Error ? e.message : String(e));
    };
    // Events only grow, so a slower, older response (fewer events) never replaces a newer one.
    const applyEvents = (runId: number, list: RunEvent[]) => {
      if (closed) return;
      setEvents((prev) => ((prev[runId]?.length ?? -1) > list.length ? prev : { ...prev, [runId]: list }));
    };
    const loadEvents = (runId: number) =>
      getJson<RunEvent[]>(`/api/runs/${String(runId)}/events`).then((list) => {
        applyEvents(runId, list);
      });
    const load = () => {
      const seq = ++latest;
      Promise.all([getJson<Task>(base), getJson<Run[]>(`${base}/runs`), getJson<Approval[]>(`${base}/approvals`)])
        .then(([t, r, a]) => {
          if (closed || seq !== latest) return;
          runIds = new Set(r.map((run) => run.id));
          setTask(t);
          setRuns(r);
          setApprovals(a);
          setError(null);
          return Promise.all(r.map((run) => loadEvents(run.id)));
        })
        .catch((e: unknown) => {
          if (seq === latest) fail(e);
        });
    };
    load();
    const unsubscribe = subscribe({
      onOpen: load,
      onChange: (change) => {
        if ((change.table === "tasks" && change.id === taskId) || (change.table === "runs" && change.taskId === taskId)) load();
        else if (change.table === "run_events" && change.runId !== null && runIds.has(change.runId))
          loadEvents(change.runId).catch(fail);
      },
    });
    return () => {
      closed = true;
      unsubscribe();
    };
  }, [taskId]);

  const total = runs.reduce((sum, run) => sum + (run.cost ?? 0), 0);

  return (
    <main className="detail">
      <a href="#/">← Board</a>
      {error && <p role="alert">{error}</p>}
      {task && (
        <>
          <h1>{task.title}</h1>
          <p className="meta">
            {task.status} · {task.priority} · {usd(total)}
          </p>
          <TaskActions taskId={task.id} status={task.status} />
          {task.prUrl && (
            <p>
              <a href={task.prUrl}>Pull request</a>
            </p>
          )}
          <h2>Description</h2>
          <pre className="text">{task.description || "None"}</pre>
          {task.plan && (
            <section aria-label="Plan">
              <h2>Plan</h2>
              {task.readinessStatus && <p className="meta">Readiness: {task.readinessStatus}</p>}
              {task.readinessReasons.length > 0 && (
                <ul>
                  {task.readinessReasons.map((reason, i) => (
                    <li key={i}>{reason}</li>
                  ))}
                </ul>
              )}
              <pre className="text">{task.plan}</pre>
            </section>
          )}
          {approvals.length > 0 && (
            <section aria-label="Approvals">
              <h2>Approvals</h2>
              <ul>
                {approvals.map((a) => (
                  <li key={a.id}>
                    {a.decision} · {new Date(a.createdAt).toLocaleString()}
                    {a.comment && `: ${a.comment}`}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <h2>Runs</h2>
          {runs.length === 0 && <p className="meta">None</p>}
          {runs.map((run) => (
            <details key={run.id} open={run.status === "running"} aria-label={`Run ${String(run.id)}`}>
              <summary>
                {run.stage} · {run.status} · {usd(run.cost)} · {run.tokens ?? "–"} tokens
              </summary>
              {run.exitReason && <p className="error">{run.exitReason}</p>}
              <Log count={events[run.id]?.length ?? 0}>
                {(events[run.id] ?? []).map((e) => (
                  <li key={e.id}>
                    <strong>{e.eventType}</strong> {describeEvent(e)}
                  </li>
                ))}
              </Log>
            </details>
          ))}
        </>
      )}
    </main>
  );
}
