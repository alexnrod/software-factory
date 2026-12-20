import { useState } from "react";
import { useConn } from "../live";
import { postJson } from "./Board";
import { Icon } from "./TaskCard";

const ICONS = {
  ext: <path d="M6.5 3.5H3.5v9h9v-3M9.5 3.5h3v3M12.5 3.5L7.5 8.5" />,
  retry: <path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3" />,
  play: <path d="M5.5 3.5l6 4.5-6 4.5z" />,
};

/** Posts a task action. The detail view reloads on the task's change event. */
function useAct(taskId: number) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offline = useConn().conn === "offline";
  const act = (action: string, body?: object, then?: () => void) => {
    setBusy(true);
    postJson(`/api/tasks/${String(taskId)}/${action}`, body)
      .then(() => {
        setError(null);
        then?.();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return { act, error, disabled: busy || offline };
}

/** The header action of the task's state: Open PR, Retry or Start. */
export function HeadActions({ taskId, status, prUrl }: { taskId: number; status: string; prUrl: string | null }) {
  const { act, error, disabled } = useAct(taskId);
  const alert = error && <p className="err" role="alert">{error}</p>;
  if (status === "review" && prUrl)
    return (
      <a className="btn btn-primary" href={prUrl} target="_blank" rel="noopener">
        Open PR on GitHub <Icon>{ICONS.ext}</Icon>
      </a>
    );
  if (status === "failed")
    return (
      <>
        {alert}
        <button className="btn btn-primary" type="button" disabled={disabled} onClick={() => { act("retry"); }}>
          <Icon>{ICONS.retry}</Icon>Retry task
        </button>
      </>
    );
  if (status === "backlog")
    return (
      <>
        {alert}
        <button className="btn btn-primary" type="button" disabled={disabled} onClick={() => { act("start"); }}>
          <Icon>{ICONS.play}</Icon>Start planning
        </button>
      </>
    );
  return null;
}

/** The bar at the bottom of a task awaiting approval: approve with an optional comment, reject with a required one. */
export function DecisionBar({ taskId }: { taskId: number }) {
  const { act, error, disabled } = useAct(taskId);
  const [comment, setComment] = useState("");
  const [missing, setMissing] = useState(false);
  const clear = () => {
    setComment("");
  };
  const body = comment.trim() ? { comment } : {};
  return (
    <form
      className="decide"
      onSubmit={(e) => {
        e.preventDefault();
        act("approve", body, clear);
      }}
    >
      <label htmlFor="cmt">Your decision on this plan</label>
      <textarea
        className="field"
        id="cmt"
        rows={1}
        placeholder="Comment for the agent. Required to reject."
        aria-describedby="cmt-err"
        value={comment}
        onChange={(e) => {
          setComment(e.target.value);
          setMissing(false);
          e.target.style.height = "auto";
          e.target.style.height = `${String(e.target.scrollHeight)}px`;
        }}
      />
      <button
        className="btn btn-danger"
        type="button"
        disabled={disabled}
        onClick={() => {
          if (comment.trim()) act("reject", body, clear);
          else setMissing(true);
        }}
      >
        Reject
      </button>
      <button className="btn btn-primary" type="submit" disabled={disabled}>
        Approve plan
      </button>
      {(missing || error) && (
        <p className="err" id="cmt-err" role="alert">
          {missing ? "Write a comment to reject, so the reason is on record." : error}
        </p>
      )}
    </form>
  );
}
