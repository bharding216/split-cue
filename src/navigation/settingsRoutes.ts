/**
 * Settings lives in both the Run and Activity stacks so swipe-back
 * returns to the page that opened it.
 */

export const SETTINGS_STACK_SCREENS = [
  { name: 'settings/index', title: 'Settings' },
  { name: 'settings/audio', title: 'Audio Guidance' },
  { name: 'settings/pace', title: 'Pace & Distance' },
  { name: 'settings/heart-rate', title: 'Heart Rate' },
  { name: 'settings/heart-rate-zones', title: 'Heart rate zones' },
  { name: 'settings/workout-preferences', title: 'Workout Preferences' },
  { name: 'settings/notifications', title: 'Notifications' },
  { name: 'settings/data-backup', title: 'Data & Backup' },
  { name: 'settings/profile', title: 'Running Profile' },
  { name: 'settings/account', title: 'Account' },
  { name: 'settings/connected-apps', title: 'Connected Apps' },
  { name: 'settings/about', title: 'Help & Feedback' },
] as const;

type SettingsGroup = '(run)' | '(activity)';

function settingsGroup(segments: readonly string[]): SettingsGroup {
  if (segments.includes('(activity)')) return '(activity)';
  return '(run)';
}

/** Stay in the current tab stack when opening Settings. */
export function settingsHref(segments: readonly string[], route = '/settings'): string {
  const group = settingsGroup(segments);
  const suffix = route.replace(/^\/settings\/?/, '');
  return suffix ? `/${group}/settings/${suffix}` : `/${group}/settings`;
}

/** Old tab URLs such as /(tabs)/settings/pace still open Settings. */
export function rewriteLegacySettingsPath(path: string): string {
  return path.replace(/\(tabs\)\/settings/g, 'settings');
}
