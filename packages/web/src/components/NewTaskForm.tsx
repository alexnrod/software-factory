import { useState, type SyntheticEvent } from "react";
import { postJson } from "./Board";
import "./forms.css";

/** Creates a backlog task; the board picks it up through its task change event. */
export function NewTaskForm({ projects, epicId }: { projects: Map<number, string>; epicId?: number }) {
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("medium");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    postJson("/api/tasks", { projectId: Number(projectId), epicId, title, description, priority })
      .then(() => {
        setTitle("");
        setDescription("");
        setError(null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <details className="new-task">
      <summary>New task</summary>
      <form className="form" onSubmit={submit} aria-label="New task">
        <select aria-label="Project" required value={projectId} onChange={(e) => { setProjectId(e.target.value); }}>
          <option value="">Project…</option>
          {[...projects].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <input aria-label="Title" placeholder="Title" required value={title} onChange={(e) => { setTitle(e.target.value); }} />
        <textarea aria-label="Description" placeholder="Description" value={description} onChange={(e) => { setDescription(e.target.value); }} />
        <select aria-label="Priority" value={priority} onChange={(e) => { setPriority(e.target.value); }}>
          <option value="high">high</option>
          <option value="medium">medium</option>
          <option value="low">low</option>
        </select>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Creating…" : "Create task"}
        </button>
      </form>
    </details>
  );
}
