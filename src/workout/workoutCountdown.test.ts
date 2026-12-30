import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNTDOWN_TOTAL_MS,
  GO_HOLD_MS,
  countdownTickAt,
  createStartGate,
  workoutStartTimestamp,
} from './workoutCountdown';

describe('countdown timing', () => {
  it('counts 3, 2, 1, then GO', () => {
    assert.equal(countdownTickAt(0), 3);
    assert.equal(countdownTickAt(999), 3);
    assert.equal(countdownTickAt(1000), 2);
    assert.equal(countdownTickAt(2000), 1);
    assert.equal(countdownTickAt(3000), 'go');
    assert.equal(countdownTickAt(COUNTDOWN_TOTAL_MS + GO_HOLD_MS), 'done');
  });

  it('uses the countdown completion time as the workout start timestamp', () => {
    const completedAt = 1_700_000_003_000;
    assert.equal(workoutStartTimestamp(completedAt), completedAt);
  });

  it('ignores repeated Start presses while a countdown is active', () => {
    const gate = createStartGate();
    assert.equal(gate.tryAcquire(), true);
    assert.equal(gate.tryAcquire(), false);
    assert.equal(gate.tryAcquire(), false);
    gate.release();
    assert.equal(gate.tryAcquire(), true);
  });
});
