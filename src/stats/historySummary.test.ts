import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout } from '../workout/workoutTypes';
import { computeStats } from './personalRecords';
import {
  buildVolumeChart,
  computeHistorySummary,
  entriesInPeriod,
  formatSummaryDuration,
  periodBounds,
  statsPeriodForHistory,
} from './historySummary';

const MILE = 1609.344;

function entry(
  id: string,
  completedAt: number,
  extra: Partial<CompletedWorkout> = {},
): CompletedWorkout {
  return {
    id,
    workoutId: 'w1',
    workoutName: 'Session',
    completedAt,
    totalDurationMs: 30 * 60_000,
    totalDistanceMeters: 3 * MILE,
    ...extra,
  };
}

describe('historySummary', () => {
  const now = new Date(2026, 11, 31, 15, 0, 0, 0); // Thursday, Dec 31, 2026

  it('uses a Monday-start week for This week', () => {
    const bounds = periodBounds('week', now);
    assert.equal(new Date(bounds.startMs!).getDay(), 1);
    assert.equal(new Date(bounds.startMs!).getDate(), 28);
    assert.equal(new Date(bounds.endMs!).getDate(), 4);
  });

  it('counts indoor rides toward duration and workout count', () => {
    const history = [
      entry('run', now.getTime(), { totalDistanceMeters: 5 * MILE, totalDurationMs: 40 * 60_000 }),
      entry('ride', now.getTime() - 3_600_000, {
        activityType: 'indoor_cycling',
        totalDistanceMeters: undefined,
        totalDurationMs: 30 * 60_000,
      }),
    ];
    const summary = computeHistorySummary(history);
    assert.equal(summary.workoutCount, 2);
    assert.equal(summary.durationMs, 70 * 60_000);
    assert.equal(summary.distanceMeters, 5 * MILE);
  });

  it('matches all-time Stats totals', () => {
    const history = [
      entry('a', now.getTime()),
      entry('b', now.getTime() - 86_400_000, {
        activityType: 'indoor_cycling',
        totalDistanceMeters: undefined,
        totalDurationMs: 20 * 60_000,
      }),
    ];
    const summary = computeHistorySummary(history);
    const stats = computeStats(history);
    assert.equal(summary.distanceMeters, stats.totalDistanceMeters);
    assert.equal(summary.durationMs, stats.totalDurationMs);
    assert.equal(summary.workoutCount, stats.totalWorkouts);
  });

  it('does not treat This week as a feed filter', () => {
    const lastWeek = new Date(2026, 11, 20, 12).getTime();
    const history = [entry('old', lastWeek), entry('new', now.getTime())];
    assert.equal(entriesInPeriod(history, 'week', now).length, 1);
    assert.equal(history.length, 2);
  });

  it('groups This week by day and This year by month', () => {
    const history = [
      entry('mon', new Date(2026, 11, 28, 8).getTime(), { totalDurationMs: 20 * 60_000 }),
      entry('thu', now.getTime(), { totalDurationMs: 40 * 60_000 }),
    ];
    const week = buildVolumeChart(history, 'week', now);
    assert.equal(week.length, 7);
    assert.equal(week[0].durationMs, 20 * 60_000);
    assert.equal(week[3].durationMs, 40 * 60_000);

    const year = buildVolumeChart(history, 'year', now);
    assert.equal(year.length, 12);
    assert.equal(year[11].durationMs, 60 * 60_000);
  });

  it('maps History periods onto the existing Stats windows', () => {
    assert.equal(statsPeriodForHistory('week'), '7D');
    assert.equal(statsPeriodForHistory('month'), '4W');
    assert.equal(statsPeriodForHistory('year'), '1Y');
    assert.equal(statsPeriodForHistory('allTime'), '1Y');
  });

  it('formats summary duration the same way as Stats', () => {
    assert.equal(formatSummaryDuration(42 * 60_000), '42m');
    assert.equal(formatSummaryDuration((2 * 60 + 42) * 60_000), '2h 42m');
  });
});
