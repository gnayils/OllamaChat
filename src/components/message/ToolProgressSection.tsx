import React from 'react';
import type { ToolProgressBlock, ToolProgressEntry } from '../../types';
import MessageSection from './MessageSection';

interface ToolProgressSectionProps {
  block: ToolProgressBlock;
  isExpanded: boolean;
  onToggle: () => void;
}

// A call is still in progress until a result for the same tool appears after it.
const hasPendingCall = (entries: ToolProgressEntry[]): boolean =>
  entries.some((entry, idx) =>
    entry.type === 'call' &&
    !entries.slice(idx).some(e => e.type === 'result' && e.toolName === entry.toolName)
  );

const ToolResultLine: React.FC<{ line: string }> = ({ line }) => {
  const urlMatch = line.match(/^(URL:\s*)(https?:\/\/[^\s]+)$/);
  if (urlMatch) {
    return (
      <div>
        <span>{urlMatch[1]}</span>
        <a
          href={urlMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 hover:text-blue-800 underline cursor-pointer"
        >
          {urlMatch[2]}
        </a>
      </div>
    );
  }
  return <div>{line}</div>;
};

const ToolProgressEntryView: React.FC<{ entry: ToolProgressEntry }> = ({ entry }) => {
  if (entry.type === 'call') {
    const query = typeof entry.args?.query === 'string' ? entry.args.query : '';
    return (
      <div className="mb-2">
        <div className="pl-2 break-all">Search : {query}</div>
      </div>
    );
  }
  return (
    <div className="mb-2">
      {entry.error ? (
        <div className="pl-2 text-status-error-text break-words">Error: {entry.error}</div>
      ) : (
        <div className="pl-2 break-words">
          {(entry.result ?? '').split('\n').map((line, lineIdx) => (
            <ToolResultLine key={lineIdx} line={line} />
          ))}
        </div>
      )}
    </div>
  );
};

const ToolProgressSection: React.FC<ToolProgressSectionProps> = ({ block, isExpanded, onToggle }) => (
  <MessageSection label="Searching" isStreaming={hasPendingCall(block.entries)} isExpanded={isExpanded} onToggle={onToggle}>
    <div className="text-[13px] leading-relaxed font-mono whitespace-pre-wrap break-words text-text-secondary">
      {block.entries.map((entry, idx) => (
        <ToolProgressEntryView key={idx} entry={entry} />
      ))}
    </div>
  </MessageSection>
);

export default ToolProgressSection;