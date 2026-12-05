/**
 * The model dropdown: which model is selected, what each model can do, and
 * how much context it has. Owns its popover state so the header only lays out.
 */

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopover } from '../../hooks/useAnchoredPopover';
import type { ModelCapabilities, ModelInfo } from '../../types';

export interface ModelPickerProps {
  models: ModelInfo[];
  selectedModel: string;
  onModelChange: (model: string) => void;
  isLoading: boolean;
  modelCapabilitiesCache: Record<string, ModelCapabilities>;
}

const CAPABILITY_LABELS: Record<string, string> = {
  vision: 'vision',
  tools: 'tools',
  thinking: 'thinking',
  audio: 'audio',
};

function contextLabel(contextLength: number): string {
  return contextLength >= 1000 ? `${(contextLength / 1000).toFixed(0)}K` : `${contextLength}`;
}

export default function ModelPicker({
  models,
  selectedModel,
  onModelChange,
  isLoading,
  modelCapabilitiesCache,
}: ModelPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const position = useAnchoredPopover({
    isOpen,
    onClose: () => setIsOpen(false),
    anchorRef: buttonRef,
    popoverRef: dropdownRef,
    align: 'right',
  });

  const select = (model: string) => {
    onModelChange(model);
    setIsOpen(false);
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={() => !isLoading && setIsOpen(!isOpen)}
        disabled={isLoading}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-transparent border border-border-primary rounded-lg text-sm font-medium text-text-primary
                   hover:border-border-secondary hover:bg-surface-hover/50 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <span className="max-w-min truncate">
          {isLoading ? 'Loading...' : selectedModel || 'Select model'}
        </span>
        <svg
          className={`w-3.5 h-3.5 text-text-secondary transition-transform ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Portal to body: backdrop-filter on the header would otherwise clip it. */}
      {isOpen && models.length > 0 && createPortal((
        <div
          ref={dropdownRef}
          className="fixed glass border border-border-primary rounded-lg shadow-lg overflow-hidden z-50 animate-fade-in min-w-[200px] max-w-[400px] max-h-[400px] flex flex-col"
          style={{ top: position.top, left: position.left }}
        >
          <div className="flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="px-3 py-2 text-sm text-text-secondary">Loading models...</div>
            ) : (
              models
                .filter((model) => {
                  const capabilities = modelCapabilitiesCache[model.name];
                  // Models without loaded capabilities stay visible; ones that
                  // are known to be non-text (embedding-only) do not.
                  return !capabilities?.capabilities || capabilities.capabilities.includes('completion');
                })
                .map((model) => {
                  const capabilities = modelCapabilitiesCache[model.name];
                  return (
                    <button
                      key={model.name}
                      onClick={() => select(model.name)}
                      className={`block w-full text-left px-3 py-2.5 text-sm transition-colors ${
                        selectedModel === model.name
                          ? 'bg-surface-active text-text-on-active'
                          : 'text-text-primary hover:bg-surface-hover'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium">{model.name}</div>
                        {capabilities?.contextLength && (
                          <span className={`text-xs font-medium whitespace-nowrap ${
                            selectedModel === model.name
                              ? 'text-text-on-active/70'
                              : 'text-text-muted'
                          }`}>
                            {contextLabel(capabilities.contextLength)}
                          </span>
                        )}
                      </div>
                      {capabilities?.capabilities && capabilities.capabilities.some(c => c !== 'completion') && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {capabilities.capabilities
                            .filter((cap) => cap !== 'completion')
                            .map((cap) => (
                              <span
                                key={cap}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium ${
                                  selectedModel === model.name
                                    ? 'bg-white/20 text-text-on-active'
                                    : 'bg-surface-hover text-text-secondary'
                                }`}
                              >
                                {CAPABILITY_LABELS[cap] ?? cap}
                              </span>
                            ))}
                        </div>
                      )}
                    </button>
                  );
                })
            )}
          </div>
        </div>
      ), document.body)}
    </div>
  );
}
