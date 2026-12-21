# Task ID: 23

**Title:** Implement task actions in web client

**Status:** done

**Dependencies:** 22 ✓

**Priority:** medium

**Description:** Add UI actions: create new task, approve task, reject with comment, retry failed task. All optimized for mobile interaction.

**Details:**

1. Create packages/web/src/components/NewTaskForm.tsx
2. Create packages/web/src/components/ApprovalActions.tsx
3. Create packages/web/src/components/RetryButton.tsx
4. Forms use controlled inputs, submit to API
5. Reject requires comment input
6. Show loading states and error handling
7. Mobile-friendly touch targets (min 44px)

```typescript
// packages/web/src/components/ApprovalActions.tsx
export function ApprovalActions({ task }: { task: Task }) {
  const [comment, setComment] = useState('');
  const [showReject, setShowReject] = useState(false);
  
  if (task.status !== 'awaiting_approval') return null;
  
  const approve = async () => {
    await fetch(`/api/tasks/${task.id}/approve`, { method: 'POST' });
  };
  
  const reject = async () => {
    await fetch(`/api/tasks/${task.id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comment }),
    });
  };
  
  return (
    <div className="approval-actions">
      <button onClick={approve} className="btn-approve">Approve</button>
      <button onClick={() => setShowReject(true)} className="btn-reject">Reject</button>
      {showReject && (
        <div className="reject-form">
          <textarea value={comment} onChange={e => setComment(e.target.value)} required />
          <button onClick={reject}>Submit Rejection</button>
        </div>
      )}
    </div>
  );
}
```

**Test Strategy:**

Component tests: new task form submits correct data, approve button calls API and updates UI, reject requires comment, retry button appears for failed tasks.
