import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { getJson, postJson } from "./Board";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The design's Create form for a task or an epic. On success it opens the new task or epic and closes. */
export function CreateDialog({ onClose, epicId }: { onClose: () => void; epicId?: number }) {
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [epics, setEpics] = useState<{ id: number; title: string }[]>([]);
  const [type, setType] = useState<"task" | "epic">("task");
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [epic, setEpic] = useState(epicId === undefined ? "" : String(epicId));
  const [description, setDescription] = useState("");
  const [preview, setPreview] = useState(false);
  const [tasks, setTasks] = useState("");
  const [priority, setPriority] = useState("medium");
  const [start, setStart] = useState(false);
  const [titleErr, setTitleErr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
    getJson<{ id: number; name: string }[]>("/api/projects").then(
      (p) => {
        setProjects(p);
        setProjectId((cur) => cur || String(p[0]?.id ?? ""));
      },
      () => undefined, // submit shows the API error
    );
    getJson<{ id: number; title: string }[]>("/api/epics").then(setEpics, () => undefined);
  }, []);

  const create = async (name: string) => {
    if (type === "epic") {
      const e = await postJson<{ id: number }>("/api/epics", { title: name, description });
      try {
        // One by one, so the tasks keep the order they were typed in.
        for (const line of tasks.split("\n").map((s) => s.trim()).filter(Boolean)) {
          await postJson("/api/tasks", { projectId: Number(projectId), epicId: e.id, title: line });
        }
      } catch (err) {
        throw new Error(`Epic E-${String(e.id)} was created, but adding its tasks failed: ${message(err)}`, { cause: err });
      }
      return `#/epics/${String(e.id)}`;
    }
    const t = await postJson<{ id: number }>("/api/tasks", {
      projectId: Number(projectId),
      epicId: epic ? Number(epic) : undefined,
      title: name,
      description,
      priority,
    });
    if (start) {
      await postJson(`/api/tasks/${String(t.id)}/start`).catch((err: unknown) => {
        throw new Error(`Task T-${String(t.id)} was created, but starting planning failed: ${message(err)}`, { cause: err });
      });
    }
    return `#/task/${String(t.id)}`;
  };

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    if (busy) return; // Ctrl+Enter submits even while the button is disabled
    const name = title.trim();
    if (!name) {
      setTitleErr(true);
      titleRef.current?.focus();
      return;
    }
    setBusy(true);
    create(name).then(
      (hash) => {
        location.hash = hash;
        onClose();
      },
      (err: unknown) => {
        setError(message(err));
        setBusy(false);
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
    }
  };

  const isTask = type === "task";
  return (
    // shortcut: non-modal <dialog open> (jsdom has no showModal), Shell closes it on Escape; upgrade with focus trapping if it matters.
    <dialog open className="dlg" aria-labelledby="newH">
      <form className="form" data-type={type} noValidate onSubmit={submit} onKeyDown={onKeyDown}>
        <h2 id="newH">Create</h2>
        <fieldset>
          <legend className="sr-only">Type</legend>
          <div className="types">
            {(
              [
                ["task", "Task", "One change. An agent plans it, builds it and opens a pull request."],
                ["epic", "Epic", "A goal that groups several tasks. Agents work on its tasks."],
              ] as const
            ).map(([value, name, text]) => (
              <Fragment key={value}>
                <input type="radio" name="type" id={`ty-${value}`} checked={type === value} onChange={() => { setType(value); }} />
                <label htmlFor={`ty-${value}`}>
                  <b>{name}</b>
                  <span>{text}</span>
                </label>
              </Fragment>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="nTitle">Title</label>
          <input
            ref={titleRef}
            className="field"
            id="nTitle"
            autoComplete="off"
            required
            aria-invalid={titleErr || undefined}
            aria-describedby="nTitleErr"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleErr(false);
            }}
          />
          <p className="err" id="nTitleErr" role="alert" hidden={!titleErr}>
            Add a title.
          </p>
        </div>
        <div className="two">
          <div>
            <label htmlFor="nProject">{isTask ? "Project" : "Project for the first tasks"}</label>
            <select className="field" id="nProject" value={projectId} onChange={(e) => { setProjectId(e.target.value); }}>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {isTask && (
            <div>
              <label htmlFor="nEpic">Epic</label>
              <select className="field" id="nEpic" value={epic} onChange={(e) => { setEpic(e.target.value); }}>
                <option value="">No epic</option>
                {epics.map((x) => (
                  <option key={x.id} value={x.id}>
                    E-{x.id} {x.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div>
          <div className="tabs">
            <button type="button" aria-pressed={!preview} onClick={() => { setPreview(false); }}>
              Write
            </button>
            <button type="button" aria-pressed={preview} onClick={() => { setPreview(true); }}>
              Preview
            </button>
          </div>
          <label htmlFor="nDesc">Description</label>
          <textarea className="field" id="nDesc" rows={6} hidden={preview} value={description} onChange={(e) => { setDescription(e.target.value); }} />
          {/* shortcut: plain text preview like the task detail, no Markdown renderer; add one when the detail renders Markdown. */}
          {preview && <div className="preview md text">{description || <span className="muted">Nothing to preview yet.</span>}</div>}
          <p className="hint">
            {isTask
              ? "Markdown works. The planning agent reads this first; a list of acceptance criteria helps it most."
              : "Markdown works. Describe the outcome you want. Every task in the epic links back to this."}
          </p>
        </div>
        {isTask ? (
          <>
            <fieldset>
              <legend>Priority</legend>
              <div className="seg">
                {["high", "medium", "low"].map((p) => (
                  <Fragment key={p}>
                    <input type="radio" name="priority" id={`p-${p}`} checked={priority === p} onChange={() => { setPriority(p); }} />
                    <label htmlFor={`p-${p}`}>{p.charAt(0).toUpperCase() + p.slice(1)}</label>
                  </Fragment>
                ))}
              </div>
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={start} onChange={(e) => { setStart(e.target.checked); }} /> Start planning right away
            </label>
          </>
        ) : (
          <div>
            <label htmlFor="nTasks">First tasks</label>
            <textarea
              className="field"
              id="nTasks"
              rows={4}
              placeholder="One task title per line. Leave empty to add tasks later."
              value={tasks}
              onChange={(e) => { setTasks(e.target.value); }}
            />
          </div>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="form-acts">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {isTask ? "Create task" : "Create epic"} <kbd>Ctrl</kbd>
            <kbd>Enter</kbd>
          </button>
          <button className="btn btn-quiet" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
