/**
 * Activity is the home for saved workouts, the training calendar,
 * and plan screens that used to live under the Workouts tab.
 */

const ACTIVITY_STACK_SCREENS: Record<string, string> = {
  overview: '/overview',
  setup: '/setup',
  chat: '/chat',
  'workout-detail': '/workout-detail',
  profile: '/settings/profile',
  history: '/history',
  stats: '/stats',
};

function splitPath(path: string): { pathname: string; query: string } {
  const qIndex = path.search(/[?#]/);
  if (qIndex === -1) return { pathname: path, query: '' };
  return { pathname: path.slice(0, qIndex), query: path.slice(qIndex) };
}

function withQuery(pathname: string, query: string, extra?: Record<string, string>): string {
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query.replace(/^[?#]/, ''));
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (!params.has(key)) params.set(key, value);
    }
  }
  const encoded = params.toString();
  return encoded ? `${pathname}?${encoded}` : pathname;
}

/** Build an Activity URL, optionally opening Calendar, My workouts, History, or a library filter. */
export function activityHref(params?: {
  view?: 'calendar' | 'workouts' | 'history' | 'stats';
  filter?: 'pinned' | 'all';
  date?: string;
  highlight?: string;
  from?: string;
  kind?: string;
}): string {
  if (!params) return '/activity';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const encoded = search.toString();
  return encoded ? `/activity?${encoded}` : '/activity';
}

export function activityCalendarHref(params?: {
  date?: string;
  highlight?: string;
  from?: string;
  kind?: string;
}): string {
  return activityHref({ view: 'calendar', ...params });
}

/** Open Activity on the full My workouts list. */
export function activityMyWorkoutsHref(): string {
  return activityHref({ view: 'workouts', filter: 'all' });
}

/** Open the dedicated Stats screen, optionally seeded from a History period. */
export function activityStatsHref(params?: { period?: string }): string {
  if (!params?.period) return '/stats';
  return `/stats?period=${encodeURIComponent(params.period)}`;
}

/**
 * Old Workouts-tab URLs such as /training?view=calendar still open the
 * matching Activity screen.
 */
export function rewriteLegacyTrainingPath(path: string): string {
  const { pathname, query } = splitPath(path);
  const withoutScheme = pathname.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const stripped = withoutScheme
    .replace(/^\/*/, '/')
    .replace(/^\/\(tabs\)/, '')
    .replace(/\/+$/, '') || '/';

  if (stripped === '/training' || stripped === '/training/index') {
    const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : '');
    const wantsCalendar =
      params.get('view') === 'calendar' || !!params.get('date') || !!params.get('highlight');
    return withQuery('/activity', query, wantsCalendar ? { view: 'calendar' } : undefined);
  }

  if (stripped === '/training/calendar') {
    return withQuery('/activity', query, { view: 'calendar' });
  }

  const nested = stripped.match(/^\/training\/([^/]+)$/);
  if (nested) {
    const dest = ACTIVITY_STACK_SCREENS[nested[1]];
    if (dest) return `${dest}${query.startsWith('?') || query.startsWith('#') ? query : query ? `?${query}` : ''}`;
  }

  return path;
}
