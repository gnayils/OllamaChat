import React, { useEffect, useRef, useState } from 'react';
import type { TabInfo } from '../shared/messaging';
import { requestHostPermission, hasHostPermission } from '../utils/hostPermission';
import { logger } from '../utils/logger';
import type { PdfAttachmentPayload } from '../types';
import EmbedModelInstallDialog from './EmbedModelInstallDialog';
import AttachmentChips from './composer/AttachmentChips';
import AttachmentMenu from './composer/AttachmentMenu';
import { useAttachmentMenu } from './composer/useAttachmentMenu';
import { useAttachments } from './composer/useAttachments';
import type { RagComposerProps } from './composer/types';

export type { RagComposerProps } from './composer/types';

interface RichTextInputAreaProps {
  onSendMessage: (message: string, images?: string[], pdfs?: PdfAttachmentPayload[], textFiles?: Array<{ name: string; content: string; size: number }>) => void;
  onStopMessage: () => void;
  isLoading: boolean;
  supportsImages: boolean;
  hasModel: boolean;
  isConnected: boolean;
  rag: RagComposerProps;
}

const TEXT_FILE_ACCEPT = '.txt,.log,.sh,.bash,.xml,.json,.yaml,.yml,.md,.markdown,.csv,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.h,.hpp,.rb,.go,.rs,.swift,.kt,.scala';

const RichTextInputArea: React.FC<RichTextInputAreaProps> = ({
  onSendMessage,
  onStopMessage,
  isLoading,
  supportsImages,
  hasModel,
  isConnected,
  rag,
}) => {
  const [inputValue, setInputValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  const attachmentMenuRef = useRef<HTMLDivElement>(null);

  const {
    attachments, images, pdfs, textFiles, tabs,
    ragStatuses, pendingRagDocs, installDialogOpen,
    addFiles, addImage, addTab, removeAttachment, clearAfterSend, dismissInstallDialog,
  } = useAttachments(supportsImages, rag);

  const menu = useAttachmentMenu(attachmentButtonRef, attachmentMenuRef);

  // Auto-focus textarea when loading completes
  useEffect(() => {
    if (!isLoading && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isLoading]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollHeight = textareaRef.current.scrollHeight;
      const newHeight = Math.min(scrollHeight, 200);
      textareaRef.current.style.height = `${newHeight}px`;
      textareaRef.current.style.overflowY = scrollHeight > 200 ? 'auto' : 'hidden';
    }
  }, [inputValue]);

  const focusTextarea = () => {
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    await addFiles(files);
    // Reset input value so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleTabSelect = async (tab: TabInfo) => {
    try {
      // Request host permission for this tab's URL before adding it
      if (tab.url) {
        const url = new URL(tab.url);
        const hostUrl = `${url.protocol}//${url.hostname}${url.port ? ':' + url.port : ''}`;
        const hasPermission = await hasHostPermission(hostUrl);
        if (!hasPermission) {
          // Request permission - this must be during a user gesture
          const granted = await requestHostPermission(hostUrl);
          if (!granted) {
            logger.log(`[RichTextInputArea] Permission denied by user for ${tab.url}`);
            menu.close();
            return;
          }
        }
      }
      addTab(tab);
      focusTextarea();
      menu.close();
    } catch (error) {
      logger.error('[RichTextInputArea] Error requesting permission:', error);
      menu.close();
    }
  };

  // Handle pasting images from clipboard
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        // Prevent image pasting if the current model does not support images
        e.preventDefault();
        if (!supportsImages) return;

        const file = item.getAsFile();
        if (file) {
          addImage(file, `pasted-image-${Date.now()}.${file.type.split('/')[1] || 'png'}`);
        }
        return;
      }
    }
  };

  const handleSend = () => {
    const trimmedValue = inputValue.trim();
    const hasContent = trimmedValue || images.length > 0 || tabs.length > 0 || pdfs.length > 0 || textFiles.length > 0;
    if (!hasContent || isLoading || !hasModel) return;

    // Indexed documents travel with an empty `content` and a `docId`; the text
    // lives in the vector store and is retrieved per question.
    const pdfPayloads: PdfAttachmentPayload[] = pdfs
      .filter(pdf => !pdf.extracting && !pdf.error && pdf.content !== undefined && pdf.pageCount !== undefined)
      .map(pdf => ({
        name: pdf.name,
        content: pdf.content!,
        pageCount: pdf.pageCount!,
        docId: pdf.docId,
      }));

    const textFilePayloads = textFiles
      .filter(f => !f.extracting && !f.error && f.content !== undefined && f.size !== undefined)
      .map(f => ({
        name: f.name,
        content: f.content!,
        size: f.size!,
      }));

    // Reconstruct content with @{id} format for backend compatibility
    let finalContent = trimmedValue;
    if (tabs.length > 0) {
      const tabReferences = tabs.map(tab => `@{${tab.id}}`).join(' ');
      finalContent = trimmedValue ? `${trimmedValue} ${tabReferences}` : tabReferences;
    }

    onSendMessage(finalContent, images.map(img => img.base64), pdfPayloads, textFilePayloads);
    setInputValue('');
    clearAfterSend();
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // IME composition (CJK input methods) should not trigger send on Enter
    if (e.key === 'Enter' && !e.shiftKey && !isLoading && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  const acceptAttribute = supportsImages
    ? `image/*,.pdf,application/pdf,${TEXT_FILE_ACCEPT}`
    : `.pdf,application/pdf,${TEXT_FILE_ACCEPT}`;

  return (
    <div className="w-full glass border-t border-border-primary px-4 py-4">
      <div className="max-w-4xl mx-auto">
        <div className="relative bg-surface-card rounded-2xl shadow-card hover:shadow-card-hover transition-all duration-200">

          <AttachmentChips attachments={attachments} ragStatuses={ragStatuses} onRemove={removeAttachment} />

          {installDialogOpen && pendingRagDocs.length > 0 && (
            <EmbedModelInstallDialog
              documentCount={pendingRagDocs.length}
              install={rag.install}
              onConfirm={rag.onStartInstall}
              onCancel={rag.install.status === 'installing'
                ? () => { rag.onCancelInstall(); dismissInstallDialog(); }
                : dismissInstallDialog}
            />
          )}

          <div className="flex items-end gap-2">
            <button
              ref={attachmentButtonRef}
              onClick={menu.open}
              disabled={!isConnected || !hasModel}
              className="ml-3 mb-3 p-2 rounded-xl
                         bg-transparent text-text-secondary
                         hover:bg-surface-hover hover:text-text-primary
                         disabled:opacity-30 disabled:cursor-not-allowed
                         transition-all duration-200"
              title="Add attachments"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
              </svg>
            </button>

            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={handleKeyPress}
              placeholder={hasModel ? "How can I help you today?" : "No model available..."}
              disabled={!hasModel}
              rows={1}
              className="relative w-full bg-transparent text-text-primary
                         placeholder:text-text-muted focus:outline-none resize-none
                         disabled:opacity-50 disabled:cursor-not-allowed
                         box-border z-10"
              style={{
                lineHeight: '1.5',
                fontSize: '15px',
                fontFamily: 'inherit',
                whiteSpace: 'pre-wrap',
                wordWrap: 'break-word',
                letterSpacing: 'normal',
                wordSpacing: 'normal',
                border: 'none',
                margin: '0',
                outline: 'none',
                padding: '16px',
                paddingLeft: '8px',
                paddingRight: '56px',
                minHeight: '24px',
                maxHeight: '200px',
              }}
            />

            <button
              onClick={isLoading ? onStopMessage : handleSend}
              disabled={!hasModel}
              className="absolute right-3 bottom-3 p-2 rounded-xl z-20
                         bg-surface-active text-text-on-active
                         hover:bg-accent-hover
                         disabled:opacity-30 disabled:hover:bg-surface-active disabled:cursor-not-allowed
                         transition-all duration-200
                         shadow-sm hover:shadow-md"
              title={isLoading ? "Stop generating" : "Send message"}
            >
              {isLoading ? (
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <rect x="6" y="6" width="12" height="12" rx="1" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M12 19V5M5 12l7-7 7 7"
                  />
                </svg>
              )}
            </button>
          </div>

          {menu.isOpen && (
            <AttachmentMenu
              tabs={menu.tabs}
              isLoading={menu.isLoading}
              position={menu.position}
              menuRef={attachmentMenuRef}
              supportsImages={supportsImages}
              onTabSelect={handleTabSelect}
              onPickFiles={() => {
                menu.close();
                fileInputRef.current?.click();
              }}
            />
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept={acceptAttribute}
            multiple
            onChange={handleFileSelect}
            className="hidden"
          />
        </div>

        {/* Footer hint */}
        <p className="text-xs text-text-secondary text-center mt-3">
          Ollama Chat can make mistakes. Consider checking important information.
        </p>
      </div>
    </div>
  );
};

export default RichTextInputArea;