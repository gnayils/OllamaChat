import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { EMBED_MODEL, EMBED_MODEL_DOWNLOAD_MB } from '../constants/rag';
import type { EmbedModelInstallState } from '../types';

interface EmbedModelInstallDialogProps {
  /** How many large documents are waiting on the download. */
  documentCount: number;
  install: EmbedModelInstallState;
  onConfirm: () => void;
  onCancel: () => void;
}

function formatMb(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
}

/**
 * Modal gate for the embedding model.
 *
 * There is one model and nothing to configure, so this asks a single yes/no
 * before pulling it and then doubles as the progress dialog. The extension never
 * downloads weights itself — it asks the Ollama server to, so the user sees real
 * transfer progress and cancelling is free (Ollama resumes from its cache).
 *
 * Backdrop clicks and Escape only dismiss the confirmation; an in-flight download
 * is stopped through its explicit Cancel button.
 */
const EmbedModelInstallDialog: React.FC<EmbedModelInstallDialogProps> = ({
  documentCount,
  install,
  onConfirm,
  onCancel,
}) => {
  const installing = install.status === 'installing';

  useEffect(() => {
    if (installing) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [installing, onCancel]);

  return createPortal((
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !installing) onCancel();
      }}
    >
      <div className="glass border border-border-primary rounded-2xl shadow-lg w-full max-w-sm p-5">
        {installing ? (
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-text-primary">Installing {EMBED_MODEL}</h2>
            <div className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${install.percent ?? 0}%` }}
              />
            </div>
            <p className="text-xs text-text-secondary truncate">
              {install.percent !== undefined
                ? `${install.percent}% — downloading to your Ollama server`
                : install.statusText || 'Contacting the Ollama server…'}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onCancel}
                className="text-xs text-text-secondary hover:text-text-primary transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-text-primary">Install an embedding model?</h2>
            <p className="text-sm text-text-primary">
              {documentCount === 1 ? 'This document is' : `These ${documentCount} documents are`} too
              large to send whole. Install {EMBED_MODEL} ({formatMb(EMBED_MODEL_DOWNLOAD_MB)}) on your
              Ollama server to search {documentCount === 1 ? 'it' : 'them'} locally instead.
            </p>
            <p className="text-xs text-text-secondary">
              Nothing leaves your machine — the model is downloaded to your own Ollama server.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="text-xs text-text-secondary hover:text-text-primary transition-colors"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="text-xs font-medium px-3 py-1.5 rounded-lg bg-surface-active text-text-on-active hover:bg-accent-hover transition-colors"
              >
                Install
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  ), document.body);
};

export default EmbedModelInstallDialog;
