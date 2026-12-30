import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEngagementProps } from './engagementTracking';

describe('buildEngagementProps', () => {
  it('returns empty object when no engagement metadata exists', () => {
    const result = buildEngagementProps(undefined, undefined);
    assert.deepStrictEqual(result, {});
  });

  it('returns empty object for quick-start sessions', () => {
    const result = buildEngagementProps(
      { source: 'quick_start', quickStartType: 'easy_run' },
      { source: 'quick_start', quickStartType: 'easy_run' },
    );
    assert.deepStrictEqual(result, {});
  });

  it('computes days_since_template_created for saved workouts', () => {
    const twoDaysAgo = Date.now() - 2 * 86_400_000;
    const result = buildEngagementProps(
      { source: 'saved_template', templateId: 'abc' },
      { source: 'saved_template', templateId: 'abc', templateCreatedAt: twoDaysAgo },
    );
    assert.ok(result.template_created_at);
    assert.ok(typeof result.days_since_template_created === 'number');
    assert.ok(result.days_since_template_created! >= 1.9);
    assert.ok(result.days_since_template_created! <= 2.1);
  });

  it('shows zero days for same-day saved workout execution', () => {
    const result = buildEngagementProps(
      { source: 'favorites', templateId: 'xyz' },
      { source: 'favorites', templateId: 'xyz', templateCreatedAt: Date.now() - 60_000 },
    );
    assert.equal(result.days_since_template_created, 0);
  });

  it('computes days_since_original_run for history repeats', () => {
    const fiveDaysAgo = Date.now() - 5 * 86_400_000;
    const result = buildEngagementProps(
      { source: 'history_repeat' },
      { source: 'history_repeat', originalRunCompletedAt: fiveDaysAgo },
    );
    assert.ok(result.original_run_completed_at);
    assert.ok(typeof result.days_since_original_run === 'number');
    assert.ok(result.days_since_original_run! >= 4.9);
    assert.ok(result.days_since_original_run! <= 5.1);
  });

  it('includes planned_date and days_offset for calendar workouts', () => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const result = buildEngagementProps(
      { source: 'calendar', planWorkoutId: 'pw-1' },
      { source: 'calendar', planWorkoutId: 'pw-1', plannedDate: todayStr },
    );
    assert.equal(result.planned_date, todayStr);
    assert.equal(result.days_offset_from_planned, 0);
  });

  it('shows positive days_offset when executing after the scheduled day', () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const ydayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const result = buildEngagementProps(
      { source: 'calendar', planWorkoutId: 'pw-2' },
      { source: 'calendar', planWorkoutId: 'pw-2', plannedDate: ydayStr },
    );
    assert.equal(result.planned_date, ydayStr);
    assert.equal(result.days_offset_from_planned, 1);
  });

  it('does not mix engagement fields across unrelated sources', () => {
    const result = buildEngagementProps(
      { source: 'quick_start' },
      { source: 'quick_start', templateCreatedAt: undefined, originalRunCompletedAt: undefined },
    );
    assert.equal(result.template_created_at, undefined);
    assert.equal(result.original_run_completed_at, undefined);
    assert.equal(result.planned_date, undefined);
  });
});
