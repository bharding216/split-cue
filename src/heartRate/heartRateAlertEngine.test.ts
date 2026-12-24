import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHrAlertState,
  evaluateHrAlert,
  resolveHrCeiling,
  HR_ALERT_ABOVE_PERSISTENCE_MS,
  HR_ALERT_RECOVERY_PERSISTENCE_MS,
  HR_ALERT_RECOVERY_BUFFER_BPM,
  HR_ALERT_REMINDER_INTERVAL_MS,
  HR_ALERT_MAX_EVAL_GAP_MS,
  type HrAlertState,
  type HrAlertInput,
  type HrAlertResult,
} from './heartRateAlertEngine';

// ── Helpers ──────────────────────────────────────────────────────────

const CEILING = 145;
const ABOVE = 152;
const IN_BUFFER = 143; // between ceiling and recovery threshold
const RECOVERED = 141; // at or below ceiling - buffer (145 - 3 = 142)

function input(bpm: number | null, timestamp: number, overrides?: Partial<HrAlertInput>): HrAlertInput {
  return { bpm, ceilingBpm: CEILING, enabled: true, timestamp, ...overrides };
}

/** Advance the engine through evenly spaced ticks without changing BPM. */
function tickN(
  state: HrAlertState,
  bpm: number | null,
  startMs: number,
  count: number,
  intervalMs = 200,
  overrides?: Partial<HrAlertInput>,
): { state: HrAlertState; events: (HrAlertResult['event'])[] } {
  const events: (HrAlertResult['event'])[] = [];
  let s = state;
  for (let i = 0; i < count; i++) {
    const t = startMs + i * intervalMs;
    const r = evaluateHrAlert(s, input(bpm, t, overrides));
    s = r.state;
    if (r.event) events.push(r.event);
  }
  return { state: s, events };
}

/** Advance time for exactly `durationMs` at 200ms intervals. */
function advanceMs(
  state: HrAlertState,
  bpm: number | null,
  startMs: number,
  durationMs: number,
  overrides?: Partial<HrAlertInput>,
): { state: HrAlertState; events: (HrAlertResult['event'])[]; endMs: number } {
  const count = Math.floor(durationMs / 200);
  const result = tickN(state, bpm, startMs, count, 200, overrides);
  return { ...result, endMs: startMs + count * 200 };
}

// ── resolveHrCeiling ─────────────────────────────────────────────────

describe('resolveHrCeiling', () => {
  test('below mode uses targetHeartRate as ceiling', () => {
    assert.equal(resolveHrCeiling(145, 'below'), 145);
  });

  test('default mode (undefined) uses targetHeartRate', () => {
    assert.equal(resolveHrCeiling(145), 145);
  });

  test('range mode uses hrTargetMax as ceiling', () => {
    assert.equal(resolveHrCeiling(120, 'range', 150), 150);
  });

  test('range mode without hrTargetMax returns null', () => {
    assert.equal(resolveHrCeiling(120, 'range'), null);
  });

  test('zone mode uses hrTargetMax when set', () => {
    assert.equal(resolveHrCeiling(120, 'zone', 160), 160);
  });

  test('zone mode without hrTargetMax returns null', () => {
    assert.equal(resolveHrCeiling(120, 'zone'), null);
  });

  test('no targetHeartRate returns null', () => {
    assert.equal(resolveHrCeiling(undefined), null);
  });
});

// ── Basic threshold detection ────────────────────────────────────────

describe('basic threshold detection', () => {
  test('HR below target produces no alert', () => {
    const s = createHrAlertState(0);
    const { state, events } = advanceMs(s, 130, 0, 30_000);
    assert.equal(events.length, 0);
    assert.equal(state.phase, 'within_target');
  });

  test('HR exactly at ceiling produces no alert', () => {
    const s = createHrAlertState(0);
    const { state, events } = advanceMs(s, CEILING, 0, 30_000);
    assert.equal(events.length, 0);
    assert.equal(state.phase, 'within_target');
  });

  test('brief excursion above target (< 10 s) produces no alert', () => {
    let s = createHrAlertState(0);
    // 8 seconds above
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.events.length, 0);
    // Drop back
    const r2 = advanceMs(r1.state, 130, r1.endMs, 5_000);
    assert.equal(r2.events.length, 0);
    assert.equal(r2.state.phase, 'within_target');
  });

  test('sustained 10-second excursion triggers exactly one warning', () => {
    let s = createHrAlertState(0);
    const { state, events } = advanceMs(s, ABOVE, 0, 15_000);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.type, 'above_target');
    assert.equal(events[0]!.bpm, ABOVE);
    assert.equal(state.phase, 'above_target');
    assert.equal(state.hasWarned, true);
  });

  test('no duplicate warning immediately after first', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Continue for 5 more seconds — no more events
    const r2 = advanceMs(r1.state, ABOVE, r1.endMs, 5_000);
    assert.equal(r2.events.length, 0);
  });
});

// ── Reminder ─────────────────────────────────────────────────────────

describe('continued elevation reminder', () => {
  test('reminder after 60 seconds of continued elevation', () => {
    let s = createHrAlertState(0);
    // Trigger initial warning (10 s)
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Continue elevated for 60 more seconds
    const r2 = advanceMs(r1.state, ABOVE, r1.endMs, 61_000);
    assert.equal(r2.events.length, 1);
    assert.equal(r2.events[0]!.type, 'still_above_target');
  });

  test('no reminder while below the ceiling', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Drop to in-buffer zone (above recovery threshold, at/below ceiling)
    const r2 = advanceMs(r1.state, IN_BUFFER, r1.endMs, 70_000);
    // No reminder because HR is not above the ceiling
    const reminders = r2.events.filter((e) => e!.type === 'still_above_target');
    assert.equal(reminders.length, 0);
  });
});

// ── Recovery ─────────────────────────────────────────────────────────

describe('recovery', () => {
  test('brief recovery produces no announcement', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    // Brief drop below recovery threshold (8 seconds)
    const r2 = advanceMs(r1.state, RECOVERED, r1.endMs, 8_000);
    const recoveries = r2.events.filter((e) => e!.type === 'back_in_target');
    assert.equal(recoveries.length, 0);
    // Rise again
    const r3 = advanceMs(r2.state, ABOVE, r2.endMs, 2_000);
    assert.equal(r3.state.phase, 'above_target');
  });

  test('sustained recovery triggers one recovery announcement', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Sustained recovery
    const r2 = advanceMs(r1.state, RECOVERED, r1.endMs, 11_000);
    const recoveries = r2.events.filter((e) => e!.type === 'back_in_target');
    assert.equal(recoveries.length, 1);
    assert.equal(recoveries[0]!.bpm, RECOVERED);
    assert.equal(r2.state.phase, 'within_target');
  });

  test('no recovery without a previous warning', () => {
    let s = createHrAlertState(0);
    // Start within target
    s = { ...s, ceilingBpm: CEILING };
    const { events } = advanceMs(s, RECOVERED, 0, 30_000);
    const recoveries = events.filter((e) => e!.type === 'back_in_target');
    assert.equal(recoveries.length, 0);
  });
});

// ── Hysteresis ───────────────────────────────────────────────────────

describe('hysteresis and buffer zone', () => {
  test('fluctuation around ceiling does not spam alerts', () => {
    let s = createHrAlertState(0);
    let t = 0;
    const allEvents: (HrAlertResult['event'])[] = [];
    // Oscillate between 144 and 146 for 60 seconds
    for (let i = 0; i < 300; i++) {
      const bpm = i % 2 === 0 ? CEILING + 1 : CEILING - 1;
      const r = evaluateHrAlert(s, input(bpm, t));
      s = r.state;
      if (r.event) allEvents.push(r.event);
      t += 200;
    }
    // Should produce 0 warnings (no sustained 10s above)
    assert.equal(allEvents.length, 0);
  });

  test('in-buffer HR (between ceiling and recovery) does not trigger recovery', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    // Sit in buffer zone (143, above recovery threshold of 142) for a long time.
    // The hysteresis zone keeps the phase as above_target — recovery pending
    // only begins when HR drops to the recovery threshold or below.
    const r2 = advanceMs(r1.state, IN_BUFFER, r1.endMs, 30_000);
    const recoveries = r2.events.filter((e) => e!.type === 'back_in_target');
    assert.equal(recoveries.length, 0);
    assert.equal(r2.state.phase, 'above_target');
  });

  test('new excursion after recovery triggers a new warning', () => {
    let s = createHrAlertState(0);
    // First warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Full recovery
    const r2 = advanceMs(r1.state, RECOVERED, r1.endMs, 11_000);
    const recoveries = r2.events.filter((e) => e!.type === 'back_in_target');
    assert.equal(recoveries.length, 1);
    // New excursion
    const r3 = advanceMs(r2.state, ABOVE, r2.endMs, 11_000);
    const warnings = r3.events.filter((e) => e!.type === 'above_target');
    assert.equal(warnings.length, 1);
  });
});

// ── Disabled / missing target ────────────────────────────────────────

describe('disabled and missing target', () => {
  test('missing target disables detection', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, ABOVE, 0, 30_000, { ceilingBpm: null });
    assert.equal(events.length, 0);
  });

  test('disabled alerts prevent announcements', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, ABOVE, 0, 30_000, { enabled: false });
    assert.equal(events.length, 0);
  });
});

// ── Invalid / missing HR ─────────────────────────────────────────────

describe('invalid and missing HR', () => {
  test('null HR does not trigger alerts', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, null, 0, 30_000);
    assert.equal(events.length, 0);
  });

  test('zero BPM does not trigger alerts', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, 0, 0, 30_000);
    assert.equal(events.length, 0);
  });

  test('stale sensor readings do not satisfy persistence', () => {
    let s = createHrAlertState(0);
    // 8 seconds of valid above readings
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.events.length, 0);
    // Gap of 6 seconds (> MAX_EVAL_GAP) with same BPM
    const gapEnd = r1.endMs + HR_ALERT_MAX_EVAL_GAP_MS + 1_000;
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, gapEnd));
    // Gap resets the timer — should not fire
    assert.equal(r2.event, null);
    // Need another full 10 seconds
    const r3 = advanceMs(r2.state, ABOVE, gapEnd + 200, 11_000);
    assert.equal(r3.events.length, 1);
    assert.equal(r3.events[0]!.type, 'above_target');
  });
});

// ── Disconnect and reconnect ─────────────────────────────────────────

describe('disconnect and reconnect', () => {
  test('disconnect clears pending threshold timers', () => {
    let s = createHrAlertState(0);
    // 8 seconds above
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.state.phase, 'pending_above');
    // Disconnect (null bpm for 3 seconds)
    const r2 = advanceMs(r1.state, null, r1.endMs, 3_000);
    // Reconnect above — should restart persistence timer
    const r3 = advanceMs(r2.state, ABOVE, r2.endMs, 9_000);
    // Not enough time since reconnect for a warning
    assert.equal(r3.events.length, 0);
    // Another 2 seconds pushes it over
    const r4 = advanceMs(r3.state, ABOVE, r3.endMs, 2_000);
    assert.equal(r4.events.length, 1);
  });

  test('disconnect does not cause false recovery', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Disconnect
    const r2 = advanceMs(r1.state, null, r1.endMs, 15_000);
    const recoveries = r2.events.filter((e) => e!.type === 'back_in_target');
    assert.equal(recoveries.length, 0);
    // Reconnect below recovery
    const r3 = advanceMs(r2.state, RECOVERED, r2.endMs, 11_000);
    // NOW recovery fires (fresh 10 seconds of below-threshold readings)
    const rec = r3.events.filter((e) => e!.type === 'back_in_target');
    assert.equal(rec.length, 1);
  });
});

// ── Pause and resume ─────────────────────────────────────────────────

describe('pause and resume', () => {
  test('paused time is excluded from persistence', () => {
    let s = createHrAlertState(0);
    // 8 seconds above
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.state.phase, 'pending_above');
    // Simulate pause: gap larger than MAX_EVAL_GAP (e.g. 30 seconds)
    const resumeAt = r1.endMs + 30_000;
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, resumeAt));
    // Gap detection resets timer — no immediate warning
    assert.equal(r2.event, null);
    // Fresh 10 seconds needed after resume
    const r3 = advanceMs(r2.state, ABOVE, resumeAt + 200, 11_000);
    assert.equal(r3.events.length, 1);
    assert.equal(r3.events[0]!.type, 'above_target');
  });
});

// ── Target changes ───────────────────────────────────────────────────

describe('target changes', () => {
  test('target change resets detection', () => {
    let s = createHrAlertState(0);
    // Build up pending above state
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.state.phase, 'pending_above');
    // Change target
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, r1.endMs, { ceilingBpm: 160 }));
    assert.equal(r2.state.phase, 'within_target');
    assert.equal(r2.state.ceilingBpm, 160);
    assert.equal(r2.event, null);
  });

  test('segment transition does not create false recovery', () => {
    let s = createHrAlertState(0);
    // Trigger warning at ceiling 145
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    assert.equal(r1.events.length, 1);
    // Segment changes to ceiling 160 (higher) — HR 152 is now within target
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, r1.endMs, { ceilingBpm: 160 }));
    // Should reset, NOT emit recovery
    assert.equal(r2.event, null);
    assert.equal(r2.state.phase, 'within_target');
  });

  test('same target across segments preserves alert state', () => {
    let s = createHrAlertState(0);
    // 8 seconds toward threshold
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.state.phase, 'pending_above');
    // "Segment transition" with same ceiling — state should NOT reset
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, r1.endMs));
    assert.equal(r2.state.phase, 'pending_above');
    // 3 more seconds should trigger
    const r3 = advanceMs(r2.state, ABOVE, r1.endMs + 200, 3_000);
    assert.equal(r3.events.length, 1);
    assert.equal(r3.events[0]!.type, 'above_target');
  });
});

// ── Range targets ────────────────────────────────────────────────────

describe('range targets', () => {
  test('range target uses upper bound as ceiling', () => {
    const ceiling = resolveHrCeiling(120, 'range', 150);
    assert.equal(ceiling, 150);
    let s = createHrAlertState(0);
    // 151 is above the range ceiling of 150
    const { events } = advanceMs(s, 151, 0, 11_000, { ceilingBpm: ceiling! });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.type, 'above_target');
  });

  test('lower bound is not used as ceiling', () => {
    // With range mode, targetHeartRate (120) is the lower bound,
    // only hrTargetMax (150) should be the ceiling
    const ceiling = resolveHrCeiling(120, 'range', 150);
    let s = createHrAlertState(0);
    // 130 is above the lower bound but below the ceiling — no alert
    const { events } = advanceMs(s, 130, 0, 30_000, { ceilingBpm: ceiling! });
    assert.equal(events.length, 0);
  });
});

// ── Background timing ────────────────────────────────────────────────

describe('background timing gaps', () => {
  test('large gap does not create false alert', () => {
    let s = createHrAlertState(0);
    // A few ticks above target
    const r1 = advanceMs(s, ABOVE, 0, 3_000);
    assert.equal(r1.events.length, 0);
    // App goes to background for 30 seconds
    const afterBg = r1.endMs + 30_000;
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, afterBg));
    // Gap detection should prevent immediate alert
    assert.equal(r2.event, null);
    // Still need full 10 seconds of fresh readings
    const r3 = advanceMs(r2.state, ABOVE, afterBg + 200, 9_000);
    assert.equal(r3.events.length, 0);
    const r4 = advanceMs(r3.state, ABOVE, afterBg + 9_200, 2_000);
    assert.equal(r4.events.length, 1);
  });

  test('large gap during recovery does not create false recovery', () => {
    let s = createHrAlertState(0);
    // Trigger warning
    const r1 = advanceMs(s, ABOVE, 0, 11_000);
    // 3 seconds of recovery readings
    const r2 = advanceMs(r1.state, RECOVERED, r1.endMs, 3_000);
    // Background gap
    const afterBg = r2.endMs + 30_000;
    const r3 = evaluateHrAlert(r2.state, input(RECOVERED, afterBg));
    // Gap resets timer
    assert.equal(r3.event, null);
    // Need fresh 10 seconds
    const r4 = advanceMs(r3.state, RECOVERED, afterBg + 200, 11_000);
    assert.equal(r4.events.length, 1);
    assert.equal(r4.events[0]!.type, 'back_in_target');
  });
});

// ── Workout lifecycle ────────────────────────────────────────────────

describe('workout lifecycle', () => {
  test('clean state at creation', () => {
    const s = createHrAlertState(1000);
    assert.equal(s.phase, 'within_target');
    assert.equal(s.ceilingBpm, null);
    assert.equal(s.hasWarned, false);
    assert.equal(s.lastWarningAt, null);
  });

  test('workout completion clears pending events', () => {
    let s = createHrAlertState(0);
    // Build up pending state
    const r1 = advanceMs(s, ABOVE, 0, 8_000);
    assert.equal(r1.state.phase, 'pending_above');
    // Simulate workout end: disabled
    const r2 = evaluateHrAlert(r1.state, input(ABOVE, r1.endMs, { enabled: false }));
    assert.equal(r2.state.phase, 'within_target');
    assert.equal(r2.event, null);
  });

  test('silent mode prevents announcements via enabled flag', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, ABOVE, 0, 30_000, { enabled: false });
    assert.equal(events.length, 0);
  });
});

// ── Integration-level: full scenario ─────────────────────────────────

describe('full scenario', () => {
  test('complete workout cycle: warm up → above → recovery → new excursion → finish', () => {
    let s = createHrAlertState(0);
    let t = 0;
    const allEvents: NonNullable<HrAlertResult['event']>[] = [];
    const advance = (bpm: number | null, ms: number, overrides?: Partial<HrAlertInput>) => {
      const count = Math.floor(ms / 200);
      for (let i = 0; i < count; i++) {
        const r = evaluateHrAlert(s, input(bpm, t, overrides));
        s = r.state;
        if (r.event) allEvents.push(r.event);
        t += 200;
      }
    };

    // Warm up: HR 110 for 60 seconds — no alerts
    advance(110, 60_000);
    assert.equal(allEvents.length, 0);

    // HR rises to 152 and stays for 15 seconds — triggers warning
    advance(ABOVE, 15_000);
    assert.equal(allEvents.length, 1);
    assert.equal(allEvents[0].type, 'above_target');

    // Stays elevated for 65 more seconds — triggers reminder
    advance(ABOVE, 65_000);
    assert.equal(allEvents.length, 2);
    assert.equal(allEvents[1].type, 'still_above_target');

    // Drops to 141 for 15 seconds — triggers recovery
    advance(RECOVERED, 15_000);
    assert.equal(allEvents.length, 3);
    assert.equal(allEvents[2].type, 'back_in_target');

    // Rests at 120 for 30 seconds — no events
    advance(120, 30_000);
    assert.equal(allEvents.length, 3);

    // New excursion to 150 for 15 seconds — triggers new warning
    advance(150, 15_000);
    assert.equal(allEvents.length, 4);
    assert.equal(allEvents[3].type, 'above_target');

    // Workout ends (disabled)
    advance(150, 1_000, { enabled: false });
    // No additional events from disabling
    assert.equal(allEvents.length, 4);
  });
});

// ── Per-segment override integration ─────────────────────────────────

describe('per-segment overrides', () => {
  test('segment with alerts disabled produces no events', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, ABOVE, 0, 30_000, { enabled: false });
    assert.equal(events.length, 0);
  });

  test('segment with alerts enabled produces events', () => {
    let s = createHrAlertState(0);
    const { events } = advanceMs(s, ABOVE, 0, 11_000, { enabled: true });
    assert.equal(events.length, 1);
  });
});

// ── Constants sanity ─────────────────────────────────────────────────

describe('constants', () => {
  test('persistence constants are reasonable', () => {
    assert.equal(HR_ALERT_ABOVE_PERSISTENCE_MS, 10_000);
    assert.equal(HR_ALERT_RECOVERY_PERSISTENCE_MS, 10_000);
    assert.equal(HR_ALERT_RECOVERY_BUFFER_BPM, 3);
    assert.equal(HR_ALERT_REMINDER_INTERVAL_MS, 60_000);
    assert.equal(HR_ALERT_MAX_EVAL_GAP_MS, 5_000);
  });
});
