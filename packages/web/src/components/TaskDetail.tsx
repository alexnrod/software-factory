import { Attachments } from "./Attachments";
import { Expandable, Markdown } from "./Markdown";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { subscribe } from "../live";
import { getJson } from "./Board";
import { DecisionBar, HeadActions } from "./TaskActions";
import { Chip, clock, Icon, Line, Prio, prNumber, rel, Since, mmss, type ListTask } from "./TaskCard";

interface Task extends ListTask {
  description: string;
  plan: string | null;
  readinessReasons: string[];
  cost: number;
  tokens: number;
  runs: number;
  agentSeconds: number;
}

interface Run {
  id: number;
  stage: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  cost: number | null;
  tokens: number | null;
  exitReason: string | null;
}

interface Approval {
  id: number;
  decision: "approve" | "reject";
  comment: string | null;
  createdAt: string;
}

interface Round {
  round: number;
  reviewUrl: string;
  findings: { path: string; line: number; severity: string; comment: string; resolution: "fixed" | "rejected" | "open" }[];
  decisions: { finding: string; judgment: string; reason: string }[];
}

// The payload is the engine's RunEvent.
interface RunEvent {
  id: number;
  eventType: string;
  timestamp: string;
  payload: { message?: string; tool?: string; input?: unknown; output?: string; cost?: number; tokens?: number };
}

const STAGE_LABEL: Record<string, string> = { planning: "Planning", implementing: "Implementing", verifying: "Verifying", reviewing: "Reviewing" };
const RUN_STATUS: Record<string, string> = { running: "Running", succeeded: "Succeeded", failed: "Failed" };
const SEV: Record<string, string> = { must: "Must fix", should: "Should fix", nice: "Nice to have" };
const RESOLUTION = { fixed: "Fixed", rejected: "Declined by agent", open: "Open" };

export const usd = (n: number) => `$${n.toFixed(2)}`;
export const tok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : String(n));
const dur = (s: number) => (s >= 60 ? `${String(Math.floor(s / 60))} min ${String(Math.floor(s % 60))} s` : `${String(Math.floor(s))} s`);
const clip = (text: string) => (text.length > 500 ? `${text.slice(0, 500)}…` : text);
export const When = ({ iso }: { iso: string }) => (
  <time dateTime={iso} title={new Date(iso).toLocaleString()}>
    {rel(iso)}
  </time>
);

function Event({ e, start }: { e: RunEvent; start: string }) {
  const p = e.payload;
  const at = <time>{mmss(Math.max(0, Date.parse(e.timestamp) - Date.parse(start)) / 1000)}</time>;
  if (e.eventType === "tool_use")
    return (
      <li className="ev">
        {at}
        <span className="ev-tag">{p.tool}</span>
        <code className="ev-in">{clip(typeof p.input === "string" ? p.input : JSON.stringify(p.input))}</code>
      </li>
    );
  if (e.eventType === "tool_result")
    return (
      <li className="ev">
        {at}
        <span className="ev-tag">Output</span>
        <pre className="ev-out">{clip(p.output ?? "")}</pre>
      </li>
    );
  const [tag, text] =
    e.eventType === "result" ? ["Result", `${usd(p.cost ?? 0)}, ${tok(p.tokens ?? 0)} tokens`] : e.eventType === "error" ? ["Error", p.message] : ["Agent", p.message];
  return (
    <li className="ev" data-ok={e.eventType === "error" ? "false" : undefined}>
      {at}
      <span className="ev-tag">{tag}</span>
      <div className="ev-say">{text}</div>
    </li>
  );
}

/** A run's event log that keeps the latest line in view until the owner scrolls up. */
function Log({ count, label, children }: { count: number; label: string; children: ReactNode }) {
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
      tabIndex={0}
      aria-label={label}
      onScroll={(e) => {
        const log = e.currentTarget;
        follow.current = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      }}
    >
      {children}
    </ol>
  );
}

function RunItem({ run, events, open, toggle }: { run: Run; events: RunEvent[]; open: boolean; toggle: () => void }) {
  const live = run.status === "running";
  const body = `body-${String(run.id)}`;
  const label = `Event log, ${STAGE_LABEL[run.stage] ?? run.stage} run ${String(run.id)}`;
  return (
    <li className="run" data-status={run.status} data-stage={run.stage}>
      <span className="run-dot" aria-hidden="true"></span>
      <button className="run-head" type="button" aria-expanded={open} aria-controls={body} onClick={toggle}>
        <span className="run-name">
          {STAGE_LABEL[run.stage] ?? run.stage} <span className="run-status">{RUN_STATUS[run.status] ?? run.status}</span>
        </span>
        <span className="run-meta">
          <span>{clock(run.startedAt)}</span>
          <span>{run.finishedAt ? dur((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000) : <Since since={run.startedAt} />}</span>
          <span>{tok(run.tokens ?? 0)} tokens</span>
          <span>{usd(run.cost ?? 0)}</span>
        </span>
        <Icon>
          <path d="M6 4l4 4-4 4" />
        </Icon>
      </button>
      {open && (
        <div className="run-body" id={body}>
          <Log count={events.length} label={label}>
            {events.map((e) => (
              <Event key={e.id} e={e} start={run.startedAt} />
            ))}
          </Log>
          <div className="log-foot">
            {live ? (
              <>
                <span className="live">
                  <span className="glyph" style={{ animation: "pulse 1.6s ease-in-out infinite" }}></span>Streaming, following the latest line
                </span>
                <span className="paused">Stream paused. Lines will catch up when the connection is back.</span>
              </>
            ) : (
              <>
                <span>Run {run.id}</span>
                {run.exitReason && <span>Exit: {run.exitReason}</span>}
                {run.finishedAt && <span>ended {clock(run.finishedAt)}</span>}
              </>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function RoundItem({ r }: { r: Round }) {
  const sevs = [...new Set([...Object.keys(SEV), ...r.findings.map((f) => f.severity)])]
    .map((s) => [s, r.findings.filter((f) => f.severity === s)] as const)
    .filter(([, fs]) => fs.length > 0);
  const declined = r.decisions.filter((d) => d.judgment !== "real_issue");
  return (
    <li>
      <div className="row-head">
        <b>Round {r.round}</b>
        <span>{sevs.length ? sevs.map(([s, fs]) => `${String(fs.length)} ${(SEV[s] ?? s).toLowerCase()}`).join(", ") : "No findings"}</span>
        <a href={r.reviewUrl} target="_blank" rel="noopener" style={{ marginLeft: "auto" }}>
          Review on GitHub
        </a>
      </div>
      {sevs.map(([s, fs]) => (
        <div className="sev" data-sev={s} key={s}>
          <h4>{SEV[s] ?? s}</h4>
          <ul>
            {fs.map((f, i) => (
              <li key={i}>
                <span>{f.comment}</span>
                <span className="tag">{RESOLUTION[f.resolution]}</span>
                <span className="mono">
                  {f.path}:{f.line}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {declined.map((d, i) => (
        <div className="decision" key={i}>
          <b>Decision: finding declined.</b> {d.finding}
          <br />
          <span className="muted">Agent&apos;s reason:</span> {d.reason}
        </div>
      ))}
    </li>
  );
}

export function TaskDetail({ taskId, back, projects, epics }: { taskId: number; back: "#/" | "#/board"; projects: Map<number, string>; epics: Map<number, string> }) {
  const [task, setTask] = useState<Task | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [events, setEvents] = useState<Record<number, RunEvent[]>>({});
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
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
      Promise.all([getJson<Task>(base), getJson<Run[]>(`${base}/runs`), getJson<Approval[]>(`${base}/approvals`), getJson<Round[]>(`${base}/review-rounds`)])
        .then(([t, r, a, rr]) => {
          if (closed || seq !== latest) return;
          runIds = new Set(r.map((run) => run.id));
          setTask(t);
          setRuns(r);
          setApprovals(a);
          setRounds(rr);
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

  const backLink = (
    <a className={back === "#/board" ? "btn btn-quiet" : "btn btn-quiet only-narrow"} href={back}>
      <Icon>{back === "#/board" ? <path d="M4 4l8 8M12 4l-8 8" /> : <path d="M10 4L6 8l4 4" />}</Icon>
      {back === "#/board" ? "Close" : "Overview"}
    </a>
  );
  if (!task)
    return (
      <>
        <div className="d-top">{backLink}</div>
        {error && (
          <div className="empty" role="alert">
            <strong>This task could not be loaded</strong>
            {error}
          </div>
        )}
      </>
    );

  const last = runs.at(-1);
  const pr = prNumber(task.prUrl);
  const s = task.status;
  return (
    <>
      <header className="d-head">
        <div className="d-top">
          {backLink}
          <span className="mono">T-{task.id}</span>
          <span>{projects.get(task.projectId)}</span>
          {task.epicId !== null && (
            <a className="etag" href={`#/epics/${String(task.epicId)}`}>
              <span>{epics.get(task.epicId) ?? `E-${String(task.epicId)}`}</span>
            </a>
          )}
        </div>
        <div className="d-title">
          <h1>{task.title}</h1>
          <div className="d-acts">
            <HeadActions taskId={task.id} status={s} prUrl={task.prUrl} />
          </div>
        </div>
        <div className="d-meta">
          <Chip status={s} />
          <Prio p={task.priority} />
          {task.attemptCount > 0 && <span>Attempt {task.attemptCount}</span>}
          {task.prUrl && (
            <a className="chip" data-tone="idle" href={task.prUrl} target="_blank" rel="noopener">
              {pr ? `#${pr}` : "Pull request"}
            </a>
          )}
          <span>
            Created <When iso={task.createdAt} />
          </span>
          <span>
            Updated <When iso={task.updatedAt} />
          </span>
        </div>
        <Line status={s} failedStage={last?.stage} />
      </header>
      {error && (
        <p className="note" data-tone="bad" role="alert">
          {error}
        </p>
      )}
      {s === "failed" && (
        <section className="sec" aria-label="Failure">
          <div className="note" data-tone="bad" style={{ margin: 0 }}>
            <strong>The factory stopped working on this task.</strong>
            {last?.exitReason ? <pre className="out">{last.exitReason}</pre> : "The run ended without a reason."}
          </div>
        </section>
      )}
      {s === "review" && (
        <section className="sec" aria-label="Next step">
          <div className="note" data-tone="you" style={{ margin: 0 }}>
            <strong>Agent review is finished. The pull request is yours to merge or close.</strong>Merging on GitHub moves this task to Done.
          </div>
        </section>
      )}
      <div className="d-cols">
        <div>
          <section className="sec" aria-label="Description">
            <Expandable title="Description" canExpand={Boolean(task.description)}>
              {task.description ? <Markdown source={task.description} /> : <p className="muted">No description.</p>}
            </Expandable>
          </section>
          <section className="sec attach" aria-label="Attachments">
            <Attachments owner="task" id={task.id} />
          </section>
          <section className="sec" aria-label="Plan">
            {task.plan ? (
              <Expandable title="Plan">
                {task.readinessStatus && (
                  <div className="note" data-tone={task.readinessStatus === "ready" ? "run" : "you"}>
                    <strong>{task.readinessStatus === "ready" ? "Agent's assessment: ready to implement" : "Agent's assessment: needs more information"}</strong>
                    <ul>
                      {task.readinessReasons.map((reason, i) => (
                        <li key={i}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <Markdown source={task.plan} />
              </Expandable>
            ) : (
              <>
              <h2>Plan</h2>
              <p className="muted">
                {s === "planning" ? "The planning run is writing the plan. It appears here when the run ends." : "No plan yet. Start planning and an agent writes one for your approval."}
              </p>
              </>
            )}
          </section>
          <section className="sec" aria-label="Approvals">
            <h2>Approvals</h2>
            {approvals.length ? (
              <ul className="rows">
                {approvals.map((a) => (
                  <li key={a.id}>
                    <div className="row-head">
                      <b>{a.decision === "approve" ? "Approved" : "Rejected"}</b>
                      <When iso={a.createdAt} />
                    </div>
                    {a.comment ? <p className="quote">{a.comment}</p> : <p className="quote muted">No comment</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{s === "awaiting_approval" ? "Waiting for your decision. No code is written before you approve." : "No decisions yet."}</p>
            )}
          </section>
          <section className="sec" aria-label="Review rounds">
            <h2>Review rounds</h2>
            {rounds.length ? (
              <ul className="rows">
                {rounds.map((r) => (
                  <RoundItem key={r.round} r={r} />
                ))}
              </ul>
            ) : (
              <p className="muted">No review yet. A second agent reviews the pull request after the checks pass.</p>
            )}
          </section>
        </div>
        <div>
          <section className="sec" aria-label="Runs">
            <h2>
              Runs<span className="sec-x">{runs.length ? "Select a run to see its log" : ""}</span>
            </h2>
            {runs.length ? (
              <ol className="runs">
                {runs.map((run) => (
                  <RunItem
                    key={run.id}
                    run={run}
                    events={events[run.id] ?? []}
                    open={toggled[run.id] ?? run.status === "running"}
                    toggle={() => {
                      setToggled((t) => ({ ...t, [run.id]: !(t[run.id] ?? run.status === "running") }));
                    }}
                  />
                ))}
              </ol>
            ) : (
              <p className="muted">No runs yet.</p>
            )}
          </section>
          <section className="sec" aria-label="Cost and tokens">
            <h2>Cost and tokens</h2>
            <dl className="totals">
              <div>
                <dt>Cost</dt>
                <dd>{usd(task.cost)}</dd>
              </div>
              <div>
                <dt>Tokens</dt>
                <dd>{tok(task.tokens)}</dd>
              </div>
              <div>
                <dt>Runs</dt>
                <dd>{task.runs}</dd>
              </div>
              <div>
                <dt>Agent time</dt>
                <dd>{Math.round(task.agentSeconds / 60)} min</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
      {s === "awaiting_approval" && <DecisionBar taskId={task.id} />}
    </>
  );
}
