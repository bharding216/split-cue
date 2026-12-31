import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activityCalendarHref, activityHref, activityMyWorkoutsHref, activityStatsHref } from './activityRoutes';

describe('activityHref', () => {
  it('opens Activity with no query by default', () => {
    assert.equal(activityHref(), '/activity');
  });

  it('opens the calendar view', () => {
    assert.equal(activityCalendarHref({ date: '2026-12-31' }), '/activity?view=calendar&date=2026-12-31');
  });

  it('opens the full My workouts list', () => {
    assert.equal(activityMyWorkoutsHref(), '/activity?view=workouts&filter=all');
    assert.equal(activityHref({ filter: 'pinned' }), '/activity?filter=pinned');
  });

  it('opens History by default and can target it explicitly', () => {
    assert.equal(activityHref(), '/activity');
    assert.equal(activityHref({ view: 'history' }), '/activity?view=history');
  });

  it('opens the dedicated Stats screen', () => {
    assert.equal(activityStatsHref(), '/stats');
    assert.equal(activityStatsHref({ period: 'week' }), '/stats?period=week');
  });
});
