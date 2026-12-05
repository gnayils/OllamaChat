import assert from 'node:assert/strict';
import test from 'node:test';
import { computePopoverPosition } from '../src/utils/popoverPosition.ts';
import type { RectLike } from '../src/utils/popoverPosition.ts';

// 4px gap under the anchor, 8px minimum margin from the viewport edges.
const GAP = 4;
const MARGIN = 8;

function rect(top: number, left: number, width: number, height: number): RectLike {
  return { top, left, right: left + width, bottom: top + height, width, height };
}

const VIEWPORT = { width: 1000, height: 800 };

test('right-aligned popovers line up with the anchor right edge', () => {
  const anchor = rect(10, 600, 120, 32);
  const placement = computePopoverPosition(anchor, { width: 200, height: 300 }, VIEWPORT, 'right');
  assert.deepEqual(placement, { top: 10 + 32 + GAP, left: 720 - 200 });
});

test('left-aligned popovers line up with the anchor left edge', () => {
  const anchor = rect(10, 300, 120, 32);
  const placement = computePopoverPosition(anchor, { width: 200, height: 300 }, VIEWPORT, 'left');
  assert.deepEqual(placement, { top: 10 + 32 + GAP, left: 300 });
});

test('a popover near the bottom is pulled up inside the viewport', () => {
  const anchor = rect(700, 300, 120, 32);
  const placement = computePopoverPosition(anchor, { width: 200, height: 300 }, VIEWPORT, 'left');
  assert.equal(placement.top, VIEWPORT.height - 300 - MARGIN);
});

test('a popover taller than the viewport is pinned to the top margin', () => {
  const anchor = rect(700, 300, 120, 32);
  const placement = computePopoverPosition(anchor, { width: 200, height: 900 }, VIEWPORT, 'left');
  assert.equal(placement.top, MARGIN);
});

test('a popover that would cross the left edge is pushed in', () => {
  const anchor = rect(10, 0, 40, 32);
  const placement = computePopoverPosition(anchor, { width: 200, height: 300 }, VIEWPORT, 'right');
  assert.equal(placement.left, MARGIN);
});

test('a popover that would cross the right edge is pushed in', () => {
  const anchor = rect(10, 950, 40, 32);
  const placement = computePopoverPosition(anchor, { width: 200, height: 300 }, VIEWPORT, 'left');
  assert.equal(placement.left, VIEWPORT.width - 200 - MARGIN);
});

test('an unmeasured popover falls back to the default size', () => {
  const anchor = rect(10, 100, 120, 32);
  const placement = computePopoverPosition(anchor, { width: 0, height: 0 }, VIEWPORT, 'left');
  assert.deepEqual(placement, { top: 10 + 32 + GAP, left: 100 });
});
