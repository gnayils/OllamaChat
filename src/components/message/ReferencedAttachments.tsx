import React from 'react';
import type { Message } from '../../types';
import { formatFileSize } from '../../utils/textFileProcessor';

interface ReferencedAttachmentsProps {
  message: Message;
  isContextExpanded: boolean;
  onToggleContext: () => void;
}

const chipClassName = `inline-flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-gray-900/20
  border border-gray-200 dark:border-gray-800 rounded-lg
  text-gray-700 dark:text-gray-300 text-xs`;

const ReferencedAttachments: React.FC<ReferencedAttachmentsProps> = ({ message, isContextExpanded, onToggleContext }) => (
  <>
    {message.referencedTabs && message.referencedTabs.length > 0 && (
      <div className="mb-3 flex flex-wrap gap-2">
        {message.referencedTabs.map((tab) => (
          <div key={tab.id} className={chipClassName} title={tab.url}>
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
            <span className="truncate max-w-[200px]">{tab.title}</span>
          </div>
        ))}
      </div>
    )}

    {message.referencedPdfs && message.referencedPdfs.length > 0 && (
      <div className="mb-3 flex flex-wrap gap-2">
        {message.referencedPdfs.map((pdf, index) => (
          <div key={index} className={chipClassName} title={pdf.name}>
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
            </svg>
            <span className="truncate max-w-[200px]">
              {pdf.name}
              <span className="text-xs opacity-75 ml-1">({pdf.pageCount}p)</span>
            </span>
            {pdf.indexed && (
              <span className="text-[10px] px-1.5 py-0.5 rounded border border-gray-200 dark:border-gray-700 opacity-75">
                {pdf.chunkCount} passages indexed
              </span>
            )}
          </div>
        ))}
      </div>
    )}

    {message.retrievedContext && message.retrievedContext.length > 0 && (
      <div className="mb-3">
        <div className="inline-flex flex-col gap-1 px-3 py-1.5 bg-gray-50 dark:bg-gray-900/20
                        border border-gray-200 dark:border-gray-800 rounded-lg
                        text-gray-700 dark:text-gray-300 text-xs">
          <button
            onClick={onToggleContext}
            className="flex items-center gap-2 cursor-pointer hover:text-gray-900 dark:hover:text-gray-100 transition-colors"
            title="Show which passages were sent to the model"
          >
            <svg className={`w-3 h-3 flex-shrink-0 transition-transform ${isContextExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 10a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <span>
              Answered from {message.retrievedContext.length} retrieved passage{message.retrievedContext.length === 1 ? '' : 's'}
            </span>
          </button>
          {isContextExpanded && (
            <ul className="flex flex-col gap-0.5 pl-[22px]">
              {message.retrievedContext.map((ref) => (
                <li key={ref.chunkId} className="opacity-80">
                  {ref.docName} · page {ref.page} · {Math.round(ref.score * 100)}% match
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    )}

    {message.referencedTextFiles && message.referencedTextFiles.length > 0 && (
      <div className="mb-3 flex flex-wrap gap-2">
        {message.referencedTextFiles.map((file, index) => (
          <div key={index} className={chipClassName} title={file.name}>
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span className="truncate max-w-[200px]">
              {file.name}
              <span className="text-xs opacity-75 ml-1">({formatFileSize(file.size)})</span>
            </span>
          </div>
        ))}
      </div>
    )}

    {message.images && message.images.length > 0 && (
      <div className="mb-3 flex gap-2 flex-wrap">
        {message.images.map((img, index) => (
          <img
            key={index}
            src={`data:image/jpeg;base64,${img}`}
            alt={`Uploaded image ${index + 1}`}
            className="max-w-[200px] max-h-[200px] rounded-lg object-cover border-2 border-border-primary/30"
          />
        ))}
      </div>
    )}
  </>
);

export default ReferencedAttachments;