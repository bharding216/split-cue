import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout } from './workoutTypes';
import {
  buildHistoryFeed,
  eligibleCompletedActivities,
  historyActivityMetrics,
  historyActivityName,
  historyDateHeading,
  toHistoryFeedItem,
} from './activityHistory';

const MILE = 1609.344;

function entry(
  id: string,
  completedAt: number,
  extra: Partial<CompletedWorkout> = {},
): CompletedWorkout {
  return {
    id,
    workoutId: 'template-1',
    workoutName: '6 × 800m Intervals',
    completedAt,
    totalDurationMs: 52 * 60_000 + 18_000,
    totalDistanceMeters: 6.14 * MILE,
    templateId: 'template-1',
    ...extra,
  };
}

describe('activityHistory', () => {
  const now = new Date(2026, 11, 31, 18, 0, 0, 0);

  it('keeps repeated executions of the same workout as separate activities', () => {
    const history = [
      entry('run-2', now.getTime()),
      entry('run-1', now.getTime() - 86_400_000),
    ];
    const eligible = eligibleCompletedActivities(history);
    assert.deepEqual(eligible.map((item) => item.id), ['run-2', 'run-1']);
  });

  it('deduplicates the same saved execution id', () => {
    const history = [entry('run-1', now.getTime()), entry('run-1', now.getTime() - 1000)];
    assert.equal(eligibleCompletedActivities(history).length, 1);
  });

  it('groups activities by local date with the newest first', () => {
    const history = [
      entry('today-late', new Date(2026, 11, 31, 18).getTime()),
      entry('today-early', new Date(2026, 11, 31, 7).getTime(), { workoutName: 'Easy Indoor Ride' }),
      entry('yesterday', new Date(2026, 11, 30, 9).getTime(), { workoutName: 'Easy Run' }),
      entry('monday', new Date(2026, 11, 28, 9).getTime()),
    ];
    const sections = buildHistoryFeed(history, now);
    assert.deepEqual(sections.map((section) => section.title), [
      'Today',
      'Yesterday',
      historyDateHeading('2026-12-28', now),
    ]);
    assert.match(sections[2].title, /28/);
    assert.deepEqual(sections[0].data.map((item) => item.id), ['today-late', 'today-early']);
  });

  it('includes the year for activities outside the current calendar year', () => {
    const heading = historyDateHeading('2025-12-28', now);
    assert.match(heading, /2025/);
    assert.match(heading, /28/);
  });

  it('falls back when a workout has no name', () => {
    assert.equal(historyActivityName({ workoutName: '  ', activityType: 'running' }), 'Run');
    assert.equal(
      historyActivityName({ workoutName: '', activityType: 'indoor_cycling' }),
      'Indoor bike',
    );
  });

  it('shows running distance, duration, and pace', () => {
    const metrics = historyActivityMetrics(
      toHistoryFeedItem(
        entry('run', now.getTime(), {
          totalDistanceMeters: 4.82 * MILE,
          totalDurationMs: (42 * 60 + 18) * 1000,
        }),
      ),
      'minPerMile',
    );
    assert.match(metrics, /4\.82 mi/);
    assert.match(metrics, /42:18/);
    assert.match(metrics, /\/mi/);
  });

  it('shows indoor ride duration and heart rate without distance', () => {
    const metrics = historyActivityMetrics(
      toHistoryFeedItem(
        entry('ride', now.getTime(), {
          activityType: 'indoor_cycling',
          totalDistanceMeters: undefined,
          totalDurationMs: 30 * 60_000,
          heartRate: { avg: 126, max: 148, sampleCount: 10 },
        }),
      ),
      'minPerMile',
    );
    assert.equal(metrics, '30:00 · 126 bpm');
  });

  it('omits missing distance and zero placeholders', () => {
    const metrics = historyActivityMetrics(
      toHistoryFeedItem(
        entry('gps-off', now.getTime(), {
          totalDistanceMeters: 0,
          totalDurationMs: 25 * 60_000,
        }),
      ),
      'minPerMile',
    );
    assert.equal(metrics, '25:00');
  });
});
