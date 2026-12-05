/**
 * Anchored popover behavior shared by the header dropdowns.
 *
 * Owns the three things every anchored menu needs and every copy used to
 * re-implement: the position computed after the popover paints, closing on a
 * click outside both the anchor and the popover, and re-measuring on open.
 * The placement math itself lives in `utils/popoverPosition` so it can be
 * tested without React.
 */

import { useEffect, useRef, useState } from 'react';
import { computePopoverPosition } from '../utils/popoverPosition';
import type { PopoverPlacement } from '../utils/popoverPosition';

/** Structural type so any element ref fits without casts. */
interface ElementRef {
  readonly current: Element | null;
}

export interface AnchoredPopoverOptions {
  isOpen: boolean;
  onClose: () => void;
  /** The trigger; clicks on it are not "outside". */
  anchorRef: ElementRef;
  /** The popover; clicks inside it are not "outside". */
  popoverRef: ElementRef;
  /** Which anchor edge the popover lines up with. */
  align: 'left' | 'right';
}

export function useAnchoredPopover({
  isOpen,
  onClose,
  anchorRef,
  popoverRef,
  align,
}: AnchoredPopoverOptions): PopoverPlacement {
  const [position, setPosition] = useState<PopoverPlacement>({ top: 0, left: 0 });

  // The listener must see the latest callback without re-subscribing on every
  // render (callers pass inline closures).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onCloseRef.current();
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen, anchorRef, popoverRef]);

  useEffect(() => {
    if (!isOpen || !anchorRef.current) return;

    // Wait one frame so the popover has been laid out and can be measured.
    const frame = requestAnimationFrame(() => {
      const anchor = anchorRef.current;
      const popover = popoverRef.current;
      if (!anchor || !popover) return;

      const anchorRect = anchor.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();

      setPosition(computePopoverPosition(
        anchorRect,
        { width: popoverRect.width, height: popoverRect.height },
        { width: window.innerWidth, height: window.innerHeight },
        align,
      ));
    });

    return () => cancelAnimationFrame(frame);
  }, [isOpen, align, anchorRef, popoverRef]);

  return position;
}
