import React, { useEffect, useRef } from 'react';
import type { TabInfo } from '../shared/messaging';

interface TabDropdownProps {
  tabs: TabInfo[];
  filter: string;
  selectedIndex: number;
  position: { top: number; left: number };
  onSelect: (tab: TabInfo) => void;
  onClose: () => void;
  isLoading: boolean;
}

const TabDropdown: React.FC<TabDropdownProps> = ({
  tabs,
  filter,
  selectedIndex,
  position,
  onSelect,
  onClose,
  isLoading
}) => {
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Handle click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (isLoading) {
    return (
      <div
        ref={dropdownRef}
        className="fixed z-50 bg-surface-card border border-border-primary rounded-xl shadow-lg p-3 min-w-[280px] max-w-[400px]"
        style={{ top: position.top, left: position.left }}
      >
        <div className="flex items-center justify-center py-4">
          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-accent-primary"></div>
          <span className="ml-2 text-sm text-text-secondary">Loading tabs...</span>
        </div>
      </div>
    );
  }

  if (tabs.length === 0) {
    return (
      <div
        ref={dropdownRef}
        className="fixed z-50 bg-surface-card border border-border-primary rounded-xl shadow-lg p-3 min-w-[280px] max-w-[400px]"
        style={{ top: position.top, left: position.left }}
      >
        <div className="py-4 text-center text-sm text-text-secondary">
          {filter ? 'No matching tabs found' : 'No open tabs'}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={dropdownRef}
      className="fixed z-50 bg-surface-card border border-border-primary rounded-xl shadow-lg overflow-hidden"
      style={{ 
        top: position.top, 
        left: position.left,
        minWidth: '280px',
        maxWidth: '400px',
        maxHeight: '300px'
      }}
    >
      <div className="overflow-y-auto">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            onClick={() => onSelect(tab)}
            className={`w-full px-3 py-2 flex items-start gap-2 transition-colors text-left ${
              index === selectedIndex
                ? 'bg-surface-active'
                : 'hover:bg-surface-hover'
            }`}
          >
            {/* Favicon */}
            {tab.favIconUrl ? (
              <img
                src={tab.favIconUrl}
                alt=""
                className="w-4 h-4 mt-0.5 flex-shrink-0 rounded"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="w-4 h-4 mt-0.5 flex-shrink-0 bg-surface-hover rounded flex items-center justify-center">
                <svg className="w-3 h-3 text-text-muted" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/>
                </svg>
              </div>
            )}
            
            {/* Tab Info */}
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-text-primary truncate">
                {tab.title || 'Untitled'}
              </div>
              <div className="text-xs text-text-muted truncate mt-0.5">
                {tab.url}
              </div>
            </div>
          </button>
        ))}
      </div>
      
      {/* Footer hint */}
      <div className="px-3 py-2 bg-surface-hover border-t border-border-primary text-xs text-text-secondary">
        Use ↑↓ to navigate, Enter to select, Esc to close
      </div>
    </div>
  );
};

export default TabDropdown;
