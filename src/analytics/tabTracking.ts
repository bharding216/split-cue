/**
 * Consistent tab and view tracking.
 *
 * Fires `tab_viewed` when a bottom tab is focused and `view_changed` when
 * an in-tab view toggle switches (e.g. History ↔ My workouts ↔ Calendar
 * inside Activity).
 *
 * Each event includes:
 *   - tab: the bottom-level tab name (run, activity) or settings
 *   - view: the sub-view if applicable (library, calendar, etc.)
 *   - previous_tab / previous_view: what the user came from
 *   - duration_ms: time spent on the previous tab/view
 */

import { track } from './track';

let currentTab: string | null = null;
let currentView: string | null = null;
let tabEnteredAt = 0;
let viewEnteredAt = 0;

/** Canonical tab name from the route segment. */
function normalizeTab(routeSegment: string): string {
  switch (routeSegment) {
    case 'index':
    case 'run':
    case '(run)':
      return 'run';
    case 'training':
      return 'activity';
    case 'activity':
    case '(activity)':
      return 'activity';
    case 'settings':
      return 'settings';
    default:
      return routeSegment;
  }
}

/**
 * Call when a bottom tab gains focus.
 * The tab name should be the route segment (e.g. 'index', 'training').
 */
export function trackTabFocused(routeSegment: string, defaultView?: string): void {
  const tab = normalizeTab(routeSegment);
  const now = Date.now();

  const previousTab = currentTab;
  const durationMs = currentTab && tabEnteredAt ? now - tabEnteredAt : null;

  currentTab = tab;
  currentView = defaultView ?? null;
  tabEnteredAt = now;
  viewEnteredAt = now;

  track('tab_viewed', {
    tab,
    view: currentView,
    previous_tab: previousTab,
    duration_ms: durationMs,
  });
}

/**
 * Call when an in-tab view changes (e.g. My workouts → Calendar).
 * Does not fire when the view is the same as current.
 */
export function trackViewChanged(view: string): void {
  if (view === currentView) return;

  const now = Date.now();
  const previousView = currentView;
  const durationMs = currentView && viewEnteredAt ? now - viewEnteredAt : null;

  currentView = view;
  viewEnteredAt = now;

  track('view_changed', {
    tab: currentTab,
    view,
    previous_view: previousView,
    duration_ms: durationMs,
  });
}

/** Current tab name, for attaching to other events as context. */
export function getCurrentTab(): string | null {
  return currentTab;
}

/** Current sub-view, for attaching to other events as context. */
export function getCurrentView(): string | null {
  return currentView;
}
