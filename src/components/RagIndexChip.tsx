import React from 'react';
import type { RagAttachmentState } from '../types';

interface RagIndexChipProps {
  name: string;
  pageCount?: number;
  extracting: boolean;
  error?: string;
  /** Present only for documents large enough to be indexed rather than stuffed. */
  indexState?: RagAttachmentState;
  onRemove: () => void;
}

const Spinner: React.FC = () => (
  <svg className="animate-spin w-3 h-3" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path
      className="opacity-75"
      fill="currentColor"
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
    />
  </svg>
);

/** Human label for the indexing phase, or null when nothing is worth showing. */
function indexLabel(state: RagAttachmentState): string | null {
  switch (state.status) {
    case 'idle':
      return 'Waiting for embedding model';
    case 'chunking':
      return 'Splitting into passages';
    case 'embedding':
      return state.total > 0 ? `Indexing ${state.completed}/${state.total}` : 'Indexing';
    case 'indexed':
      // A partial index is not a success: say which of the two it is, because
      // "412 passages searchable" over a document that lost its Chinese text
      // reads as a guarantee the index cannot keep.
      return state.capability ? 'Partly searchable' : `${state.chunkCount} passages searchable`;
    case 'unreadable':
      return 'Not searchable';
    case 'error':
      return 'Indexing failed';
    default:
      return null;
  }
}

/**
 * PDF attachment chip with its local-index status. Extraction and indexing are
 * separate phases and both can fail independently, so the chip distinguishes
 * them: extraction errors replace the whole chip, indexing errors only the badge.
 */
const RagIndexChip: React.FC<RagIndexChipProps> = ({
  name,
  pageCount,
  extracting,
  error,
  indexState,
  onRemove,
}) => {
  const label = indexState ? indexLabel(indexState) : null;
  const busy = extracting || indexState?.status === 'chunking' || indexState?.status === 'embedding' || indexState?.status === 'idle';
  const failed = error !== undefined || indexState?.status === 'error' || indexState?.status === 'unreadable';
  const degraded = !failed && indexState?.status === 'indexed' && indexState.capability !== undefined;
  const tooltip = error || indexState?.error || indexState?.capability?.message || name;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-md
                 text-[13px] font-medium select-none cursor-default whitespace-nowrap relative group
                 ${failed ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                   : degraded ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                   : busy ? 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400'
                   : 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300'}`}
      title={tooltip}
    >
      <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
      <span className="truncate max-w-[150px]">
        {name}
        {pageCount !== undefined && !extracting && !error && (
          <span className="text-xs opacity-75 ml-1">({pageCount}p)</span>
        )}
      </span>

      {label && (
        <span
          className={`text-[11px] font-normal px-1.5 py-0.5 rounded border
                      ${indexState?.status === 'indexed' && !degraded ? 'border-border-secondary text-accent'
                        : failed ? 'border-red-300 dark:border-red-700 text-red-700 dark:text-red-300'
                        : degraded ? 'border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                        : 'border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400'}`}
        >
          {label}
        </span>
      )}

      {busy && <Spinner />}
      {!busy && (failed || degraded) && (
        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      )}

      <button
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full
                   flex items-center justify-center opacity-0 group-hover:opacity-100
                   transition-opacity hover:bg-red-600"
        title="Remove PDF"
      >
        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </span>
  );
};

export default RagIndexChip;
