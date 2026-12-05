/**
 * Placement rule for a popover anchored to a trigger element.
 *
 * The rule is a pure function of two rectangles because the interesting cases
 * are viewport edges, and those are cheap to test without a DOM. Both header
 * dropdowns and the attachment menu share it.
 */

export interface RectLike {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverPlacement {
  top: number;
  left: number;
}

/** Space between the anchor and the popover, and the minimum viewport margin. */
const GAP = 4;
const MARGIN = 8;
/** Used before the popover has rendered and has no measured size. */
const FALLBACK_WIDTH = 200;
const FALLBACK_HEIGHT = 300;

/**
 * Place the popover under the anchor, aligned to its left or right edge, then
 * pull it back inside the viewport. A popover taller than the viewport is
 * pinned to the top margin rather than pushed off-screen.
 */
export function computePopoverPosition(
  anchor: RectLike,
  popover: { width: number; height: number },
  viewport: { width: number; height: number },
  align: 'left' | 'right',
): PopoverPlacement {
  const width = popover.width || FALLBACK_WIDTH;
  const height = popover.height || FALLBACK_HEIGHT;

  let top = anchor.bottom + GAP;
  let left = align === 'right' ? anchor.right - width : anchor.left;

  if (top + height > viewport.height - MARGIN) {
    top = Math.max(MARGIN, viewport.height - height - MARGIN);
  }
  if (left < MARGIN) {
    left = MARGIN;
  }
  if (left + width > viewport.width - MARGIN) {
    left = viewport.width - width - MARGIN;
  }

  return { top, left };
}
