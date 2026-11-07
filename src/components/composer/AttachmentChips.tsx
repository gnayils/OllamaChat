import React from 'react';
import type { RagAttachmentState } from '../../types';
import { formatFileSize } from '../../utils/textFileProcessor';
import RagIndexChip from '../RagIndexChip';
import type { Attachment, ImageAttachment, TabAttachment, TextFileAttachment } from './types';

interface AttachmentChipsProps {
  attachments: Attachment[];
  ragStatuses: Record<string, RagAttachmentState>;
  onRemove: (id: string) => void;
}

const RemoveButton: React.FC<{ onClick: () => void; title: string }> = ({ onClick, title }) => (
  <button
    onClick={onClick}
    className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full
               flex items-center justify-center opacity-0 group-hover:opacity-100
               transition-opacity hover:bg-red-600"
    title={title}
  >
    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  </button>
);

const TextFileChip: React.FC<{ attachment: TextFileAttachment; onRemove: () => void }> = ({ attachment, onRemove }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-md
               text-[13px] font-medium select-none cursor-default whitespace-nowrap relative group
               ${attachment.extracting ? 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-400' :
                 attachment.error ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300' :
                 'bg-gray-50 dark:bg-gray-900/20 border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300'}`}
    title={attachment.error || attachment.name}
  >
    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
    <span className="truncate max-w-[150px]">
      {attachment.name}
      {attachment.size && !attachment.extracting && !attachment.error && (
        <span className="text-xs opacity-75 ml-1">({formatFileSize(attachment.size)})</span>
      )}
    </span>
    {attachment.extracting && (
      <svg className="animate-spin w-3 h-3" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
      </svg>
    )}
    {attachment.error && (
      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    )}
    <RemoveButton onClick={onRemove} title="Remove file" />
  </span>
);

const TabChip: React.FC<{ attachment: TabAttachment; onRemove: () => void }> = ({ attachment, onRemove }) => (
  <span
    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-50 dark:bg-gray-900/20
               border border-gray-200 dark:border-gray-800 rounded-md
               text-gray-700 dark:text-gray-300 text-[13px] font-medium
               select-none cursor-default whitespace-nowrap relative group"
    title={attachment.tab.url}
  >
    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
    </svg>
    <span className="truncate max-w-[150px]">{attachment.tab.title || `Tab ${attachment.tab.id}`}</span>
    <RemoveButton onClick={onRemove} title="Remove tab reference" />
  </span>
);

const ImageThumbnail: React.FC<{ attachment: ImageAttachment; onRemove: () => void }> = ({ attachment, onRemove }) => (
  <div className="relative group">
    <img
      src={`data:image/jpeg;base64,${attachment.base64}`}
      alt={attachment.name}
      className="w-16 h-16 object-cover rounded-lg border border-border-primary"
    />
    <button
      onClick={onRemove}
      className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full
                 flex items-center justify-center opacity-0 group-hover:opacity-100
                 transition-opacity hover:bg-red-600"
    >
      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  </div>
);

const AttachmentChips: React.FC<AttachmentChipsProps> = ({ attachments, ragStatuses, onRemove }) => {
  const contextItems = attachments.filter(att => att.type !== 'image');
  const images = attachments.filter((att): att is ImageAttachment => att.type === 'image');

  return (
    <>
      {contextItems.length > 0 && (
        <div className="flex flex-wrap gap-2 px-4 pt-3 pb-1">
          {contextItems.map((attachment) => {
            if (attachment.type === 'pdf') {
              return (
                <RagIndexChip
                  key={attachment.id}
                  name={attachment.name}
                  pageCount={attachment.pageCount}
                  extracting={attachment.extracting}
                  error={attachment.error}
                  indexState={attachment.docId ? ragStatuses[attachment.docId] : undefined}
                  onRemove={() => onRemove(attachment.id)}
                />
              );
            }
            if (attachment.type === 'textFile') {
              return <TextFileChip key={attachment.id} attachment={attachment} onRemove={() => onRemove(attachment.id)} />;
            }
            return <TabChip key={attachment.id} attachment={attachment} onRemove={() => onRemove(attachment.id)} />;
          })}
        </div>
      )}

      {images.length > 0 && (
        <div className="flex gap-2 px-4 pt-2 pb-1 flex-wrap">
          {images.map((img) => (
            <ImageThumbnail key={img.id} attachment={img} onRemove={() => onRemove(img.id)} />
          ))}
        </div>
      )}
    </>
  );
};

export default AttachmentChips;