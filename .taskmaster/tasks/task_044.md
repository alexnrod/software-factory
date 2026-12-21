# Task ID: 44

**Title:** Add responsive layout for mobile

**Status:** done

**Dependencies:** 36 ✓, 37 ✓, 38 ✓, 39 ✓, 40 ✓

**Priority:** medium

**Description:** Implement responsive breakpoint at 900px where layout collapses to single column. Navigation becomes horizontal tabs at top. Task detail takes full screen when selected. Board columns scroll horizontally with snap. Hide keyboard shortcut hints on mobile.

**Details:**

1. Add media queries in styles.css matching design lines 383-414:

```css
@media (max-width: 899px) {
  .app { grid-template-columns: minmax(0, 1fr); }
  .views { flex-direction: row; border-bottom: 1px solid var(--c-border); }
  .views a { flex: 1; flex-direction: row; justify-content: center; }
  .body { grid-template-columns: minmax(0, 1fr); }
  
  /* Show one pane at a time */
  .app[data-view="overview"][data-has-task="true"] .list,
  .app[data-view="overview"][data-has-task="true"] .filters { display: none; }
  
  /* Board horizontal scroll */
  .app[data-view="board"] .board { 
    grid-auto-columns: 82vw; 
    scroll-snap-type: x mandatory; 
  }
  .col { scroll-snap-align: center; }
  
  /* Hide desktop-only elements */
  .conn-label, .btn kbd, .keys { display: none; }
}
```

2. Add back button to task detail header on mobile.

3. Update Shell to set `data-has-task` attribute based on route.

4. Test touch interactions work correctly.

5. Ensure Create dialog is full-width on mobile.

**Test Strategy:**

Visual/manual tests at 899px and below: navigation is horizontal, task detail is full screen, back button navigates to list, board scrolls horizontally with snap, keyboard hints hidden.
