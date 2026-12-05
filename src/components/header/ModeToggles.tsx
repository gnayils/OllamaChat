/**
 * Thinking, web-search, and page-reading toggles. Each button exists only when
 * the selected model supports the feature, so the header never shows a dead
 * control. Page reading additionally needs web search: there is nothing to read
 * without a search result list.
 */

import { ReadPagesIcon, ThinkingIcon, WebSearchIcon } from '../../assets/icons';

export interface ModeTogglesProps {
  thinkingEnabled: boolean;
  onThinkingToggle: (enabled: boolean) => void;
  webSearchEnabled: boolean;
  onWebSearchToggle: (enabled: boolean) => void;
  pageReadingEnabled: boolean;
  onPageReadingToggle: () => void;
  supportsTools: boolean;
  supportsThinking: boolean;
  hasModels: boolean;
}

const TOGGLE_ON = 'bg-surface-active text-text-on-active border-surface-active hover:bg-accent-hover';
const TOGGLE_OFF = 'bg-transparent text-text-primary border-border-primary hover:bg-surface-hover hover:border-border-secondary';

export default function ModeToggles({
  thinkingEnabled,
  onThinkingToggle,
  webSearchEnabled,
  onWebSearchToggle,
  pageReadingEnabled,
  onPageReadingToggle,
  supportsTools,
  supportsThinking,
  hasModels,
}: ModeTogglesProps) {
  return (
    <div className="flex items-center gap-2">
      {hasModels && supportsThinking && (
        <button
          onClick={() => onThinkingToggle(!thinkingEnabled)}
          className={`p-2 text-sm font-medium transition-all border rounded-md ${thinkingEnabled ? TOGGLE_ON : TOGGLE_OFF}`}
          title="Enable thinking mode for step-by-step reasoning"
        >
          <ThinkingIcon className="w-4 h-4" />
        </button>
      )}

      {supportsTools && (
        <button
          onClick={() => onWebSearchToggle(!webSearchEnabled)}
          className={`p-2 text-sm font-medium transition-all border rounded-md ${webSearchEnabled ? TOGGLE_ON : TOGGLE_OFF}`}
          title="Enable web search to get up-to-date information"
        >
          <WebSearchIcon className="w-4 h-4" />
        </button>
      )}

      {supportsTools && webSearchEnabled && (
        <button
          onClick={onPageReadingToggle}
          aria-pressed={pageReadingEnabled}
          className={`p-2 text-sm font-medium transition-all border rounded-md ${pageReadingEnabled ? TOGGLE_ON : TOGGLE_OFF}`}
          title="Read full pages for search results (asks for access to all sites)"
        >
          <ReadPagesIcon className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
