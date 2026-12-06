/**
 * Keep the distance from the bottom small enough that only a real user pause
 * disables streaming follow. A larger window lets short upward scrolls be
 * mistaken for "still at bottom", after which the next token snaps the view.
 */
export const FOLLOW_BOTTOM_THRESHOLD = 24;

const SCROLL_UP_EPSILON = 1;

interface ScrollFollowState {
  previousScrollTop: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  following: boolean;
}

/**
 * Resolve follow mode after a scroll event. Upward movement always pauses
 * following, even while the viewport is still within the bottom threshold.
 * Moving down into the bottom window resumes it; other movement preserves the
 * current state so layout growth does not re-enable a view the user left.
 */
export function shouldFollowAfterScroll({
  previousScrollTop,
  scrollTop,
  scrollHeight,
  clientHeight,
  following,
}: ScrollFollowState): boolean {
  if (scrollTop < previousScrollTop - SCROLL_UP_EPSILON) {
    return false;
  }

  const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
  if (distanceFromBottom <= FOLLOW_BOTTOM_THRESHOLD) {
    return following || scrollTop > previousScrollTop + SCROLL_UP_EPSILON;
  }

  return following;
}
