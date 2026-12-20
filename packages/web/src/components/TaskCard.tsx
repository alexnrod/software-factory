import { useEffect, useState, type ReactNode } from "react";

export interface ListTask {
  id: number;
  projectId: number;
  epicId: number | null;
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
  status: string;
  attemptCount: number;
  readinessStatus: "ready" | "needs_info" | null;
  prUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The newest run of a running task: its start for the clock and a summary of its latest tool call. */
export interface Live {
  runId: number;
  startedAt: string;
  lastTool: string | null;
}

export const STATES: Record<string, { label: string; tone: string; hue?: string }> = {
  backlog: { label: "Backlog", tone: "idle" },
  planning: { label: "Planning", tone: "run", hue: "plan" },
  awaiting_approval: { label: "Awaiting approval", tone: "you" },
  implementing: { label: "Implementing", tone: "run", hue: "build" },
  verifying: { label: "Verifying", tone: "run", hue: "verify" },
  reviewing: { label: "Reviewing", tone: "run", hue: "review" },
  review: { label: "Ready to merge", tone: "you" },
  done: { label: "Done", tone: "ok", hue: "done" },
  failed: { label: "Failed", tone: "bad" },
  rejected: { label: "Rejected", tone: "idle" },
};
export const NEEDS = ["awaiting_approval", "review", "failed"];
export const RUNNING = ["planning", "implementing", "verifying", "reviewing"];
const STATIONS = ["Plan", "Approve", "Build", "Verify", "Review", "Merge"];
const STATION_KEY = ["plan", "approve", "build", "verify", "review", "merge"];
const STATION_INDEX: Record<string, number> = { backlog: -1, planning: 0, awaiting_approval: 1, implementing: 2, verifying: 3, reviewing: 4, review: 5, done: 6 };
const PRIO = { high: "High", medium: "Medium", low: "Low" };
const PRIO_ORDER = { high: 0, medium: 1, low: 2 };

export const byPrio = (a: ListTask, b: ListTask) => PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] || Date.parse(a.createdAt) - Date.parse(b.createdAt);
export const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export function rel(iso: string): string {
  const m = (Date.now() - Date.parse(iso)) / 60000;
  if (m < 1) return "just now";
  if (m < 60) return `${String(Math.floor(m))} min ago`;
  if (m < 1440) return `${String(Math.floor(m / 60))} h ago`;
  return `${String(Math.floor(m / 1440))} d ago`;
}
export const prNumber = (url: string | null) => url?.match(/\/pull\/(\d+)/)?.[1];

export const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="i" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export function Chip({ status }: { status: string }) {
  const s = STATES[status] ?? { label: status, tone: "idle" };
  const glyph = s.tone === "ok" ? <Icon><path d="M3.5 8.5l3 3 6-7" /></Icon> : s.tone === "bad" ? <Icon><path d="M4 4l8 8M12 4l-8 8" /></Icon> : <span className="glyph"></span>;
  return (
    <span className="chip" data-tone={s.tone} data-hue={s.hue}>
      {glyph}
      {s.label}
    </span>
  );
}

export function Prio({ p }: { p: ListTask["priority"] }) {
  return (
    <span className="prio" data-p={p}>
      <span className="prio-bars" aria-hidden="true">
        <i></i>
        <i></i>
        <i></i>
      </span>
      {PRIO[p]}
    </span>
  );
}

/** Each station's state: done, todo, or the current station's tone. A failed task stops at its last run's stage. */
function stations(status: string, failedStage?: string): string[] {
  let idx = STATION_INDEX[status] ?? -1;
  let cur = STATES[status]?.tone ?? "idle";
  if (status === "failed") [idx, cur] = [STATION_INDEX[failedStage ?? ""] ?? 2, "bad"];
  if (status === "rejected") [idx, cur] = [5, "bad"]; // rejected means the PR was closed
  return STATIONS.map((_, i) => (i < idx ? "done" : i === idx ? cur : "todo"));
}

export function Rail({ status }: { status: string }) {
  // shortcut: a failed task shows Build as the failed station because the list has no runs, read the last run's stage once the list API returns it.
  const st = stations(status);
  const at = st.findIndex((s) => s !== "done" && s !== "todo");
  const label = status === "done" ? "All six stations passed" : at < 0 ? "Not started" : `Station ${String(at + 1)} of 6, ${STATIONS[at] ?? ""}`;
  return (
    <span className="rail" role="img" aria-label={label}>
      {st.map((s, k) => (
        <i key={k} data-s={s} data-st={STATION_KEY[k]}></i>
      ))}
    </span>
  );
}

const STATION_SR: Record<string, string> = { done: "passed", todo: "not reached", run: "agent working", you: "waiting for you", bad: "stopped here" };

/** The labelled stage bar of the task detail. */
export function Line({ status, failedStage }: { status: string; failedStage?: string }) {
  const st = stations(status, failedStage);
  return (
    <ol className="line" aria-label="Progress on the line">
      {STATIONS.map((name, i) => (
        <li key={name} data-s={st[i]} data-st={STATION_KEY[i]}>
          {name}
          <span className="sr-only">, {STATION_SR[st[i] ?? "todo"]}</span>
        </li>
      ))}
    </ol>
  );
}

/** Minutes and seconds since `since`, ticking every second. */
export function Since({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return mmss(Math.max(0, now - Date.parse(since)) / 1000);
}

function Elapsed({ since }: { since: string }) {
  return (
    <span className="clock" aria-label="Elapsed">
      <span className="glyph" style={{ animation: "pulse 1.6s ease-in-out infinite" }}></span>
      <Since since={since} />
    </span>
  );
}

function contextLine(t: ListTask, live: Live | undefined): string {
  const pr = prNumber(t.prUrl);
  switch (t.status) {
    case "awaiting_approval":
      return `${t.readinessStatus === "ready" ? "Plan is ready" : "Agent needs more information"}, waiting since ${clock(t.updatedAt)}`;
    case "review":
      return pr ? `PR #${pr} is ready to merge` : "Pull request is ready to merge";
    case "failed":
      return t.attemptCount > 0 ? `Stopped after attempt ${String(t.attemptCount)}` : "Run failed";
    case "backlog":
      return `Added ${rel(t.createdAt)}`;
    case "done":
      return `${pr ? `PR #${pr} merged` : "Merged"} ${rel(t.updatedAt)}`;
    case "rejected":
      return `${pr ? `PR #${pr} closed` : "Closed"} ${rel(t.updatedAt)}`;
    default:
      return live?.lastTool ?? "Starting…";
  }
}

export function TaskCard({ task: t, href, project, epic, live, selected }: { task: ListTask; href: string; project: string; epic?: string; live?: Live; selected: boolean }) {
  const running = RUNNING.includes(t.status);
  return (
    <li className={selected ? "card is-sel" : "card"}>
      <div>
        <a className="card-title" href={href} aria-current={selected ? "true" : undefined}>
          <span className="tid">T-{t.id}</span>
          {t.title}
        </a>
        <div className="card-meta">
          <Chip status={t.status} />
          <Rail status={t.status} />
          <Prio p={t.priority} />
          <span className="muted">{project}</span>
          {epic !== undefined && t.epicId !== null && (
            <a className="etag" href={`#/epics/${String(t.epicId)}`} title={`Epic E-${String(t.epicId)}: ${epic}`}>
              <Icon>
                <path d="M8 2.5l5.5 3L8 8.5 2.5 5.5zM2.5 8.5L8 11.5l5.5-3M2.5 11.3L8 14.3l5.5-3" />
              </Icon>
              <span>{epic}</span>
            </a>
          )}
        </div>
        <div className={running ? "card-ctx mono" : "card-ctx"}>{contextLine(t, live)}</div>
      </div>
      <div className="card-act">{running && live && <Elapsed since={live.startedAt} />}</div>
    </li>
  );
}
