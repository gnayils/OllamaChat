import React from 'react';
import { createPortal } from 'react-dom';
import type { TabInfo } from '../../shared/messaging';

interface AttachmentMenuProps {
  tabs: TabInfo[];
  isLoading: boolean;
  position: { top: number; left: number };
  menuRef: React.RefObject<HTMLDivElement | null>;
  supportsImages: boolean;
  onTabSelect: (tab: TabInfo) => void;
  onPickFiles: () => void;
}

const AttachmentMenu: React.FC<AttachmentMenuProps> = ({
  tabs,
  isLoading,
  position,
  menuRef,
  supportsImages,
  onTabSelect,
  onPickFiles,
}) => createPortal(
  <div
    ref={menuRef}
    onPointerDown={(e) => e.stopPropagation()}
    className="fixed z-50 glass border border-border-primary rounded-xl shadow-lg overflow-hidden min-w-[280px] max-w-[400px] max-h-[400px] flex flex-col"
    style={{ top: position.top, left: position.left }}
  >
    <div className="flex-1 overflow-y-auto">
      {isLoading ? (
        <div className="px-4 py-3 text-sm text-text-secondary">Loading tabs...</div>
      ) : tabs.length === 0 ? (
        <div className="px-4 py-3 text-sm text-text-secondary">No tabs found</div>
      ) : (
        <div>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTabSelect(tab);
              }}
              className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                         hover:bg-surface-hover transition-colors"
            >
              {tab.favIconUrl ? (
                <img
                  src={tab.favIconUrl}
                  alt=""
                  className="w-4 h-4 flex-shrink-0 rounded"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : (
                <svg className="w-4 h-4 text-text-secondary flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              )}
              <span className="text-sm text-text-primary truncate flex-1">{tab.title || 'Untitled'}</span>
            </button>
          ))}
        </div>
      )}

      {tabs.length > 0 && (
        <div className="border-t border-border-primary"></div>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onPickFiles();
        }}
        className="w-full px-4 py-2.5 flex items-center gap-3 text-left
                   hover:bg-surface-hover transition-colors"
      >
        <svg className="w-4 h-4 text-text-secondary flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
        </svg>
        <span className="text-sm text-text-primary">{supportsImages ? 'Image, PDF or Text File' : 'PDF or Text File'}</span>
      </button>
    </div>
  </div>,
  document.body
);

export default AttachmentMenu;