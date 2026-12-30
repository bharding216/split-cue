import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDateKeyDays,
  daysBetweenDateKeys,
  startOfWeekSunday,
  weekdayFromDateKey,
} from './calendarDate';

describe('calendarDate', () => {
  it('adds days across month and year boundaries', () => {
    assert.equal(addDateKeyDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDateKeyDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDateKeyDays('2027-01-01', -1), '2026-12-31');
  });

  it('keeps local calendar dates across the US spring DST transition', () => {
    assert.equal(addDateKeyDays('2026-03-07', 1), '2026-03-08');
    assert.equal(addDateKeyDays('2026-03-08', 1), '2026-03-09');
    assert.equal(daysBetweenDateKeys('2026-03-07', '2026-03-09'), 2);
  });

  it('keeps local calendar dates across the US fall DST transition', () => {
    assert.equal(addDateKeyDays('2026-10-31', 1), '2026-11-01');
    assert.equal(addDateKeyDays('2026-11-01', 1), '2026-11-02');
    assert.equal(daysBetweenDateKeys('2026-10-31', '2026-11-02'), 2);
  });

  it('reports weekdays from local calendar dates', () => {
    assert.equal(weekdayFromDateKey('2026-01-04'), 0);
    assert.equal(weekdayFromDateKey('2026-01-07'), 3);
    assert.equal(startOfWeekSunday('2026-01-07'), '2026-01-04');
  });
});
