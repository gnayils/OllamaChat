/**
 * The chrome every attachment chip shares: the status-tinted shell around a
 * file, tab, PDF or image, the hover-revealed remove badge, and the two icons
 * the chips show while a phase is running or has failed.
 *
 * The tone is a four-value vocabulary rather than a colour: `busy` while a
 * phase runs, `error` when it failed, `degraded` when it finished with a
 * warning, `ready` otherwise. Each chip decides its own precedence; the
 * colours exist once, here.
 */

import type { FC, ReactNode } from 'react';

export type ChipTone = 'ready' | 'busy' | 'error' | 'degraded';

const SHELL =
  'inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-md text-[13px] font-medium ' +
  'select-none cursor-default whitespace-nowrap relative group';

const TONES: Record<ChipTone, string> = {
  ready: 'bg-surface-header border-border-primary text-text-primary',
  busy: 'bg-surface-header border-border-primary text-text-secondary',
  error: 'bg-status-error-surface border-status-error-border text-status-error-text',
  degraded: 'bg-status-warning-surface border-status-warning-border text-status-warning-text',
};

export const ChipSpinner: FC = () => (
  <svg className="animate-spin w-3 h-3" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path
      className="opacity-75"
      fill="currentColor"
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
    />
  </svg>
);

export const ChipWarningIcon: FC = () => (
  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);

/**
 * The remove badge. `sm` matches the chips' 13px text; `md` matches the 64px
 * image thumbnail.
 */
export const RemoveButton: FC<{
  onClick: () => void;
  title: string;
  size?: 'sm' | 'md';
}> = ({ onClick, title, size = 'sm' }) => (
  <button
    type="button"
    onClick={onClick}
    className={`absolute ${size === 'md' ? '-top-2 -right-2 w-5 h-5' : '-top-1.5 -right-1.5 w-4 h-4'}
               bg-surface-destructive text-white rounded-full flex items-center justify-center
               opacity-0 group-hover:opacity-100 transition-opacity hover:bg-surface-destructive-hover`}
    title={title}
  >
    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  </button>
);

export const AttachmentChip: FC<{
  tone?: ChipTone;
  title?: string;
  onRemove: () => void;
  removeTitle: string;
  children: ReactNode;
}> = ({ tone = 'ready', title, onRemove, removeTitle, children }) => (
  <span className={`${SHELL} ${TONES[tone]}`} title={title}>
    {children}
    <RemoveButton onClick={onRemove} title={removeTitle} />
  </span>
);
