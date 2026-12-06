import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FOLLOW_BOTTOM_THRESHOLD,
  shouldFollowAfterScroll,
} from '../src/utils/scrollFollow.ts';

const scroll = (
  previousScrollTop: number,
  scrollTop: number,
  following: boolean,
  distanceFromBottom = FOLLOW_BOTTOM_THRESHOLD + 1
) => ({
  previousScrollTop,
  scrollTop,
  scrollHeight: scrollTop + 600 + distanceFromBottom,
  clientHeight: 600,
  following,
});

test('a short upward scroll pauses follow even inside the bottom threshold', () => {
  assert.equal(
    shouldFollowAfterScroll(scroll(900, 880, true, 20)),
    false
  );
});

test('scrolling back to the bottom resumes follow', () => {
  assert.equal(
    shouldFollowAfterScroll(scroll(850, 900, false, 0)),
    true
  );
});

test('being near the bottom resumes follow after scrolling down', () => {
  assert.equal(
    shouldFollowAfterScroll(
      scroll(850, 900, false, FOLLOW_BOTTOM_THRESHOLD)
    ),
    true
  );
});

test('scrolling down away from the bottom keeps an existing pause', () => {
  assert.equal(
    shouldFollowAfterScroll(
      scroll(700, 750, false, FOLLOW_BOTTOM_THRESHOLD + 1)
    ),
    false
  );
});

test('content growth near the bottom does not override an explicit pause', () => {
  assert.equal(
    shouldFollowAfterScroll(scroll(880, 880, false, 12)),
    false
  );
});

test('content growth without upward movement preserves follow', () => {
  assert.equal(
    shouldFollowAfterScroll(scroll(900, 900, true, 200)),
    true
  );
});
