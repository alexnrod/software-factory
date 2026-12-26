import { useCallback, useEffect, useRef, useState } from "react";
import { getJson } from "./Board";

export interface Attachment {
  name: string;
  size: number;
  addedAt: string;
}

const kb = (bytes: number) => `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;

/** HTML files attached to a task or epic. The agent reads them; here they open in a new tab. */
export function Attachments({ owner, id }: { owner: "task" | "epic"; id: number }) {
  const base = `/api/${owner}s/${String(id)}/attachments`;
  const [files, setFiles] = useState<Attachment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    getJson<Attachment[]>(base)
      .then((list) => {
        setFiles(list);
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
      });
  }, [base]);
  useEffect(load, [load]);

  const send = async (url: string, init: RequestInit) => {
    const res = await fetch(url, init);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error ?? `HTTP ${String(res.status)}`);
    }
  };

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(list)) {
        await send(`${base}/${encodeURIComponent(file.name)}`, { method: "PUT", headers: { "Content-Type": "text/html" }, body: file });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
      load();
    }
  };

  const remove = async (name: string) => {
    setError(null);
    try {
      await send(`${base}/${encodeURIComponent(name)}`, { method: "DELETE" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    load();
  };

  return (
    <>
      <div className="sec-head">
        <h2>Attachments</h2>
        <label className="btn btn-quiet" aria-disabled={busy}>
          {busy ? "Uploading…" : "Attach HTML"}
          <input
            ref={input}
            type="file"
            accept=".html,.htm,text/html"
            multiple
            hidden
            disabled={busy}
            onChange={(e) => void upload(e.target.files)}
          />
        </label>
      </div>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {files === null ? null : files.length === 0 ? (
        <p className="muted">No attachments. The agent reads attached HTML files when it plans and builds{owner === "epic" ? " every task in this epic" : ""}.</p>
      ) : (
        <ul className="attachments">
          {files.map((f) => (
            <li key={f.name}>
              <a href={`${base}/${encodeURIComponent(f.name)}`} target="_blank" rel="noreferrer">
                {f.name}
              </a>
              <span className="muted">{kb(f.size)}</span>
              <button type="button" className="btn btn-quiet" aria-label={`Remove ${f.name}`} onClick={() => void remove(f.name)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
