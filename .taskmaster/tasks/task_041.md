# Task ID: 41

**Title:** Build Create form for tasks and epics

**Status:** done

**Dependencies:** 30 ✓, 36 ✓

**Priority:** medium

**Description:** Implement the Create dialog/form that handles both task and epic creation. Task form: title, project, epic (optional), description with preview, priority selector, 'Start planning right away' checkbox. Epic form: title, project, description, first tasks (one per line). Keyboard: Ctrl+Enter submits.

**Details:**

1. Create `packages/web/src/components/CreateDialog.tsx`:

```typescript
export function CreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [type, setType] = useState<'task' | 'epic'>('task');
  const [form, setForm] = useState({ title: '', projectId: '', epicId: '', description: '', priority: 'medium', start: false, tasks: '' });
  const [preview, setPreview] = useState(false);
  
  return (
    <dialog className="dlg" open={open}>
      <form className="form" data-type={type}>
        <h2>Create</h2>
        <TypeSelector value={type} onChange={setType} />
        <TitleField value={form.title} error={...} />
        <div className="two">
          <ProjectSelect />
          {type === 'task' && <EpicSelect />}
        </div>
        <DescriptionField preview={preview} onTogglePreview={...} />
        {type === 'epic' && <FirstTasksField />}
        {type === 'task' && <PrioritySelector />}
        {type === 'task' && <StartCheckbox />}
        <FormActions onSubmit={handleSubmit} onCancel={onClose} />
      </form>
    </dialog>
  );
}
```

2. Task creation:
- POST /api/tasks with { projectId, title, description, priority, epicId }
- If start checked, also POST /api/tasks/:id/start

3. Epic creation:
- POST /api/epics with { title, description }
- For each line in tasks field, POST /api/tasks with epicId

4. Keyboard: Ctrl+Enter submits, Escape closes.

5. Write/Preview tabs for description with Markdown rendering.

**Test Strategy:**

Component tests: type toggle switches form fields, validation shows error for empty title, task submission calls correct endpoints, epic submission creates epic then tasks, start checkbox triggers start endpoint, Ctrl+Enter submits form.
