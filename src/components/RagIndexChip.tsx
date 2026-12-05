import React from 'react';
import type { RagAttachmentState } from '../types';
import { AttachmentChip, ChipSpinner, ChipWarningIcon } from './AttachmentChip';
import type { ChipTone } from './AttachmentChip';

interface RagIndexChipProps {
  name: string;
  pageCount?: number;
  extracting: boolean;
  error?: string;
  /** Present only for documents large enough to be indexed rather than stuffed. */
  indexState?: RagAttachmentState;
  onRemove: () => void;
}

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
  const tone: ChipTone = failed ? 'error' : degraded ? 'degraded' : busy ? 'busy' : 'ready';

  return (
    <AttachmentChip tone={tone} title={tooltip} onRemove={onRemove} removeTitle="Remove PDF">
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

      {busy && <ChipSpinner />}
      {!busy && (failed || degraded) && <ChipWarningIcon />}
    </AttachmentChip>
  );
};

export default RagIndexChip;
