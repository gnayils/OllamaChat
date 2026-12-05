/**
 * The one page-level notice banner.
 *
 * Connection failures, embedding-install failures and chat errors all use the
 * same frame and icon; only the tone (and whether it can be dismissed)
 * differs. One component keeps the stacked spacing and color tokens uniform.
 */

import type { ReactNode } from 'react';

type NoticeTone = 'warning' | 'error';

const TONES = {
  warning: {
    frame: 'border-status-warning-border',
    text: 'text-status-warning-text',
    surface: 'var(--status-warning-surface)',
  },
  error: {
    frame: 'border-status-error-border',
    text: 'text-status-error-text',
    surface: 'var(--status-error-surface)',
  },
} as const;

interface NoticeBannerProps {
  tone: NoticeTone;
  children: ReactNode;
  onDismiss?: () => void;
}

export default function NoticeBanner({ tone, children, onDismiss }: NoticeBannerProps) {
  const colors = TONES[tone];

  return (
    <div
      className={`backdrop-blur-md border-b ${colors.frame} px-4 py-3`}
      style={{ backgroundColor: `color-mix(in srgb, ${colors.surface} 40%, var(--surface-glass))` }}
    >
      <div className={`max-w-4xl mx-auto flex items-center justify-center gap-2 ${colors.text}`}>
        <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <p className="text-sm">{children}</p>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="flex-shrink-0 hover:opacity-70 transition-opacity"
            title="Dismiss"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
