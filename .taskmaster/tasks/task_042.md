# Task ID: 42

**Title:** Implement filter bar and search

**Status:** done

**Dependencies:** 36 ✓, 37 ✓, 38 ✓

**Priority:** medium

**Description:** Build the filter bar with search input, project dropdown, epic dropdown, state dropdown (with 'Needs you' and 'Running now' meta-options), priority dropdown, and task count. Clear button appears when filters active. Filters apply across Overview and Board views.

**Details:**

1. Create `packages/web/src/components/FilterBar.tsx`:

```typescript
interface Filters {
  q: string;
  project: string;
  epic: string;
  state: string;
  priority: string;
}

export function FilterBar() {
  const [filters, setFilters] = useFilters();
  const { tasks, projects, epics } = useData();
  const filteredCount = useFilteredTasks(tasks, filters).length;
  
  return (
    <form className="filters">
      <SearchInput value={filters.q} onChange={q => setFilters({...filters, q})} />
      <ProjectSelect value={filters.project} options={projects} />
      <EpicSelect value={filters.epic} options={epics} />
      <StateSelect value={filters.state} />
      <PrioritySelect value={filters.priority} />
      {filtersActive(filters) && <ClearButton onClick={clearFilters} />}
      <span className="count">{filteredCount} of {tasks.length} tasks</span>
    </form>
  );
}
```

2. State dropdown options:
- Any state
- Needs you (awaiting_approval, review, failed)
- Running now (planning, implementing, verifying, reviewing)
- Individual states (Backlog, Planning, etc.)

3. Search matches title, description, or T-id.

4. Keyboard: / focuses search input.

5. Create `useFilteredTasks` hook that filters and is used by Overview and Board.

6. Filter state stored in URL search params or React context.

**Test Strategy:**

Component tests: search filters by title/description/id, project filter works, state filter includes meta-options, filters combine correctly, count updates, clear button resets all filters, keyboard / focuses search.
