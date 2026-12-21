# Task ID: 37

**Title:** Build Overview view with grouped task list

**Status:** done

**Dependencies:** 36 ✓

**Priority:** high

**Description:** Implement the Overview view with the left list showing groups: 'Needs you' (awaiting_approval, review, failed), 'Running now' (planning, implementing, verifying, reviewing with elapsed time and latest tool event), Backlog by priority, Recently done. Selected task detail shown on the right.

**Details:**

1. Create `packages/web/src/components/Overview.tsx`:
```typescript
export function Overview() {
  const { tasks, epics, projects } = useData();
  const selectedId = useSelectedTaskId();
  
  const groups = useMemo(() => ({
    needs: tasks.filter(t => ['awaiting_approval', 'review', 'failed'].includes(t.status)),
    running: tasks.filter(t => ['planning', 'implementing', 'verifying', 'reviewing'].includes(t.status)),
    backlog: tasks.filter(t => t.status === 'backlog').sort(byPriority),
    done: tasks.filter(t => ['done', 'rejected'].includes(t.status)).sort(byUpdated)
  }), [tasks]);
  
  return (
    <>
      <section className="pane list">
        <TaskGroup title="Needs you" tasks={groups.needs} />
        <TaskGroup title="Running now" tasks={groups.running} showElapsed />
        <TaskGroup title="Backlog" tasks={groups.backlog} />
        <TaskGroup title="Recently done" tasks={groups.done} />
      </section>
      <article className="pane detail">
        {selectedId ? <TaskDetail taskId={selectedId} /> : <EmptyState />}
      </article>
    </>
  );
}
```

2. Create `TaskCard` component matching design: title with T-id prefix, state chip, rail, priority bars, project name, epic tag, context line.

3. For running tasks, show elapsed time clock with live updates and latest tool event from SSE.

4. Cards are clickable links to `#/task/:id`.

5. On wide screens (>899px), auto-select first task from needs/running/all if none selected.

**Test Strategy:**

Component tests: tasks grouped correctly by status, running tasks show elapsed time, backlog sorted by priority, cards show T-id format, clicking card navigates to task route, empty groups show appropriate message.
