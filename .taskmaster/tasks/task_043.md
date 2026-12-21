# Task ID: 43

**Title:** Implement SSE connection with reconnection and live updates

**Status:** done

**Dependencies:** 36 ✓

**Priority:** high

**Description:** Build SSE connection handling with live/loading/reconnecting/offline states. Update connection indicator in header. Live updates refresh task list, update running task elapsed times, and stream run events to open log panels.

**Details:**

1. Create `packages/web/src/hooks/useSSE.ts`:

```typescript
type ConnState = 'live' | 'loading' | 'reconnecting' | 'offline';

export function useSSE() {
  const [state, setState] = useState<ConnState>('loading');
  const [attempt, setAttempt] = useState(1);
  
  useEffect(() => {
    const events = new EventSource('/api/events');
    
    events.onopen = () => {
      setState('live');
      setAttempt(1);
      refetch(); // reload data after reconnect
    };
    
    events.onerror = () => {
      if (attempt >= 5) setState('offline');
      else {
        setState('reconnecting');
        setAttempt(a => a + 1);
      }
    };
    
    events.onmessage = (e) => {
      const { table, id, payload } = JSON.parse(e.data);
      if (table === 'tasks') refetchTask(id);
      if (table === 'run_events') appendEvent(payload);
    };
    
    return () => events.close();
  }, []);
  
  return { state, attempt, reconnect };
}
```

2. Create `packages/web/src/components/ConnectionIndicator.tsx`:
- Live: green pulsing dot, "Live"
- Reconnecting: yellow, "Reconnecting" with attempt count
- Offline: red, "Offline"

3. Banner appears when reconnecting/offline with reconnect button.

4. Running task clocks update every second via useInterval.

5. Run event logs auto-scroll when following (unless user scrolled up).

**Test Strategy:**

Hook tests: state transitions correctly, reconnect resets attempt, refetch called on open. Component tests: indicator shows correct state/color, banner appears/hides, reconnect button triggers reconnection.
