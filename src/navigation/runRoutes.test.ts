import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { firstSearchParam, runDetailsHref } from './runRoutes';

describe('runDetailsHref', () => {
  it('opens run details by id', () => {
    assert.equal(runDetailsHref('abc'), '/run/abc');
  });

  it('includes the workout name for the header', () => {
    assert.equal(
      runDetailsHref('abc', 'Progressive Tempo'),
      '/run/abc?name=Progressive%20Tempo',
    );
  });

  it('omits a blank name', () => {
    assert.equal(runDetailsHref('abc', '  '), '/run/abc');
  });
});

describe('firstSearchParam', () => {
  it('returns the first value when Expo Router repeats a param', () => {
    assert.equal(firstSearchParam(['Easy Run', 'Other']), 'Easy Run');
    assert.equal(firstSearchParam('Easy Run'), 'Easy Run');
  });
});
