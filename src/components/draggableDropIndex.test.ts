import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropTargetIndex, type ItemLayout } from './draggableDropIndex';

const keys = ['a', 'b', 'c'];

/** Collapsed, expanded, collapsed — the Quick Start reorder case. */
const layouts: Record<string, ItemLayout> = {
  a: { y: 0, h: 60 },
  b: { y: 68, h: 400 },
  c: { y: 476, h: 60 },
};

test('expanded block swaps down after its bottom passes the next midpoint', () => {
  // Next midpoint is 506; expanded bottom starts at 468. 39px of travel is enough.
  assert.equal(dropTargetIndex(keys, layouts, 1, 38), 1);
  assert.equal(dropTargetIndex(keys, layouts, 1, 39), 2);
});

test('expanded block swaps up after its top passes the previous midpoint', () => {
  // Previous midpoint is 30; expanded top starts at 68. 38px of travel is enough.
  assert.equal(dropTargetIndex(keys, layouts, 1, -38), 1);
  assert.equal(dropTargetIndex(keys, layouts, 1, -39), 0);
});

test('small jitter keeps the current index', () => {
  assert.equal(dropTargetIndex(keys, layouts, 1, 8), 1);
  assert.equal(dropTargetIndex(keys, layouts, 1, -8), 1);
  assert.equal(dropTargetIndex(keys, layouts, 1, 0), 1);
});

test('a drag can travel across more than one neighbor', () => {
  // Item b midpoint is 268; item c midpoint is 506. Bottom of item a starts at 60.
  assert.equal(dropTargetIndex(keys, layouts, 0, 207), 0);
  assert.equal(dropTargetIndex(keys, layouts, 0, 209), 1);
  assert.equal(dropTargetIndex(keys, layouts, 0, 447), 2);
});
