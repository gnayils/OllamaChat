import { useEffect, useState } from 'react';
import type { TabInfo } from '../../types';
import { extractPdfPages, formatPagesForContext, isValidPdf } from '../../utils/pdfProcessor';
import { extractTextFileContent, isValidTextFile } from '../../utils/textFileProcessor';
import { assessExtraction } from '../../services/rag/capability';
import { routeExtractedDocument } from '../../services/rag/documentRoute';
import { useRagIndex } from '../../hooks/useRagIndex';
import { EMBED_MODEL } from '../../constants/rag';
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

      // The routing policy — stuff, index, or wait for the download — lives in
      // `services/rag/documentRoute`; this hook only applies its answer.
      const capability = assessExtraction({
        fileName: result.fileName,
        pageCount: result.pageCount,
        totalChars: result.totalChars,
        census: result.census,
        glyphLoss: result.glyphLoss,
      });
      const route = routeExtractedDocument(
        { file, pages: result.pages },
        capability,
        { hasEmbedModel: Boolean(rag.embedModel) }
      );

      if (route.kind === 'defer') {
        // No model yet: hold the document back and ask for the download.
        // Nothing is attached, so declining leaves the composer untouched.
        setAttachments(prev => prev.filter(att => att.id !== id));
        setPendingRagDocs(prev => [...prev, {
          docId: route.docId,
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
        content: route.kind === 'stuff' ? formatPagesForContext(result.pages) : '',
        pageCount: result.pageCount,
        docId: route.kind === 'index' ? route.docId : undefined,
      });

      if (route.kind === 'index') {
        startIndex({
          docId: route.docId,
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
      docId: doc.docId,
      timestamp: now,
    }));
    setAttachments(prev => [...prev, ...added]);

    for (const doc of pendingRagDocs) {
      startIndex({
        docId: doc.docId,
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