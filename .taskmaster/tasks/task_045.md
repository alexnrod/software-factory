# Task ID: 45

**Title:** Integration tests and build verification

**Status:** done

**Dependencies:** 37 ✓, 38 ✓, 39 ✓, 40 ✓, 41 ✓, 42 ✓, 43 ✓

**Priority:** high

**Description:** Add integration tests covering the full web client: API integration, SSE updates, navigation flows, task actions (create, start, approve, reject, retry). Verify `npm run build` produces the client and the API serves it correctly.

**Details:**

1. Create `packages/web/src/__tests__/integration.test.tsx` using MSW or similar for API mocking:

```typescript
describe('Overview', () => {
  it('groups tasks correctly', async () => { ... });
  it('shows running tasks with elapsed time', async () => { ... });
  it('selects first task on wide screen', async () => { ... });
});

describe('Board', () => {
  it('displays columns with correct tasks', async () => { ... });
  it('opens drawer when card clicked', async () => { ... });
});

describe('Task actions', () => {
  it('creates task via form', async () => { ... });
  it('starts backlog task', async () => { ... });
  it('approves task with comment', async () => { ... });
  it('rejects task requires comment', async () => { ... });
  it('retries failed task', async () => { ... });
});

describe('Keyboard shortcuts', () => {
  it('N opens create dialog', async () => { ... });
  it('B navigates to board', async () => { ... });
  it('Escape closes dialog', async () => { ... });
});
```

2. Test SSE updates refresh data correctly.

3. Test filters work across views.

4. Verify build:
```typescript
describe('Build', () => {
  it('npm run build produces dist/', async () => {
    execSync('npm run build', { cwd: 'packages/web' });
    expect(existsSync('packages/web/dist/index.html')).toBe(true);
  });
});
```

5. Test API serves built client at root path.

**Test Strategy:**

Integration tests use real component tree with mocked API. Test navigation, data flow, user interactions. Build test verifies output files exist. API serving test checks static file middleware.
