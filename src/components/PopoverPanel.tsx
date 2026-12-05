/**
 * The one floating menu surface: a body portal, the glass panel, and the
 * scrolling body.
 *
 * The three anchored menus (model picker, host history, attachment picker)
 * each rendered their own copy of this, and the copies had drifted in corner
 * radius, width floor and entrance animation. The portal lives here because
 * the header's backdrop-filter would otherwise clip the panel.
 */

import { createPortal } from 'react-dom';
import type { FC, PointerEventHandler, ReactNode, Ref } from 'react';
import { POPOVER_MAX_SIZE } from '../constants/ui';
import type { PopoverPlacement } from '../utils/popoverPosition';

const ROUNDING = {
  md: 'rounded-lg',
  lg: 'rounded-xl',
} as const;

export const PopoverPanel: FC<{
  position: PopoverPlacement;
  /** Width floor: 200px for the header menus, 280px for the attachment picker. */
  minWidth?: number;
  /** `md` matches the header's controls; the attachment picker is `lg`. */
  rounding?: keyof typeof ROUNDING;
  /** Header menus fade in; the attachment picker does not. */
  fadeIn?: boolean;
  /** The panel element, for outside-click checks and measuring. */
  surfaceRef?: Ref<HTMLDivElement>;
  /** The attachment picker stops its own pointer events reaching the composer. */
  onPointerDown?: PointerEventHandler<HTMLDivElement>;
  children: ReactNode;
}> = ({
  position,
  minWidth = 200,
  rounding = 'md',
  fadeIn = true,
  surfaceRef,
  onPointerDown,
  children,
}) => createPortal(
  <div
    ref={surfaceRef}
    onPointerDown={onPointerDown}
    className={`fixed glass border border-border-primary ${ROUNDING[rounding]} shadow-lg overflow-hidden
                z-50 flex flex-col ${fadeIn ? 'animate-fade-in' : ''}`}
    style={{
      top: position.top,
      left: position.left,
      minWidth,
      maxWidth: POPOVER_MAX_SIZE,
      maxHeight: POPOVER_MAX_SIZE,
    }}
  >
    <div className="flex-1 overflow-y-auto">{children}</div>
  </div>,
  document.body,
);
