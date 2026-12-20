import { useEffect, useState, type ReactNode } from "react";
import { getJson } from "./Board";
import { NewTaskForm } from "./NewTaskForm";
import { PushButton } from "./PushButton";

export interface Route {
  view: "overview" | "board" | "epics";
  id: number | null;
}

const VIEWS = { overview: "Overview", board: "Board", epics: "Epics" } as const;
const CONN = { loading: ["idle", "Connecting"], live: ["run", "Live"], reconnecting: ["you", "Reconnecting"], offline: ["bad", "Offline"] } as const;
type Conn = keyof typeof CONN;

/** `#/`, `#/board[/<id>]`, `#/epics[/<id>]`, `#/task/<id>` (a task in the overview). */
export function parseRoute(hash: string): Route {
  const [view, raw] = hash.replace(/^#\/?/, "").split("/");
  const id = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  if (view === "board" || view === "epics") return { view, id };
  if (view === "task") return { view: "overview", id };
  return { view: "overview", id: null };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(location.hash));
    };
    addEventListener("hashchange", onChange);
    return () => {
      removeEventListener("hashchange", onChange);
    };
  }, []);
  return route;
}

function initialTheme(): string {
  return localStorage.getItem("millrace-theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function CreateDialog({ onClose }: { onClose: () => void }) {
  const [projects, setProjects] = useState(new Map<number, string>());
  useEffect(() => {
    getJson<{ id: number; name: string }[]>("/api/projects").then(
      (p) => {
        setProjects(new Map(p.map((x) => [x.id, x.name])));
      },
      () => undefined, // the form's submit shows the API error
    );
  }, []);
  // shortcut: non-modal <dialog open> around the old task form, task 41 builds the design's Create form.
  return (
    <dialog open className="dlg" aria-labelledby="newH">
      <div className="form">
        <h2 id="newH">Create</h2>
        <NewTaskForm projects={projects} />
        <button className="btn btn-quiet" type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const [theme, setTheme] = useState(initialTheme);
  const [conn, setConn] = useState<Conn>("loading");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("millrace-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.title = `${VIEWS[route.view]} · Millrace`;
  }, [route.view]);

  // shortcut: the indicator holds its own stream next to the views' streams, task 43 shares one connection.
  useEffect(() => {
    const events = new EventSource("/api/events");
    events.onopen = () => {
      setConn("live");
    };
    events.onerror = () => {
      setConn(events.readyState === EventSource.CLOSED ? "offline" : "reconnecting");
    };
    return () => {
      events.close();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (creating) setCreating(false);
        else if (route.view === "board" && route.id !== null) location.hash = "#/board";
        return;
      }
      const target = e.target as HTMLElement | null;
      if (creating || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? "")) return;
      const k = e.key.toLowerCase();
      if (k === "n") {
        e.preventDefault();
        setCreating(true);
      } else if (k === "b") location.hash = route.view === "board" ? "#/" : "#/board";
    };
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
    };
  }, [creating, route]);

  const [tone, label] = CONN[conn];
  const nav = (view: Route["view"], href: string, icon: ReactNode) => (
    <a href={href} aria-current={route.view === view ? "page" : undefined}>
      <svg className="i" viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {icon}
      </svg>
      {VIEWS[view]}
    </a>
  );

  return (
    <div className="app" data-view={route.view} data-has-task={String(route.id !== null)} data-conn={conn}>
      <header className="top">
        <a className="brand" href="#/" aria-label="Millrace, overview">
          <span className="rail" aria-hidden="true">
            <i data-s="done" data-st="plan"></i>
            <i data-s="done" data-st="build"></i>
            <i data-s="done" data-st="verify"></i>
            <i data-s="done" data-st="review"></i>
          </span>
          Millrace
        </a>
        <span className="crumb" aria-hidden="true">
          <span>/</span>
          <span>{VIEWS[route.view]}</span>
        </span>
        <span className="spacer"></span>
        <span className="conn" role="status" data-tone={tone}>
          <span className="glyph"></span>
          <span className="conn-label">{label}</span>
          <span className="sr-only">Live connection: {label}</span>
        </span>
        <PushButton />
        <button
          className="btn btn-quiet"
          type="button"
          aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          onClick={() => {
            setTheme(theme === "dark" ? "light" : "dark");
          }}
        >
          {theme === "dark" ? "Light" : "Dark"}
        </button>
        <button
          className="btn btn-primary"
          type="button"
          onClick={() => {
            setCreating(true);
          }}
        >
          <svg className="i" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
          <span className="new-label">Create</span> <kbd>N</kbd>
        </button>
      </header>
      <nav className="views" aria-label="Views">
        {nav("overview", "#/", <path d="M2.5 4h1M6 4h7.5M2.5 8h1M6 8h7.5M2.5 12h1M6 12h7.5" />)}
        {nav(
          "board",
          "#/board",
          <>
            <rect x="2.5" y="2.5" width="3" height="11" />
            <rect x="6.5" y="2.5" width="3" height="7" />
            <rect x="10.5" y="2.5" width="3" height="9" />
          </>,
        )}
        {nav("epics", "#/epics", <path d="M8 2.5l5.5 3L8 8.5 2.5 5.5zM2.5 8.5L8 11.5l5.5-3M2.5 11.3L8 14.3l5.5-3" />)}
      </nav>
      {children}
      {creating && (
        <CreateDialog
          onClose={() => {
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}
