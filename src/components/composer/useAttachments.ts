import { useEffect, useState } from 'react';
import type { TabInfo } from '../../shared/messaging';
import { extractPdfPages, formatPagesForContext, isValidPdf } from '../../utils/pdfProcessor';
import { extractTextFileContent, isValidTextFile } from '../../utils/textFileProcessor';
import { makeDocId } from '../../utils/rag/chunker';
import { contextWeight } from '../../utils/rag/cjk';
import { assessExtraction } from '../../services/rag/capability';
import { useRagIndex } from '../../hooks/useRagIndex';
import { EMBED_MODEL, RAG_THRESHOLD_CHARS } from '../../constants/rag';
import { logger } from '../../utils/logger';
import type { RagAttachmentState } from '../../types';
import type {
  Attachment,
  ImageAttachment,
  PdfAttachment,
  PendingRagDoc,
  RagComposerProps,
  TextFileAttachment,
} from './types';

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

export interface UseAttachmentsReturn {
  attachments: Attachment[];
  images: ImageAttachment[];
  pdfs: PdfAttachment[];
  textFiles: TextFileAttachment[];
  tabs: TabInfo[];
  ragStatuses: Record<string, RagAttachmentState>;
  pendingRagDocs: PendingRagDoc[];
  installDialogOpen: boolean;
  addFiles: (files: FileList) => Promise<void>;
  addImage: (file: File, name?: string) => void;
  addTab: (tab: TabInfo) => void;
  removeAttachment: (id: string) => void;
  clearAfterSend: () => void;
  dismissInstallDialog: () => void;
}

export function useAttachments(supportsImages: boolean, rag: RagComposerProps): UseAttachmentsReturn {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [pendingRagDocs, setPendingRagDocs] = useState<PendingRagDoc[]>([]);
  const [installDialogOpen, setInstallDialogOpen] = useState(false);

  const { statuses: ragStatuses, startIndex, cancelIndex } = useRagIndex(rag.embedModel, rag.hostUrl);

  const images = attachments.filter((att): att is ImageAttachment => att.type === 'image');
  const pdfs = attachments.filter((att): att is PdfAttachment => att.type === 'pdf');
  const textFiles = attachments.filter((att): att is TextFileAttachment => att.type === 'textFile');
  const tabs = attachments.flatMap(att => att.type === 'tab' ? [att.tab] : []);

  const patchAttachment = <T extends Attachment>(id: string, patch: Partial<T>) => {
    setAttachments(prev => prev.map(att => att.id === id ? { ...att, ...patch } as Attachment : att));
  };

  // Clear attached images when switching to a model that doesn't support images
  useEffect(() => {
    if (!supportsImages) {
      setAttachments(prev => prev.some(att => att.type === 'image') ? prev.filter(att => att.type !== 'image') : prev);
    }
  }, [supportsImages]);

  const addImage = (file: File, name: string = file.name) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      const base64Data = base64.split(',')[1];
      setAttachments(prev => [...prev, {
        id: newId('image'),
        type: 'image',
        name,
        base64: base64Data,
        timestamp: Date.now(),
      }]);
    };
    reader.readAsDataURL(file);
  };

  const addPdf = async (file: File) => {
    const id = newId('pdf');
    setAttachments(prev => [...prev, {
      id,
      type: 'pdf',
      name: file.name,
      file,
      extracting: true,
      timestamp: Date.now(),
    }]);

    try {
      const result = await extractPdfPages(file);

      if (result.error) {
        patchAttachment<PdfAttachment>(id, { extracting: false, error: result.error });
        return;
      }

      // Small documents go into the prompt whole, which is strictly more
      // accurate than top-k retrieval. Large ones are searched instead:
      // stuffing them either truncates or pushes the question out of the
      // model's context window.
      //
      // A document whose text was dropped on the way out of the PDF goes to
      // the index path whatever its size, because an empty index with a
      // recorded reason beats 3,000 characters of Latin scaffolding handed
      // to the model as if it were the book.
      const capability = assessExtraction({
        fileName: result.fileName,
        pageCount: result.pageCount,
        totalChars: result.totalChars,
        census: result.census,
        glyphLoss: result.glyphLoss,
      });
      // Weighted, because the threshold is a token ceiling wearing a character
      // count: a 20,000-character Chinese book is nothing like 5,000 tokens and
      // stuffing it is the failure this branch exists to prevent.
      const weightedChars = result.pages.reduce((sum, page) => sum + contextWeight(page.text), 0);
      const useRag = capability?.blocking === true || weightedChars > RAG_THRESHOLD_CHARS;
      const content = useRag ? '' : formatPagesForContext(result.pages);
      const docId = useRag ? makeDocId(file) : undefined;

      if (useRag && !capability?.blocking && !rag.embedModel) {
        // No model yet: hold the document back and ask for the download.
        // Nothing is attached, so declining leaves the composer untouched.
        setAttachments(prev => prev.filter(att => att.id !== id));
        setPendingRagDocs(prev => [...prev, {
          file,
          pages: result.pages,
          totalChars: result.totalChars,
          pageCount: result.pageCount,
          census: result.census,
          glyphLoss: result.glyphLoss,
        }]);
        setInstallDialogOpen(true);
        return;
      }

      patchAttachment<PdfAttachment>(id, {
        extracting: false,
        error: undefined,
        content,
        pageCount: result.pageCount,
        docId,
      });

      if (docId) {
        startIndex({
          docId,
          file,
          pages: result.pages,
          totalChars: result.totalChars,
          pageCount: result.pageCount,
          census: result.census,
          glyphLoss: result.glyphLoss,
          embedModel: EMBED_MODEL,
        });
        if (result.emptyPageCount > 0) {
          logger.warn('[useAttachments]', file.name, 'had', result.emptyPageCount, 'pages with no text layer');
        }
      }
    } catch (error) {
      logger.error('[useAttachments] PDF extraction failed:', error);
      patchAttachment<PdfAttachment>(id, { extracting: false, error: 'Failed to extract PDF content' });
    }
  };

  const addTextFile = async (file: File) => {
    const id = newId('textfile');
    setAttachments(prev => [...prev, {
      id,
      type: 'textFile',
      name: file.name,
      file,
      extracting: true,
      timestamp: Date.now(),
    }]);

    try {
      const result = await extractTextFileContent(file);
      patchAttachment<TextFileAttachment>(id, result.error
        ? { extracting: false, error: result.error }
        : { extracting: false, error: undefined, content: result.content, size: result.fileSize });
    } catch (error) {
      logger.error('[useAttachments] Text file extraction failed:', error);
      patchAttachment<TextFileAttachment>(id, { extracting: false, error: 'Failed to extract file content' });
    }
  };

  const addFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      if (file.type.startsWith('image/')) {
        addImage(file);
      } else if (isValidPdf(file)) {
        await addPdf(file);
      } else if (isValidTextFile(file)) {
        await addTextFile(file);
      }
    }
  };

  const addTab = (tab: TabInfo) => {
    setAttachments(prev => {
      if (prev.some(att => att.type === 'tab' && att.tab.id === tab.id)) return prev;
      return [...prev, {
        id: newId('tab'),
        type: 'tab',
        tab,
        timestamp: Date.now(),
      }];
    });
  };

  const removeAttachment = (id: string) => {
    const target = attachments.find(att => att.id === id);
    // The same file can be attached twice and shares one index; only drop it
    // when no other chip still needs it.
    if (target?.type === 'pdf' && target.docId && !pdfs.some(pdf => pdf.id !== id && pdf.docId === target.docId)) {
      cancelIndex(target.docId);
    }
    setAttachments(prev => prev.filter(att => att.id !== id));
  };

  // Indexed documents stay attached: their text never enters the conversation,
  // so the index and its docId must survive for follow-up questions. Everything
  // else is one-shot and cleared.
  const clearAfterSend = () => {
    setAttachments(prev => prev.filter(att => att.type === 'pdf' && att.docId));
  };

  const dismissInstallDialog = () => {
    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  };

  // The download finished: attach the deferred documents and start indexing.
  useEffect(() => {
    if (rag.install.status !== 'installed' || pendingRagDocs.length === 0) return;

    const now = Date.now();
    const added: Attachment[] = pendingRagDocs.map(doc => ({
      id: newId('pdf'),
      type: 'pdf',
      name: doc.file.name,
      file: doc.file,
      extracting: false,
      content: '',
      pageCount: doc.pageCount,
      docId: makeDocId(doc.file),
      timestamp: now,
    }));
    setAttachments(prev => [...prev, ...added]);

    for (const doc of pendingRagDocs) {
      startIndex({
        docId: makeDocId(doc.file),
        file: doc.file,
        pages: doc.pages,
        totalChars: doc.totalChars,
        pageCount: doc.pageCount,
        census: doc.census,
        glyphLoss: doc.glyphLoss,
        embedModel: EMBED_MODEL,
      });
    }

    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  }, [rag.install.status, pendingRagDocs, startIndex]);

  // The download failed: its message is surfaced in the App warning banner, so
  // the dialog closes and the deferred documents are discarded — the user
  // re-attaches the PDF to try again.
  useEffect(() => {
    if (rag.install.status !== 'error') return;
    setPendingRagDocs([]);
    setInstallDialogOpen(false);
  }, [rag.install.status]);

  return {
    attachments,
    images,
    pdfs,
    textFiles,
    tabs,
    ragStatuses,
    pendingRagDocs,
    installDialogOpen,
    addFiles,
    addImage,
    addTab,
    removeAttachment,
    clearAfterSend,
    dismissInstallDialog,
  };
}