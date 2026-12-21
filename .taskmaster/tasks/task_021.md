# Task ID: 21

**Title:** Build task board component

**Status:** done

**Dependencies:** 20 ✓

**Priority:** medium

**Description:** Create the main board view with columns for each task status: Backlog, Planning, Awaiting approval, Implementing, Review, Done, Failed. Mobile-first layout.

**Details:**

1. Create packages/web/src/components/Board.tsx
2. Fetch tasks from /api/tasks on mount
3. Subscribe to SSE /api/events for real-time updates
4. Group tasks by status into columns
5. Mobile-first CSS: horizontal scroll on small screens, columns visible
6. Each task card shows: title, priority badge, project name
7. Tap card to navigate to detail view

```typescript
// packages/web/src/components/Board.tsx
export function Board() {
  const [tasks, setTasks] = useState<Task[]>([]);
  
  useEffect(() => {
    fetch('/api/tasks').then(r => r.json()).then(setTasks);
    
    const events = new EventSource('/api/events');
    events.onmessage = (e) => {
      const update = JSON.parse(e.data);
      setTasks(prev => prev.map(t => t.id === update.id ? { ...t, ...update } : t));
    };
    return () => events.close();
  }, []);
  
  const columns = ['backlog', 'planning', 'awaiting_approval', 'implementing', 'review', 'done', 'failed'];
  
  return (
    <div className="board">
      {columns.map(status => (
        <Column key={status} status={status} tasks={tasks.filter(t => t.status === status)} />
      ))}
    </div>
  );
}
```

**Test Strategy:**

Component tests with @testing-library/react: renders all columns, displays tasks in correct columns, updates when SSE event received. Mock fetch and EventSource.
