/**
 * Tracks the pre-workout journey within a single app session.
 *
 * Records screens visited, timestamps, and config-abandon events
 * so the admin dashboard can measure:
 *   - Time from app open to workout start
 *   - Number of screens visited before starting
 *   - Workout configuration abandonment rate
 *
 * Reset on each app_opened event (cold start). The session data is
 * attached to workout_started metadata and to a dedicated
 * workout_config_abandoned event when the user exits configure
 * without starting.
 */

const journey = {
  appOpenedAt: 0,
  screens: [] as string[],
  configEnteredAt: 0,
};

/** Call once when app_opened fires. */
export function resetJourney(): void {
  journey.appOpenedAt = Date.now();
  journey.screens = [];
  journey.configEnteredAt = 0;
}

/** Record a screen the user visited during this session. */
export function recordScreenVisit(screenName: string): void {
  if (!journey.appOpenedAt) return;
  journey.screens.push(screenName);
}

/** Call when the configure modal opens. */
export function markConfigEntered(): void {
  journey.configEnteredAt = Date.now();
}

/** Call when the configure modal closes without starting a workout. */
export function markConfigAbandoned(): boolean {
  if (!journey.configEnteredAt) return false;
  const entered = journey.configEnteredAt;
  journey.configEnteredAt = 0;
  return entered > 0;
}

/** Props to attach to workout_started. */
export function journeyProps(): Record<string, unknown> {
  if (!journey.appOpenedAt) return {};
  return {
    time_to_start_ms: Date.now() - journey.appOpenedAt,
    screens_before_start: journey.screens.length,
  };
}

/** Props to attach to workout_config_abandoned. */
export function configAbandonProps(): Record<string, unknown> {
  return {
    time_in_config_ms: journey.configEnteredAt
      ? Date.now() - journey.configEnteredAt
      : 0,
    screens_visited: journey.screens.length,
    time_since_app_open_ms: journey.appOpenedAt
      ? Date.now() - journey.appOpenedAt
      : 0,
  };
}
