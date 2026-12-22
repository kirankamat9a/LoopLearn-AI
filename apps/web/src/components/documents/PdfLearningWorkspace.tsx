import type {
  DashboardTelemetry,
  DocumentAssistantAction,
  DocumentCitation,
  PdfIngestionJobStatus,
  PdfIngestionStage,
  RagChatMessageRecord,
  RagConversationRecord,
  RagDocumentRecord,
  TutorModeId,
} from '@looplearn/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BookOpen,
  Check,
  Clock,
  Eraser,
  FileCheck2,
  FileText,
  FileUp,
  Folder,
  HelpCircle,
  Layers,
  Lock,
  MessageSquarePlus,
  NotebookPen,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { validateClientPdfFile } from '../../lib/pdfExtractor';
import { RichMessageContent } from '../tutor/RichMessageContent';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { PdfCanvasViewer } from './PdfCanvasViewer';

interface PdfLearningWorkspaceProps {
  isAuthenticated: boolean;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onRefreshTelemetry?: () => void;
  onOpenDiagnostics: () => void;
}

type DocumentChatEntry = RagChatMessageRecord;

function toSafeText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.question === 'string') {
      const opts = Array.isArray(obj.options)
        ? `\n${obj.options.map((o, i) => `${i + 1}. ${String(o)}`).join('\n')}`
        : '';
      return `${obj.question}${opts}`;
    }
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return value == null ? '' : String(value);
}

const DEFAULT_FOLDERS = ['All Documents', 'Lectures', 'Textbooks', 'Study Guides', 'Exam Prep'];

const RAG_MODES: Array<{ id: TutorModeId; label: string }> = [
  { id: 'explain-simply', label: 'Explain Simply' },
  { id: 'deep-concept', label: 'Deep Concept' },
  { id: 'exam-prep', label: 'Exam Prep' },
  { id: 'step-by-step', label: 'Step-by-Step' },
  { id: 'programming-mentor', label: 'Code Mentor' },
  { id: 'socratic', label: 'Socratic' },
];

const PIPELINE_STEPS: Array<{ id: PdfIngestionStage; label: string }> = [
  { id: 'detecting', label: 'Detecting PDF type' },
  { id: 'extracting', label: 'Extracting text' },
  { id: 'ocr', label: 'OCR processing' },
  { id: 'chunking', label: 'Creating chunks' },
  { id: 'embedding', label: 'Generating embeddings' },
  { id: 'completed', label: 'Indexing completed' },
];

export function PdfLearningWorkspace({
  isAuthenticated,
  onUpdateTelemetry,
  onRefreshTelemetry,
  onOpenDiagnostics,
}: PdfLearningWorkspaceProps) {
  const navigate = useNavigate();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const reattachInputRef = useRef<HTMLInputElement>(null);

  const [documents, setDocuments] = useState<RagDocumentRecord[]>([]);
  const [localFiles, setLocalFiles] = useState<Record<string, File>>({});
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('All Documents');
  const [uploadFolder, setUploadFolder] = useState<string>('Lectures');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [highlightedCitation, setHighlightedCitation] = useState<{
    pageNumber: number;
    excerpt: string;
    fileName?: string;
  } | null>(null);

  const [activeJob, setActiveJob] = useState<PdfIngestionJobStatus | null>(null);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const uploadInProgress =
    activeJob !== null && activeJob.stage !== 'completed' && activeJob.stage !== 'failed';
  const [isDragging, setIsDragging] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<{
    message: string;
    hint?: string;
  } | null>(null);

  // Right-panel AI Document Tutor state (multi-doc + 6 modes + conversation history)
  const [tutorMode, setTutorMode] = useState<TutorModeId>('explain-simply');
  const [question, setQuestion] = useState('');
  const [selectedContext, setSelectedContext] = useState<string | null>(null);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [conversations, setConversations] = useState<RagConversationRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DocumentChatEntry[]>([]);

  async function loadVault(cancelledRef?: { cancelled: boolean }) {
    setLoadingDocs(true);
    setWorkspaceError(null);
    try {
      const [docRes, convRes] = await Promise.all([
        apiClient.listDocuments(),
        apiClient.listRagConversations().catch(() => ({ conversations: [] })),
      ]);
      if (cancelledRef?.cancelled) return;
      const safeDocs = Array.isArray(docRes?.documents) ? docRes.documents : [];
      const safeConvs = Array.isArray(convRes?.conversations) ? convRes.conversations : [];
      setDocuments(safeDocs);
      if (safeDocs.length > 0) {
        const firstId = safeDocs[0].documentId;
        setActiveDocId((prev) => prev ?? firstId);
        setSelectedDocIds((prev) => (prev.length > 0 ? prev : [firstId]));
      }
      setConversations(safeConvs);
      if (safeConvs.length > 0) {
        const latest = safeConvs[0];
        setActiveConversationId(latest.conversationId);
        setMessages(Array.isArray(latest.messages) ? (latest.messages as DocumentChatEntry[]) : []);
      }
    } catch (err) {
      if (cancelledRef?.cancelled) return;
      if (err instanceof ApiRequestError) {
        setWorkspaceError({ message: err.message, hint: err.hint });
      } else if (err instanceof Error) {
        setWorkspaceError({ message: err.message });
      } else {
        setWorkspaceError({ message: 'Unable to load your uploaded documents.' });
      }
    } finally {
      if (!cancelledRef?.cancelled) {
        setLoadingDocs(false);
      }
    }
  }

  useEffect(() => {
    if (!isAuthenticated) {
      setLoadingDocs(false);
      return;
    }
    const ref = { cancelled: false };
    void loadVault(ref);
    return () => {
      ref.cancelled = true;
    };
  }, [isAuthenticated]);

  const activeDoc = useMemo(
    () => documents.find((d) => d.documentId === activeDocId) ?? null,
    [activeDocId, documents],
  );

  const effectiveQueryDocIds = useMemo(() => {
    const valid = selectedDocIds.filter((id) => documents.some((d) => d.documentId === id));
    if (valid.length > 0) return valid;
    return activeDocId ? [activeDocId] : [];
  }, [activeDocId, documents, selectedDocIds]);

  const filteredDocuments = useMemo(() => {
    if (activeFolder === 'All Documents') return documents;
    return documents.filter((d) => d.folder === activeFolder);
  }, [activeFolder, documents]);

  const recentFiles = useMemo(() => documents.slice(0, 3), [documents]);

  const activeMessages = messages;

  function formatBytes(bytes?: number): string {
    if (!bytes || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function processPdfFile(file: File) {
    setWorkspaceError(null);
    setOcrNotice(null);

    try {
      await validateClientPdfFile(file);

      const initialJob: PdfIngestionJobStatus = {
        jobId: 'uploading',
        ownerUid: '',
        fileName: file.name,
        fileSize: file.size,
        stage: 'detecting',
        stageLabel: 'Detecting PDF type',
        detail: `Uploading "${file.name}" (${formatBytes(file.size)}) for detection and OCR check...`,
        progressPercent: 4,
        totalPages: 0,
        processedPages: 0,
        ocrPagesProcessed: 0,
        ocrPagesTotal: 0,
        chunksProcessed: 0,
        chunksTotal: 0,
        unreadablePages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setActiveJob(initialJob);

      const { job: startedJob } = await apiClient.uploadPdfAsync(file, {
        folder: uploadFolder,
        generateEmbeddings: true,
      });
      setActiveJob(startedJob);

      let currentJob = startedJob;
      let consecutivePollErrors = 0;
      const MAX_CONSECUTIVE_POLL_ERRORS = 10;

      while (currentJob.stage !== 'completed' && currentJob.stage !== 'failed') {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        try {
          const polled = await apiClient.getRagJobStatus(currentJob.jobId);
          consecutivePollErrors = 0;
          currentJob = polled.job;
          setActiveJob(currentJob);
        } catch (pollErr) {
          const isTransient =
            (pollErr instanceof ApiRequestError &&
              (pollErr.status === 408 || pollErr.status === 502 || pollErr.status === 503 || pollErr.status === 504)) ||
            pollErr instanceof TypeError;

          consecutivePollErrors += 1;
          if (!isTransient || consecutivePollErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
            throw pollErr;
          }

          setActiveJob((prev) =>
            prev
              ? {
                  ...prev,
                  detail: `Processing continues on server (reconnecting poll ${consecutivePollErrors}/${MAX_CONSECUTIVE_POLL_ERRORS})...`,
                }
              : prev,
          );
        }
      }

      if (currentJob.stage === 'failed') {
        setWorkspaceError({
          message: currentJob.error?.message ?? 'PDF processing failed.',
          hint: currentJob.error?.hint ?? 'Check that the PDF is uncorrupted and contains readable text or scanned pages.',
        });
        return;
      }

      const doc = currentJob.document;
      if (!doc) {
        setWorkspaceError({ message: 'Upload finished without document metadata.' });
        return;
      }

      setDocuments((prev) => [
        doc,
        ...prev.filter((existing) => existing.documentId !== doc.documentId),
      ]);
      setLocalFiles((prev) => ({ ...prev, [doc.documentId]: file }));
      setActiveDocId(doc.documentId);
      setSelectedDocIds((prev) => Array.from(new Set([doc.documentId, ...prev])));
      setCurrentPage(1);
      setHighlightedCitation(null);

      if (currentJob.unreadablePages.length > 0) {
        setOcrNotice(
          `OCR completed for "${doc.fileName ?? doc.title}", but ${currentJob.unreadablePages.length} page(s) could not be read (${currentJob.unreadablePages.slice(0, 10).join(', ')}${currentJob.unreadablePages.length > 10 ? ', ...' : ''}). AI Tutor will notify you if asked about those pages.`,
        );
      }

      setTimeout(() => {
        setActiveJob((prev) => (prev?.jobId === currentJob.jobId ? null : prev));
      }, 2800);

      onUpdateTelemetry((prev) => ({
        ...prev,
        recentActivities: [
          {
            id: `pdf-${Date.now()}`,
            type: 'document',
            title: `Indexed "${doc.title}" (${doc.pageCount} pages, ${doc.chunkCount} chunks${doc.ocrMetadata?.ocrPagesCount ? `, ${doc.ocrMetadata.ocrPagesCount} OCR` : ''})`,
            deltaLabel: doc.ocrMetadata?.ocrPagesCount ? 'OCR + RAG' : 'RAG Embedded',
            timestamp: 'Just now',
          },
          ...prev.recentActivities,
        ],
      }));
      onRefreshTelemetry?.();
    } catch (err) {
      setActiveJob(null);
      if (err instanceof ApiRequestError) {
        setWorkspaceError({ message: err.message, hint: err.hint });
      } else if (err instanceof Error) {
        setWorkspaceError({ message: err.message });
      } else {
        setWorkspaceError({ message: 'PDF ingestion failed.' });
      }
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void processPdfFile(file);
    }
    event.target.value = '';
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processPdfFile(file);
    }
  }

  function toggleSelectedDocument(docId: string) {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  }

  function handleCitationClick(citation: DocumentCitation) {
    if (citation.documentId && documents.some((d) => d.documentId === citation.documentId)) {
      setActiveDocId(citation.documentId);
    }
    setCurrentPage(citation.pageNumber);
    setHighlightedCitation({
      pageNumber: citation.pageNumber,
      excerpt: citation.excerpt,
      fileName: citation.fileName ?? citation.documentTitle,
    });
  }

  async function handleNewConversation() {
    setWorkspaceError(null);
    setMessages([]);
    setHighlightedCitation(null);
    try {
      const res = await apiClient.createRagConversation({
        documentIds: effectiveQueryDocIds,
      });
      setActiveConversationId(res.conversation.conversationId);
      setConversations((prev) => [res.conversation, ...prev]);
    } catch {
      setActiveConversationId(null);
    }
  }

  async function handleClearConversation() {
    setMessages([]);
    setHighlightedCitation(null);
    if (!activeConversationId) return;
    try {
      await apiClient.clearRagConversation(activeConversationId, true);
      setConversations((prev) =>
        prev.map((c) =>
          c.conversationId === activeConversationId ? { ...c, messages: [] } : c,
        ),
      );
    } catch {
      // Non-blocking
    }
  }

  async function handleAskQuestion(event: FormEvent | null, customQuestion?: string) {
    event?.preventDefault();
    const rawPrompt = customQuestion ?? question;
    if (effectiveQueryDocIds.length === 0 || !rawPrompt.trim() || assistantLoading) return;

    const q = rawPrompt.trim();
    const userEntry: DocumentChatEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: selectedContext ? `${q}\n\n> Excerpt: "${selectedContext}"` : q,
      mode: tutorMode,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const historySnapshot = messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userEntry]);
    if (!customQuestion) setQuestion('');
    setAssistantLoading(true);
    setWorkspaceError(null);

    try {
      const response = await apiClient.askDocument({
        documentId: activeDoc?.documentId ?? effectiveQueryDocIds[0],
        documentIds: effectiveQueryDocIds,
        question: q,
        mode: tutorMode,
        history: historySnapshot,
        conversationId: activeConversationId ?? undefined,
        selectedText: selectedContext ?? undefined,
        currentPage,
      });
      setSelectedContext(null);

      if (response.conversationId) {
        setActiveConversationId(response.conversationId);
      }

      const aiEntry: DocumentChatEntry = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: response.answer,
        mode: response.mode ?? tutorMode,
        sufficientInformation: response.sufficientInformation,
        citations: response.citations,
        followUpQuestions: response.followUpQuestions,
        retrievalMethod: response.retrievalMethod,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, aiEntry]);
      void apiClient
        .listRagConversations()
        .then((res) => setConversations(res.conversations))
        .catch(() => {});
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setWorkspaceError({ message: err.message, hint: err.hint });
      } else {
        setWorkspaceError({ message: 'Failed to query document assistant.' });
      }
    } finally {
      setAssistantLoading(false);
    }
  }

  async function handleQuickAction(action: DocumentAssistantAction, label: string) {
    if (!activeDoc || assistantLoading) return;

    const userEntry: DocumentChatEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: `${label} for "${activeDoc.fileName ?? activeDoc.title}"`,
      mode: tutorMode,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userEntry]);

    setAssistantLoading(true);
    setWorkspaceError(null);

    try {
      const response = await apiClient.runDocumentAction({
        documentId: activeDoc.documentId,
        action,
        mode: tutorMode,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: response.answer,
          mode: tutorMode,
          sufficientInformation: response.sufficientInformation,
          citations: response.citations,
          followUpQuestions: response.followUpQuestions,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setWorkspaceError({ message: err.message, hint: err.hint });
      } else {
        setWorkspaceError({ message: 'Failed to run document action.' });
      }
    } finally {
      setAssistantLoading(false);
    }
  }

  async function handleDeleteDoc(docId: string) {
    try {
      await apiClient.deleteDocument(docId);
      setDocuments((prev) => prev.filter((d) => d.documentId !== docId));
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
      if (activeDocId === docId) {
        setActiveDocId(null);
      }
      onRefreshTelemetry?.();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setWorkspaceError({ message: err.message, hint: err.hint });
      }
    }
  }

  // Strictly enforce authenticated access to private RAG documents
  if (!isAuthenticated) {
    return (
      <GlassCard elevated className="mx-auto max-w-2xl p-8 text-center sm:p-12">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D96846]/45 bg-[#D96846]/15 text-[#D96846]">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-[#2F3020] sm:text-3xl">
          Private PDF Intelligence Vault
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#636553]">
          Uploaded PDFs, semantic chunks, and vector embeddings are strictly isolated per student
          account via Firebase Authentication. Sign in to upload documents, highlight text, and
          query your private RAG index.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <NeonButton onClick={() => navigate('/login')}>Sign In to Unlock Vault</NeonButton>
          <NeonButton variant="secondary" onClick={() => navigate('/register')}>
            Create Student Account
          </NeonButton>
        </div>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-4">
      {workspaceError && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-[#D96846]/45 bg-[#D96846]/12 p-4 text-xs text-[#B94A2A]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B94A2A]" />
            <div>
              <p className="font-semibold">{workspaceError.message}</p>
              {workspaceError.hint && (
                <p className="mt-1 text-[#B94A2A]">{workspaceError.hint}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenDiagnostics}
            className="shrink-0 font-mono underline cursor-pointer"
          >
            System Readiness →
          </button>
        </div>
      )}

      {ocrNotice && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-[#D96846]/35 bg-[#D96846]/10 p-3.5 text-xs text-[#2F3020]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D96846]" />
            <p>{ocrNotice}</p>
          </div>
          <button
            type="button"
            onClick={() => setOcrNotice(null)}
            className="shrink-0 font-mono text-[11px] text-[#D96846] hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3-PANEL DOCUMENT INTELLIGENCE WORKSPACE */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT PANEL: Upload, Folders, Uploaded Documents, Recent Files */}
        <GlassCard className="flex flex-col gap-5 p-4 xl:col-span-3">
          {/* Upload Dropzone & Folder Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border border-dashed p-4 text-center transition-all ${
              isDragging
                ? 'border-[#D96846] bg-[#D96846]/12'
                : 'border-[#D96846]/40 bg-[#F7F5F1]/75'
            }`}
          >
            <input
              ref={uploadInputRef}
              type="file"
              accept="application/pdf"
              onChange={handleFileInputChange}
              className="hidden"
            />
            <input
              ref={reattachInputRef}
              type="file"
              accept="application/pdf"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && activeDocId) {
                  setLocalFiles((prev) => ({ ...prev, [activeDocId]: file }));
                }
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="mb-3 flex items-center justify-between gap-2 text-left">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Target Folder
              </span>
              <select
                value={uploadFolder}
                onChange={(e) => setUploadFolder(e.target.value)}
                aria-label="Target folder for PDF upload"
                className="rounded-lg border border-[#E5E0D8] bg-[#FFFFFF]/85 px-2 py-1 text-[11px] text-[#2F3020] focus:border-[#D96846] focus:outline-none"
              >
                {DEFAULT_FOLDERS.filter((f) => f !== 'All Documents').map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div className="mb-3 rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3 py-3">
              <p className="font-display text-xs font-medium text-[#2F3020]">
                {isDragging ? 'Drop PDF to extract & chunk' : 'Drag & drop PDF here'}
              </p>
              <p className="mt-1 font-mono text-[10px] text-[#636553]">
                or browse files · PDF up to 25 MB
              </p>
            </div>

            <NeonButton
              className="w-full"
              size="sm"
              disabled={uploadInProgress}
              onClick={() => uploadInputRef.current?.click()}
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>{uploadInProgress ? `${activeJob?.stageLabel ?? 'Processing'}...` : 'Browse & Upload PDF'}</span>
            </NeonButton>

            <AnimatePresence>
              {activeJob && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className={`mt-3 rounded-xl border p-3 text-left text-[11px] ${
                    activeJob.stage === 'failed'
                      ? 'border-rose-500/40 bg-rose-500/10 text-[#B91C1C]'
                      : 'border-[#D96846]/35 bg-[#D96846]/10 text-[#D96846]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2 text-[10px] text-[#2F3020]">
                    <span className="truncate font-medium">{activeJob.fileName}</span>
                    <span className="shrink-0 font-mono text-[#636553]">
                      {formatBytes(activeJob.fileSize)}
                      {activeJob.totalPages > 0 ? ` · ${activeJob.totalPages}p` : ''}
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#FFFFFF]/85">
                    <motion.div
                      initial={{ width: '0%' }}
                      animate={{ width: `${activeJob.progressPercent}%` }}
                      transition={{ duration: 0.3, ease: 'easeOut' }}
                      className={`h-full rounded-full ${
                        activeJob.stage === 'failed'
                          ? 'bg-rose-400'
                          : 'bg-gradient-to-r from-[#D96846] via-[#596235] to-[#D96846]'
                      }`}
                    />
                  </div>

                  <div className="mt-2.5 space-y-1">
                    {PIPELINE_STEPS.map((step, idx) => {
                      const activeIdx = PIPELINE_STEPS.findIndex((s) => s.id === activeJob.stage);
                      const skippedOcr =
                        step.id === 'ocr' &&
                        activeJob.pdfType === 'text' &&
                        activeIdx > 2;
                      const isDone =
                        activeJob.stage === 'completed'
                          ? true
                          : activeJob.stage !== 'failed' && activeIdx > idx;
                      const isCurrent = activeJob.stage === step.id;

                      if (skippedOcr) return null;

                      return (
                        <div
                          key={step.id}
                          className={`flex items-center justify-between font-mono text-[10px] ${
                            isCurrent
                              ? 'text-[#2F3020] font-semibold'
                              : isDone
                                ? 'text-[#596235]/90'
                                : 'text-[#636553]/65'
                          }`}
                        >
                          <span>
                            {isDone ? '✓ ' : isCurrent ? '● ' : '○ '}
                            {step.label}
                          </span>
                          {isCurrent && step.id === 'ocr' && activeJob.ocrPagesTotal > 0 && (
                            <span className="text-[#D96846]">
                              {activeJob.ocrPagesProcessed}/{activeJob.ocrPagesTotal}p
                            </span>
                          )}
                          {isCurrent && step.id === 'embedding' && activeJob.chunksTotal > 0 && (
                            <span className="text-[#D96846]">
                              {activeJob.chunksProcessed}/{activeJob.chunksTotal}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    {activeJob.stage === 'failed' && (
                      <p className="mt-1 font-mono text-[10px] text-[#B91C1C]">
                        ✕ {activeJob.stageLabel}
                      </p>
                    )}
                  </div>

                  <p className="mt-2 border-t border-[#E5E0D8] pt-1.5 font-mono text-[10px] leading-relaxed text-[#D96846]">
                    {activeJob.detail}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Document Folders */}
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
              Document Folders
            </p>
            <div className="mt-2 space-y-1">
              {DEFAULT_FOLDERS.map((folder) => {
                const count =
                  folder === 'All Documents'
                    ? documents.length
                    : documents.filter((d) => d.folder === folder).length;
                const active = activeFolder === folder;
                return (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => setActiveFolder(folder)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#D96846]/15 text-[#2F3020] font-semibold border border-[#D96846]/45'
                        : 'text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Folder className="h-3.5 w-3.5 text-[#D96846]" />
                      <span>{folder}</span>
                    </span>
                    <span className="font-mono text-[10px]">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Uploaded Documents (with multi-PDF RAG selection) */}
          <div className="flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Uploaded Documents
              </p>
              {documents.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDocIds((prev) =>
                      prev.length === documents.length
                        ? activeDocId
                          ? [activeDocId]
                          : []
                        : documents.map((d) => d.documentId),
                    )
                  }
                  className="font-mono text-[10px] text-[#D96846] hover:underline cursor-pointer"
                >
                  {selectedDocIds.length === documents.length
                    ? 'Single Focus'
                    : `Select All (${documents.length})`}
                </button>
              )}
            </div>
            <div className="mt-2 space-y-2">
              {loadingDocs ? (
                <p className="text-xs text-[#636553]">Loading your vault...</p>
              ) : workspaceError && documents.length === 0 ? (
                <div className="rounded-xl border border-[#D96846]/45 bg-[#D96846]/10 p-3 text-xs text-[#B94A2A]">
                  <p>{workspaceError.message}</p>
                  <button
                    type="button"
                    onClick={() => void loadVault()}
                    className="mt-2 rounded-lg bg-[#D96846] px-3 py-1 font-mono text-[11px] font-medium text-white hover:bg-[#C75938] cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredDocuments.length === 0 ? (
                <p className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-xs text-[#636553]">
                  {documents.length === 0
                    ? 'No documents uploaded yet.'
                    : 'No PDFs in this folder yet. Upload a lecture or textbook PDF above.'}
                </p>
              ) : (
                filteredDocuments.map((doc) => {
                  const isViewing = doc.documentId === activeDocId;
                  const isCheckedForRag = selectedDocIds.includes(doc.documentId);
                  return (
                    <div
                      key={doc.documentId}
                      className={`group flex items-start justify-between gap-2 rounded-xl border p-3 transition-all ${
                        isViewing
                          ? 'border-[#D96846]/60 bg-[#D96846]/10'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/45'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSelectedDocument(doc.documentId)}
                        aria-label={`Include ${doc.fileName ?? doc.title} in AI RAG query`}
                        title="Include in multi-document AI search"
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
                          isCheckedForRag
                            ? 'border-[#D96846] bg-[#D96846] text-white'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-transparent hover:border-[#D96846]'
                        }`}
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveDocId(doc.documentId);
                          setCurrentPage(1);
                          setHighlightedCitation(null);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate font-display text-xs font-semibold text-[#2F3020]">
                            {doc.fileName ?? doc.title}
                          </p>
                          <span
                            className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                              doc.processingStatus === 'ocr_required'
                                ? 'border-[#D96846]/45 bg-[#D96846]/12 text-[#B94A2A]'
                                : doc.processingStatus === 'failed'
                                  ? 'border-rose-500/40 bg-rose-500/10 text-[#B91C1C]'
                                  : doc.ocrMetadata && doc.ocrMetadata.ocrPagesCount > 0
                                    ? 'border-[#D96846]/50 bg-[#D96846]/15 text-[#D96846]'
                                    : 'border-[#D96846]/35 bg-[#D96846]/10 text-[#D96846]'
                            }`}
                          >
                            {doc.processingStatus === 'ocr_required'
                              ? 'OCR Needed'
                              : doc.ocrMetadata && doc.ocrMetadata.ocrPagesCount > 0
                                ? doc.ocrMetadata.extractionMode === 'mixed'
                                  ? 'Mixed OCR'
                                  : 'OCR Ready'
                                : 'Ready'}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[10px] text-[#636553]">
                          {doc.fileSize ? `${formatBytes(doc.fileSize)} · ` : ''}
                          {doc.pageCount}p · {doc.chunkCount} chunks
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteDoc(doc.documentId)}
                        aria-label={`Delete ${doc.title}`}
                        className="rounded-md p-1 text-[#636553] opacity-70 hover:text-[#B91C1C] hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Recent Files */}
          {recentFiles.length > 0 && (
            <div className="border-t border-[#E5E0D8] pt-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                <Clock className="h-3 w-3 text-[#D96846]" />
                <span>Recent Files</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {recentFiles.map((rf) => (
                  <button
                    key={rf.documentId}
                    type="button"
                    onClick={() => {
                      setActiveDocId(rf.documentId);
                      setCurrentPage(1);
                    }}
                    className="max-w-full truncate rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-1 text-[11px] text-[#636553] hover:border-[#D96846]/45 hover:text-[#2F3020] cursor-pointer"
                  >
                    {rf.title}
                  </button>
                ))}
              </div>
            </div>
          )}
        </GlassCard>

        {/* CENTER PANEL: Interactive PDF.js Viewer */}
        <div className="min-h-[680px] xl:col-span-5">
          {activeDoc ? (
            <PdfCanvasViewer
              file={localFiles[activeDoc.documentId] ?? null}
              documentTitle={activeDoc.fileName ?? activeDoc.title}
              totalPages={activeDoc.pageCount}
              currentPage={currentPage}
              highlightedCitation={highlightedCitation}
              onClearHighlight={() => setHighlightedCitation(null)}
              onPageChange={setCurrentPage}
              onAskAboutSelection={(text) => {
                setSelectedContext(text);
                setQuestion(`Explain this excerpt from page ${currentPage} in detail.`);
              }}
              onReattachFileClick={() => reattachInputRef.current?.click()}
            />
          ) : (
            <GlassCard className="flex h-full min-h-[560px] flex-col items-center justify-center p-8 text-center">
              <FileText className="h-12 w-12 text-[#D96846]" />
              <h2 className="mt-4 font-display text-xl font-bold text-[#2F3020]">
                Select or Upload a PDF Document
              </h2>
              <p className="mt-2 max-w-sm text-sm text-[#636553]">
                Upload a PDF to inspect pages with highlighted text selection, extract overlapping RAG
                chunks, and ask citation-verified questions.
              </p>
              <NeonButton className="mt-6" onClick={() => uploadInputRef.current?.click()}>
                <FileUp className="h-4 w-4" />
                <span>Upload Your First PDF</span>
              </NeonButton>
            </GlassCard>
          )}
        </div>

        {/* RIGHT PANEL: Glass AI Document Assistant */}
        <GlassCard elevated className="flex min-h-[680px] flex-col justify-between p-4 xl:col-span-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D8] pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#D96846]" />
                <div>
                  <h2 className="font-display text-base font-bold text-[#2F3020]">
                    AI Document Tutor
                  </h2>
                  <p className="font-mono text-[10px] text-[#636553]">
                    {effectiveQueryDocIds.length} PDF{effectiveQueryDocIds.length === 1 ? '' : 's'} active
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleNewConversation()}
                  title="Start New Conversation"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D96846]/40 bg-[#D96846]/15 px-2 py-1 font-mono text-[10px] text-white hover:border-[#D96846]/50 cursor-pointer"
                >
                  <MessageSquarePlus className="h-3 w-3 text-[#D96846]" />
                  <span>New</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearConversation()}
                  disabled={activeMessages.length === 0}
                  title="Clear Current Chat"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2 py-1 font-mono text-[10px] text-[#636553] hover:text-[#2F3020] disabled:opacity-40 cursor-pointer"
                >
                  <Eraser className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Saved Conversation Selector */}
            {conversations.length > 0 && (
              <div className="mt-2.5 flex items-center gap-2">
                <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Thread
                </span>
                <select
                  value={activeConversationId ?? ''}
                  onChange={(e) => {
                    const found = conversations.find((c) => c.conversationId === e.target.value);
                    if (found) {
                      setActiveConversationId(found.conversationId);
                      setMessages(found.messages);
                      if (found.documentIds.length > 0) {
                        setSelectedDocIds(found.documentIds);
                      }
                    }
                  }}
                  aria-label="Select RAG conversation thread"
                  className="min-w-0 flex-1 truncate rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2 py-1 font-mono text-[10px] text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                >
                  {conversations.map((conv) => (
                    <option key={conv.conversationId} value={conv.conversationId}>
                      {conv.title} ({conv.messages.length} msgs)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 6 Advanced Learning Modes */}
            <div className="mt-2.5">
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Learning Mode
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {RAG_MODES.map((m) => {
                  const active = tutorMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setTutorMode(m.id)}
                      className={`truncate rounded-lg border px-2 py-1 font-mono text-[10px] transition-all cursor-pointer ${
                        active
                          ? 'border-[#D96846]/60 bg-gradient-to-r from-[#D96846]/30 to-[#596235]/20 text-white'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/40 hover:text-[#2F3020]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* One-Click Grounded Document Actions */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!activeDoc || assistantLoading}
                onClick={() => void handleQuickAction('summarize', 'Summarize document')}
                className="flex items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] transition-colors hover:border-[#D96846]/50 disabled:opacity-45 cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Summarize</span>
              </button>

              <button
                type="button"
                disabled={!activeDoc || assistantLoading}
                onClick={() => void handleQuickAction('notes', 'Generate study notes')}
                className="flex items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] transition-colors hover:border-[#D96846]/50 disabled:opacity-45 cursor-pointer"
              >
                <NotebookPen className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Generate Notes</span>
              </button>

              <button
                type="button"
                disabled={!activeDoc || assistantLoading}
                onClick={() => void handleQuickAction('concepts', 'Extract key concepts')}
                className="flex items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] transition-colors hover:border-[#D96846]/50 disabled:opacity-45 cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Extract Concepts</span>
              </button>

              <button
                type="button"
                disabled={!activeDoc || assistantLoading}
                onClick={() => void handleQuickAction('quiz', 'Generate quiz')}
                className="flex items-center gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#2F3020] transition-colors hover:border-[#D96846]/50 disabled:opacity-45 cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Generate Quiz</span>
              </button>
            </div>
          </div>

          {/* Grounded Conversation Thread */}
          <div className="my-4 flex-1 space-y-3 overflow-y-auto pr-1">
            {activeMessages.length === 0 ? (
              <div className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4 text-xs leading-relaxed text-[#636553]">
                <p className="font-semibold text-[#2F3020]">Citation-Verified RAG Ready</p>
                <p className="mt-1">
                  Ask any question about the selected PDF or highlight text directly on a page.
                  Every answer includes clickable page citations—and honestly informs you if the
                  document lacks sufficient evidence.
                </p>
              </div>
            ) : (
              activeMessages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                  className={`rounded-2xl p-3.5 text-xs ${
                    msg.role === 'user'
                      ? 'ml-6 border border-[#D96846]/45 bg-[#D96846]/12 text-[#2F3020]'
                      : 'mr-2 border border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#2F3020]'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{toSafeText(msg.content)}</p>
                  ) : (
                    <>
                      {msg.sufficientInformation === false && (
                        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#D96846]/45 bg-[#D96846]/12 px-2.5 py-0.5 font-mono text-[10px] text-[#B94A2A]">
                          <AlertCircle className="h-3 w-3" />
                          <span>Insufficient Document Evidence</span>
                        </div>
                      )}

                      <RichMessageContent content={toSafeText(msg.content)} />

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 border-t border-[#E5E0D8] pt-2.5">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                            Source Citations (Click to Jump to Page)
                          </p>
                          <div className="mt-2 space-y-1.5">
                            {msg.citations.map((cit, idx) => (
                              <button
                                key={`${cit.documentId ?? 'doc'}-${cit.pageNumber}-${idx}`}
                                type="button"
                                onClick={() => handleCitationClick(cit)}
                                className="w-full rounded-xl border border-[#D96846]/35 bg-[#D96846]/10 p-2 text-left transition-colors hover:border-[#D96846]/70 hover:bg-[#D96846]/15 cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#D96846]">
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <FileCheck2 className="h-3 w-3 shrink-0" />
                                    <span className="truncate">
                                      {cit.fileName ?? cit.documentTitle ?? activeDoc?.fileName ?? 'Document'} · Page{' '}
                                      {cit.pageNumber}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[#636553]">
                                    {Math.round(cit.score * 100)}%
                                  </span>
                                </div>
                                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#636553]">
                                  “{cit.excerpt}”
                                </p>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {msg.followUpQuestions && msg.followUpQuestions.length > 0 && (
                        <div className="mt-3 border-t border-[#E5E0D8] pt-2">
                          <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                            Follow-up Questions
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {msg.followUpQuestions.map((fq, idx) => {
                              const fqText = toSafeText(fq);
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={assistantLoading}
                                  onClick={() => void handleAskQuestion(null, fqText)}
                                  className="rounded-lg border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-1 text-left text-[10px] text-[#D96846] hover:border-[#D96846]/50 hover:text-[#2F3020] disabled:opacity-45 cursor-pointer"
                                >
                                  {fqText}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </motion.div>
              ))
            )}

            {assistantLoading && (
              <motion.div
                initial={{ opacity: 0.5 }}
                animate={{ opacity: [0.55, 1, 0.55] }}
                transition={{ duration: 1.4, repeat: Infinity }}
                className="flex items-center gap-2 rounded-2xl border border-[#D96846]/35 bg-gradient-to-r from-[#D96846]/15 to-[#D96846]/10 p-3.5 font-mono text-xs text-[#D96846]"
              >
                <Sparkles className="h-3.5 w-3.5 animate-spin" />
                <span>Retrieving 768-dim document passages & grounding response...</span>
              </motion.div>
            )}
          </div>

          {/* Ask Form */}
          <form onSubmit={(e) => void handleAskQuestion(e)} className="space-y-2 border-t border-[#E5E0D8] pt-3">
            {selectedContext && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D96846]/40 bg-[#D96846]/12 px-3 py-1.5 text-[11px] text-[#2F3020]">
                <span className="truncate">Context: “{selectedContext}”</span>
                <button
                  type="button"
                  onClick={() => setSelectedContext(null)}
                  className="text-[#636553] hover:text-[#2F3020] cursor-pointer"
                >
                  ×
                </button>
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                disabled={effectiveQueryDocIds.length === 0 || assistantLoading}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={
                  effectiveQueryDocIds.length > 1
                    ? `Ask across ${effectiveQueryDocIds.length} selected PDFs...`
                    : activeDoc
                      ? `Ask about ${activeDoc.fileName ?? activeDoc.title}...`
                      : 'Upload or select a PDF first...'
                }
                className="flex-1 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-xs text-[#2F3020] placeholder:text-[#636553]/60 focus:border-[#D96846] focus:outline-none disabled:opacity-50"
              />
              <NeonButton
                type="submit"
                size="sm"
                disabled={effectiveQueryDocIds.length === 0 || !question.trim() || assistantLoading}
              >
                <Send className="h-3.5 w-3.5" />
              </NeonButton>
            </div>
          </form>
        </GlassCard>
      </div>
    </div>
  );
}
