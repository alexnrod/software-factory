import { NEEDS, RUNNING, STATES, type ListTask } from "./TaskCard";

export interface Filters {
  q: string;
  project: string;
  epic: string;
  state: string;
  priority: string;
}

export const NO_FILTERS: Filters = {
  q: "",
  project: "",
  epic: "",
  state: "",
  priority: "",
};

export const filtersActive = (f: Filters) => Object.values(f).some(Boolean);

/** `epic` is an id or "none"; `state` is a status, "needs" or "running". Search matches title, description or T-id. */
export function filterTasks(tasks: ListTask[], f: Filters): ListTask[] {
  const q = f.q.trim().toLowerCase();
  return tasks.filter(
    (t) =>
      (!f.project || t.projectId === Number(f.project)) &&
      (!f.priority || t.priority === f.priority) &&
      (!f.epic || (f.epic === "none" ? t.epicId === null : t.epicId === Number(f.epic))) &&
      (!f.state || (f.state === "needs" ? NEEDS.includes(t.status) : f.state === "running" ? RUNNING.includes(t.status) : t.status === f.state)) &&
      (!q || `${t.title} ${t.description} t-${String(t.id)}`.toLowerCase().includes(q)),
  );
}

export function FilterBar({
  filters,
  onChange,
  shown,
  total,
  projects,
  epics,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  shown: number;
  total: number;
  projects: Map<number, string>;
  epics: Map<number, string>;
}) {
  const active = filtersActive(filters);

  const set = (key: keyof Filters) => (e: { target: { value: string } }) => {
    onChange({ ...filters, [key]: e.target.value });
  };

  return (
    <form
      className="filters"
      role="search"
      aria-label="Filter tasks"
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <div className="search">
        <svg className="i" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="7" cy="7" r="4" />
          <path d="M10 10l3.5 3.5" />
        </svg>
        <label className="sr-only" htmlFor="q">
          Search tasks
        </label>
        <input className="field" id="q" type="search" placeholder="Search title, description or ID" autoComplete="off" value={filters.q} onChange={set("q")} />
      </div>
      <label className="sr-only" htmlFor="fProject">
        Project
      </label>
      <select className="field" id="fProject" value={filters.project} onChange={set("project")}>
        <option value="">All projects</option>
        {[...projects].map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="fEpic">
        Epic
      </label>
      <select className="field" id="fEpic" value={filters.epic} onChange={set("epic")}>
        <option value="">Any epic</option>
        {[...epics].map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
        <option value="none">No epic</option>
      </select>
      <label className="sr-only" htmlFor="fState">
        State
      </label>
      <select className="field" id="fState" value={filters.state} onChange={set("state")}>
        <option value="">Any state</option>
        <option value="needs">Needs you</option>
        <option value="running">Running now</option>
        <optgroup label="Single state">
          {Object.entries(STATES).map(([k, s]) => (
            <option key={k} value={k}>
              {s.label}
            </option>
          ))}
        </optgroup>
      </select>
      <label className="sr-only" htmlFor="fPriority">
        Priority
      </label>
      <select className="field" id="fPriority" value={filters.priority} onChange={set("priority")}>
        <option value="">Any priority</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
      {active && (
        <button
          className="btn btn-quiet"
          type="button"
          onClick={() => {
            onChange(NO_FILTERS);
          }}
        >
          Clear filters
        </button>
      )}
      <span className="count" aria-live="polite">
        {active ? `${String(shown)} of ${String(total)} tasks` : `${String(total)} tasks`}
      </span>
    </form>
  );
}
