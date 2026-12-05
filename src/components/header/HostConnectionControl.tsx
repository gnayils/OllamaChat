/**
 * Host address input, connection state, and the recent-hosts dropdown.
 * Owns its popover state so the header only lays out.
 */

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopover } from '../../hooks/useAnchoredPopover';

export interface HostConnectionControlProps {
  hostUrl: string;
  hostHistory: string[];
  onHostUrlChange: (url: string) => void;
  isConnected: boolean;
  isConnecting: boolean;
  onConnect: () => void;
}

const isSameHost = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export default function HostConnectionControl({
  hostUrl,
  hostHistory,
  onHostUrlChange,
  isConnected,
  isConnecting,
  onConnect,
}: HostConnectionControlProps) {
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const position = useAnchoredPopover({
    isOpen,
    onClose: () => setIsOpen(false),
    anchorRef: inputRef,
    popoverRef: dropdownRef,
    align: 'left',
  });

  const openHistory = () => {
    if (hostHistory.length > 0) setIsOpen(true);
  };

  const selectHost = (address: string) => {
    setIsOpen(false);
    // Skip the change when the address is already the one in the box, so the
    // connection state is not needlessly reset.
    if (isSameHost(address, hostUrl)) return;
    onHostUrlChange(address);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      setIsOpen(false);
      onConnect();
    } else if (event.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        type="text"
        value={hostUrl}
        onChange={(event) => onHostUrlChange(event.target.value)}
        onKeyDown={handleKeyDown}
        onFocus={openHistory}
        onClick={openHistory}
        placeholder="localhost:11434"
        className="w-48 px-2 py-1.5 text-sm border border-border-primary rounded-lg bg-transparent text-text-primary
                   placeholder:text-text-muted focus:outline-none focus:border-text-primary transition-all"
      />
      <button
        onClick={onConnect}
        disabled={isConnecting}
        className={`px-3 py-1.5 text-sm font-medium border rounded-md transition-all
          ${isConnected
            ? 'bg-surface-active text-text-on-active border-surface-active hover:bg-accent-hover'
            : 'bg-transparent text-text-primary border-border-primary hover:bg-surface-hover hover:border-border-secondary'
          } disabled:opacity-50 disabled:cursor-not-allowed`}
        title={isConnected ? 'Connected' : 'Connect to Ollama'}
      >
        {isConnecting ? 'Connecting...' : isConnected ? 'Connected' : 'Connect'}
      </button>

      {/* Portal to body: backdrop-filter on the header would otherwise clip it. */}
      {isOpen && hostHistory.length > 0 && createPortal((
        <div
          ref={dropdownRef}
          className="fixed glass border border-border-primary rounded-lg shadow-lg overflow-hidden z-50 animate-fade-in min-w-[200px] max-w-[400px] max-h-[400px] flex flex-col"
          style={{ top: position.top, left: position.left }}
        >
          <div className="flex-1 overflow-y-auto">
            {hostHistory.map((address) => (
              <button
                key={address}
                onClick={() => selectHost(address)}
                className={`block w-full text-left px-3 py-2.5 text-sm transition-colors ${
                  isSameHost(hostUrl, address)
                    ? 'bg-surface-active text-text-on-active'
                    : 'text-text-primary hover:bg-surface-hover'
                }`}
              >
                <div className="font-medium truncate">{address}</div>
              </button>
            ))}
          </div>
        </div>
      ), document.body)}
    </div>
  );
}
