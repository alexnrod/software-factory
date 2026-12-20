import { useState, type SyntheticEvent } from "react";
import { useConn } from "../live";
import { postJson } from "./Board";
import "./forms.css";

/** Approve or reject a plan, or retry a failed task. The detail view reloads on the task's change event. */
export function TaskActions({ taskId, status }: { taskId: number; status: string }) {
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offline = useConn().conn === "offline";

  if (status !== "awaiting_approval" && status !== "failed") return null;

  const act = (action: string, body?: object) => {
    setBusy(true);
    postJson(`/api/tasks/${String(taskId)}/${action}`, body)
      .then(() => {
        setRejecting(false);
        setComment("");
        setError(null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const reject = (e: SyntheticEvent) => {
    e.preventDefault();
    act("reject", { comment });
  };

  return (
    <section className="form" aria-label="Actions">
      {error && <p role="alert">{error}</p>}
      {status === "failed" ? (
        <button disabled={busy || offline} onClick={() => { act("retry"); }}>
          Retry
        </button>
      ) : rejecting ? (
        <form className="form" onSubmit={reject}>
          <textarea aria-label="Reject comment" placeholder="Why?" required value={comment} onChange={(e) => { setComment(e.target.value); }} />
          <div className="row">
            <button type="button" className="secondary" onClick={() => { setRejecting(false); }}>
              Cancel
            </button>
            <button type="submit" disabled={busy || offline}>
              Submit rejection
            </button>
          </div>
        </form>
      ) : (
        <div className="row">
          <button disabled={busy || offline} onClick={() => { act("approve"); }}>
            Approve
          </button>
          <button className="secondary" disabled={busy || offline} onClick={() => { setRejecting(true); }}>
            Reject
          </button>
        </div>
      )}
    </section>
  );
}
