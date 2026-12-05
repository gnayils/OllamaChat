import React from 'react';
import type { RagAttachmentState } from '../../types';
import { formatFileSize } from '../../utils/format';
import RagIndexChip from '../RagIndexChip';
import { AttachmentChip, ChipSpinner, ChipWarningIcon, RemoveButton } from '../AttachmentChip';
import type { ChipTone } from '../AttachmentChip';
import type { Attachment, ImageAttachment, TabAttachment, TextFileAttachment } from './types';

interface AttachmentChipsProps {
  attachments: Attachment[];
  ragStatuses: Record<string, RagAttachmentState>;
  onRemove: (id: string) => void;
}

const TextFileChip: React.FC<{ attachment: TextFileAttachment; onRemove: () => void }> = ({ attachment, onRemove }) => {
  const tone: ChipTone = attachment.extracting ? 'busy' : attachment.error ? 'error' : 'ready';

  return (
    <AttachmentChip tone={tone} title={attachment.error || attachment.name} onRemove={onRemove} removeTitle="Remove file">
      <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
      <span className="truncate max-w-[150px]">
        {attachment.name}
        {attachment.size && !attachment.extracting && !attachment.error && (
          <span className="text-xs opacity-75 ml-1">({formatFileSize(attachment.size)})</span>
        )}
      </span>
      {attachment.extracting && <ChipSpinner />}
      {attachment.error && <ChipWarningIcon />}
    </AttachmentChip>
  );
};

const TabChip: React.FC<{ attachment: TabAttachment; onRemove: () => void }> = ({ attachment, onRemove }) => (
  <AttachmentChip title={attachment.tab.url} onRemove={onRemove} removeTitle="Remove tab reference">
    <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
    </svg>
    <span className="truncate max-w-[150px]">{attachment.tab.title || `Tab ${attachment.tab.id}`}</span>
  </AttachmentChip>
);

const ImageThumbnail: React.FC<{ attachment: ImageAttachment; onRemove: () => void }> = ({ attachment, onRemove }) => (
  <div className="relative group">
    <img
      src={`data:image/jpeg;base64,${attachment.base64}`}
      alt={attachment.name}
      className="w-16 h-16 object-cover rounded-lg border border-border-primary"
    />
    <RemoveButton size="md" onClick={onRemove} title="Remove image" />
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
