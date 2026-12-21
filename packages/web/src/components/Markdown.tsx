import { useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Renders agent and user Markdown. Raw HTML in the source is shown as text, never rendered. */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}>
        {source}
      </ReactMarkdown>
    </div>
  );
}

/** A section heading with an Expand button that opens `children` in a wide reading dialog. */
export function Expandable({ title, children, canExpand = true }: { title: string; children: ReactNode; canExpand?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="sec-head">
        <h2>{title}</h2>
        {canExpand && (
          <button type="button" className="btn btn-quiet" onClick={() => { setOpen(true); }}>
            Expand
          </button>
        )}
      </div>
      {children}
      {open && (
        <Reader title={title} onClose={() => { setOpen(false); }}>
          {children}
        </Reader>
      )}
    </>
  );
}

function Reader({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    // jsdom has no showModal; the dialog then renders open without a backdrop.
    if (dialog && typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      open={typeof HTMLDialogElement.prototype.showModal !== "function" || undefined}
      className="dlg reader"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      // Escape closes the reader only; the Shell's Escape handler would also close the task.
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); onClose(); } }}
    >
      <div className="reader-head">
        <h2>{title}</h2>
        <button type="button" className="btn" onClick={onClose} autoFocus>
          Close <kbd>Esc</kbd>
        </button>
      </div>
      <div className="reader-body">{children}</div>
    </dialog>
  );
}
