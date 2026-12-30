import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPreset,
  defaultDraft,
  draftFromRule,
  draftValidationError,
  firstOccurrenceDate,
  firstOccurrenceHint,
  formatRecurrenceSummary,
  generateOccurrenceDates,
  occurrenceId,
  parseOccurrenceId,
  ruleFromDraft,
} from './workoutRecurrence';

describe('generateOccurrenceDates', () => {
  it('generates daily occurrences', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'daily', interval: 1, startDate: '2026-01-06' },
        '2026-01-06',
        '2026-01-09',
      ),
      ['2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09'],
    );
  });

  it('generates weekly occurrences on the start weekday', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 1, weekdays: [3], startDate: '2026-01-07' },
        '2026-01-01',
        '2026-01-31',
      ),
      ['2026-01-07', '2026-01-14', '2026-01-21', '2026-01-28'],
    );
  });

  it('supports multiple selected weekdays', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 1, weekdays: [1, 3, 5], startDate: '2026-01-05' },
        '2026-01-05',
        '2026-01-16',
      ),
      ['2026-01-05', '2026-01-07', '2026-01-09', '2026-01-12', '2026-01-14', '2026-01-16'],
    );
  });

  it('supports every-other-week schedules', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 2, weekdays: [6], startDate: '2026-01-03' },
        '2026-01-01',
        '2026-02-15',
      ),
      ['2026-01-03', '2026-01-17', '2026-01-31', '2026-02-14'],
    );
  });

  it('supports custom day and week intervals', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'daily', interval: 3, startDate: '2026-01-01' },
        '2026-01-01',
        '2026-01-10',
      ),
      ['2026-01-01', '2026-01-04', '2026-01-07', '2026-01-10'],
    );
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 3, weekdays: [2], startDate: '2026-01-06' },
        '2026-01-01',
        '2026-02-28',
      ),
      ['2026-01-06', '2026-01-27', '2026-02-17'],
    );
  });

  it('includes the optional end date when it is eligible', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 1, weekdays: [2, 4], startDate: '2026-03-03', endDate: '2026-03-31' },
        '2026-03-01',
        '2026-04-10',
      ),
      ['2026-03-03', '2026-03-05', '2026-03-10', '2026-03-12', '2026-03-17', '2026-03-19', '2026-03-24', '2026-03-26', '2026-03-31'],
    );
  });

  it('spans month and year boundaries', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 1, weekdays: [4], startDate: '2026-12-31' },
        '2026-12-01',
        '2027-01-16',
      ),
      ['2026-12-31', '2027-01-07', '2027-01-14'],
    );
  });

  it('does not shift dates across daylight saving transitions', () => {
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'daily', interval: 1, startDate: '2026-03-07' },
        '2026-03-07',
        '2026-03-10',
      ),
      ['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10'],
    );
    assert.deepEqual(
      generateOccurrenceDates(
        { frequency: 'weekly', interval: 1, weekdays: [0], startDate: '2026-11-01' },
        '2026-10-25',
        '2026-11-15',
      ),
      ['2026-11-01', '2026-11-08', '2026-11-15'],
    );
  });
});

describe('first occurrence and summaries', () => {
  it('uses the next selected weekday when the start date is excluded', () => {
    const rule = {
      frequency: 'weekly' as const,
      interval: 1,
      weekdays: [1, 3, 5],
      startDate: '2026-01-06',
    };
    assert.equal(firstOccurrenceDate(rule), '2026-01-07');
    const draft = draftFromRule(rule, rule.startDate);
    assert.match(firstOccurrenceHint({ ...draft, preset: 'custom' }) ?? '', /^First occurrence: /);
  });

  it('requires at least one weekday for weekly custom schedules', () => {
    const draft = applyPreset(defaultDraft('2026-01-06'), 'custom');
    assert.equal(draftValidationError({ ...draft, weekdays: [] }), 'Select at least one day.');
  });

  it('formats human-readable summaries', () => {
    assert.equal(
      formatRecurrenceSummary({ frequency: 'weekly', interval: 1, weekdays: [3], startDate: '2026-01-07' }),
      'Every Wednesday',
    );
    assert.equal(
      formatRecurrenceSummary({ frequency: 'weekly', interval: 1, weekdays: [1, 3, 5], startDate: '2026-01-05' }),
      'Every Monday, Wednesday and Friday',
    );
    assert.equal(
      formatRecurrenceSummary({ frequency: 'weekly', interval: 2, weekdays: [6], startDate: '2026-01-03' }),
      'Every 2 weeks on Saturday',
    );
    assert.equal(
      formatRecurrenceSummary({ frequency: 'daily', interval: 3, startDate: '2026-01-01' }),
      'Every 3 days',
    );
    assert.equal(
      formatRecurrenceSummary({
        frequency: 'weekly',
        interval: 1,
        weekdays: [2, 4],
        startDate: '2026-03-03',
        endDate: '2026-03-31',
      }),
      `Every Tuesday and Thursday until ${new Date(2026, 2, 31, 12).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`,
    );
  });

  it('keeps one-time scheduling as the default draft', () => {
    const draft = defaultDraft('2026-01-06');
    assert.equal(draft.preset, 'never');
    assert.equal(ruleFromDraft(draft), null);
  });
});

describe('occurrence identity', () => {
  it('stays stable for a series and original date', () => {
    const id = occurrenceId('series-1', '2026-01-07');
    assert.deepEqual(parseOccurrenceId(id), { recurrenceId: 'series-1', originalDate: '2026-01-07' });
    assert.equal(parseOccurrenceId('11111111-1111-4111-8111-111111111111'), null);
  });
});
