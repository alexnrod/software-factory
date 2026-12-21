# Task ID: 40

**Title:** Build Epics view with list and detail

**Status:** done

**Dependencies:** 30 ✓, 36 ✓

**Priority:** medium

**Description:** Implement the Epics view: list showing epic cards with progress bars and task counts, epic detail showing tasks (grouped by state), description, cost/tokens aggregates, and Add task button.

**Details:**

1. Create `packages/web/src/components/EpicsView.tsx`:

```typescript
export function EpicsView() {
  const { epics } = useData();
  const selectedId = useSelectedEpicId();
  const selectedEpic = useMemo(() => 
    epics.find(e => e.id === selectedId), [epics, selectedId]);
  
  return (
    <>
      <section className="pane list">
        <TaskGroup title="Epics">
          {epics.map(e => <EpicCard key={e.id} epic={e} />)}
        </TaskGroup>
      </section>
      <article className="pane detail">
        {selectedEpic ? <EpicDetail epic={selectedEpic} /> : <EmptyState />}
      </article>
    </>
  );
}
```

2. EpicCard shows:
- E-id prefix, title
- Progress bar (colored segments per task state)
- "X of Y done, Z need you, W running"

3. EpicDetail shows:
- Header with E-id, title, Add task button
- Progress bar large
- Tasks section with clickable task cards
- Description (rendered Markdown)
- Cost/tokens/runs/tasks aggregates

4. Add task button opens Create dialog with epic pre-selected.

5. Routes: `#/epics` shows list, `#/epics/:id` shows detail.

**Test Strategy:**

Component tests: epic list shows all epics, progress bar segments colored correctly, task counts accurate, clicking epic navigates to detail, Add task opens dialog with epic selected, aggregates sum correctly from tasks.
