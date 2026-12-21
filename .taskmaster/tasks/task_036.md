# Task ID: 36

**Title:** Create new web client shell and routing

**Status:** done

**Dependencies:** None

**Priority:** high

**Description:** Replace the existing web client with the new design's shell: header with logo/breadcrumb/connection indicator/theme toggle/Create button, left navigation rail (Overview/Board/Epics), filter bar. Implement hash-based routing (#/overview, #/board, #/epics/:id, #/task/:id) and theme switching stored in localStorage.

**Details:**

1. Copy CSS custom properties from `docs/design/ui.html` lines 14-77 into a new `packages/web/src/styles.css`. Include all surfaces, text, signals, station hues, interaction, type, spacing, radii, and control sizes.

2. Create `packages/web/src/components/Shell.tsx`:
```typescript
export function Shell({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useLocalStorage('theme', 'system');
  const [conn, setConn] = useState<'live' | 'loading' | 'reconnecting' | 'offline'>('loading');
  const route = useRoute(); // custom hook parsing location.hash
  
  return (
    <div className="app" data-view={route.view} data-conn={conn}>
      <header className="top">...</header>
      <nav className="views">...</nav>
      <div className="banner" hidden={conn === 'live'}></div>
      <form className="filters">...</form>
      <main className="body">{children}</main>
    </div>
  );
}
```

3. Create `packages/web/src/hooks/useRoute.ts`:
```typescript
interface Route {
  view: 'overview' | 'board' | 'epics';
  id: string | null;
}
export function useRoute(): Route { ... }
```

4. Create `packages/web/src/hooks/useLocalStorage.ts` for theme persistence.

5. Update `App.tsx` to use Shell and route-based rendering.

6. Implement keyboard shortcuts: N opens Create, B opens board, Escape closes drawers/forms.

**Test Strategy:**

Component tests: shell renders with correct data attributes based on route, theme toggle updates localStorage and document.documentElement.dataset.theme, navigation links have correct aria-current, keyboard N opens create dialog, keyboard B navigates to board.
