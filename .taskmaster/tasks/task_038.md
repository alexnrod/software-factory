# Task ID: 38

**Title:** Build Board view with column layout

**Status:** done

**Dependencies:** 36 ✓

**Priority:** high

**Description:** Implement the Board view with columns: Backlog, Plan and approval (planning, awaiting_approval), In progress (implementing, verifying, reviewing), Ready to merge (review), Done (done), Stopped (failed, rejected). Selecting a card opens task detail in a drawer overlay.

**Details:**

1. Create `packages/web/src/components/BoardView.tsx`:
```typescript
const COLUMNS = [
  { title: 'Backlog', states: ['backlog'], tone: 'idle' },
  { title: 'Plan and approval', states: ['planning', 'awaiting_approval'], tone: 'plan' },
  { title: 'In progress', states: ['implementing', 'verifying', 'reviewing'], tone: 'build' },
  { title: 'Ready to merge', states: ['review'], tone: 'you' },
  { title: 'Done', states: ['done'], tone: 'done' },
  { title: 'Stopped', states: ['failed', 'rejected'], tone: 'bad' }
];

export function BoardView() {
  const { tasks } = useData();
  const selectedId = useSelectedTaskId();
  
  return (
    <>
      <section className="pane board">
        {COLUMNS.map(col => (
          <BoardColumn key={col.title} {...col} tasks={tasks.filter(t => col.states.includes(t.status))} />
        ))}
      </section>
      {selectedId && (
        <>
          <div className="scrim" onClick={() => navigate('#/board')} />
          <article className="pane detail">
            <TaskDetail taskId={selectedId} />
          </article>
        </>
      )}
    </>
  );
}
```

2. Board uses CSS grid with auto-flow columns.

3. Cards in board have simpler layout (no epic tag, compact).

4. Drawer slides in from right with scrim backdrop.

5. Mobile: columns scroll horizontally with snap points.

**Test Strategy:**

Component tests: tasks grouped into correct columns, column headers show counts, selecting card shows drawer, clicking scrim closes drawer, mobile layout scrolls horizontally.
