import type {
  DashboardSectionId,
  DashboardTelemetry,
  NoteFormatId,
  RagDocumentRecord,
  StudentProfileDocument,
  StudyNoteDocument,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Bold,
  BookOpen,
  Calculator,
  CheckCircle2,
  Code,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Heading2,
  Heading3,
  Italic,
  Layers,
  List,
  NotebookPen,
  PenLine,
  Plus,
  RefreshCw,
  Save,
  Sigma,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { exportNoteAsPdf } from '../../lib/notePdfExport';
import { deleteStudyNote, loadSavedNotes, saveStudyNote } from '../../lib/notesService';
import { deriveStudentSubjects } from '../../lib/studentSubjects';
import { RichMessageContent } from '../tutor/RichMessageContent';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { SubjectPickerBar } from '../ui/SubjectPickerBar';

interface NotesStudioWorkspaceProps {
  uid?: string;
  isAuthenticated: boolean;
  profile?: StudentProfileDocument | null;
  focusTopic?: string | null;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onOpenDiagnostics: () => void;
  onSelectSection?: (section: DashboardSectionId, topic?: string) => void;
}

const NOTE_FORMATS: Array<{ id: NoteFormatId; label: string; hint: string }> = [
  { id: 'short-revision', label: 'Quick Revision Notes', hint: 'Rapid high-yield recap' },
  { id: 'detailed', label: 'Detailed Study Notes', hint: 'Deep mechanisms & examples' },
  { id: 'vtu-exam', label: 'VTU Exam-Oriented Notes', hint: '2m/10m Qs, diagrams, algos' },
  { id: 'definitions', label: 'Important Definitions', hint: 'Formal & intuitive glossary' },
  { id: 'formula-sheet', label: 'Formula Sheets', hint: 'LaTeX equations & units' },
  { id: 'important-questions', label: 'Important Questions & Answers', hint: 'Short & long model Q&A' },
  { id: 'concept-summary', label: 'Topic Summaries', hint: 'Conceptual relationships' },
  { id: 'chapter-summary', label: 'Chapter Summaries', hint: 'Narrative chapter synthesis' },
  { id: 'flashcards', label: 'Flashcards', hint: 'Interactive active recall' },
];

function createBlankNote(): StudyNoteDocument {
  const now = new Date().toISOString();
  return {
    noteId: `draft-${Date.now()}`,
    title: 'Untitled Study Note',
    format: 'detailed',
    sourceKind: 'topic',
    sections: [
      {
        id: 'sec-initial',
        heading: 'Core Concepts',
        body: '- Summarize the main principle here\n- Add formulas with `$E = mc^2$` or `$$...$$`',
        sourcePages: [],
      },
    ],
    flashcards: [],
    citations: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function NotesStudioWorkspace({
  uid,
  isAuthenticated,
  profile,
  focusTopic,
  telemetry,
  onUpdateTelemetry,
  onOpenDiagnostics,
  onSelectSection,
}: NotesStudioWorkspaceProps) {
  const subjects = useMemo(
    () => deriveStudentSubjects(profile, telemetry),
    [profile, telemetry],
  );
  const [selectedSubject, setSelectedSubject] = useState<string>(subjects[0] ?? '');

  useEffect(() => {
    if (subjects.length > 0 && !selectedSubject) {
      setSelectedSubject(subjects[0]);
    }
  }, [selectedSubject, subjects]);

  // Generator controls (never auto-load fabricated notes or sample topics)
  const [sourceKind, setSourceKind] = useState<'topic' | 'pdf'>('pdf');
  const [format, setFormat] = useState<NoteFormatId>('detailed');
  const [topic, setTopic] = useState<string>(focusTopic || '');
  const [chapter, setChapter] = useState<string>('');
  const [focusPrompt, setFocusPrompt] = useState<string>('');
  const [userDocs, setUserDocs] = useState<RagDocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');

  // Saved & active note state (null when student has no saved notes yet -> clean empty state)
  const [savedNotes, setSavedNotes] = useState<StudyNoteDocument[]>([]);
  const [loadingNotes, setLoadingNotes] = useState<boolean>(true);
  const [activeNote, setActiveNote] = useState<StudyNoteDocument | null>(null);
  const [viewMode, setViewMode] = useState<'edit' | 'split' | 'preview'>('split');
  const [focusedSectionId, setFocusedSectionId] = useState<string>('');
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  // Section regeneration state
  const [regenSectionId, setRegenSectionId] = useState<string | null>(null);
  const [regenInstruction, setRegenInstruction] = useState<string>('');
  const [regenOpenForId, setRegenOpenForId] = useState<string | null>(null);

  // Flashcard flip state
  const [flippedCardIds, setFlippedCardIds] = useState<Record<string, boolean>>({});

  // Loading & feedback
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  useEffect(() => {
    if (focusTopic) {
      setTopic(focusTopic);
    }
  }, [focusTopic]);

  useEffect(() => {
    let mounted = true;
    setLoadingNotes(true);
    void loadSavedNotes(uid).then((notes) => {
      if (!mounted) return;
      setSavedNotes(notes);
      setActiveNote(notes[0] ?? null);
      setFocusedSectionId(notes[0]?.sections[0]?.id ?? '');
      setLoadingNotes(false);
    });

    if (isAuthenticated) {
      void apiClient
        .listDocuments()
        .then((res) => {
          if (!mounted) return;
          setUserDocs(res.documents);
          if (res.documents.length > 0) {
            setSelectedDocId(res.documents[0].documentId);
            setSourceKind('pdf');
          } else {
            setSourceKind('topic');
          }
        })
        .catch(() => {
          // Non-blocking if backend isn't reachable
        });
    }

    return () => {
      mounted = false;
    };
  }, [isAuthenticated, uid]);

  async function handleGenerateNotes(event: FormEvent) {
    event.preventDefault();
    setGenerating(true);
    setError(null);

    try {
      const res = await apiClient.generateNotes({
        sourceKind,
        format,
        topic: sourceKind === 'topic' ? topic.trim() : undefined,
        chapter: chapter.trim() || undefined,
        documentId: sourceKind === 'pdf' ? selectedDocId : undefined,
        focusPrompt: focusPrompt.trim() || undefined,
        personalization: {
          academicLevel: profile?.academicYear || 'University / Self-Directed',
          learningStyle: profile?.preferredLearningStyle,
          weakConcepts: telemetry.weakConcepts.map((w) => w.topic),
          recentQuizTopics: telemetry.subjectPerformance.map((s) => ({
            topic: s.subject,
            accuracy: s.accuracy,
          })),
        },
      });

      setActiveNote(res.note);
      setFocusedSectionId(res.note.sections[0]?.id ?? '');
      setFlippedCardIds({});

      const persisted = await saveStudyNote(uid, res.note);
      setSavedNotes((prev) => [persisted, ...prev.filter((n) => n.noteId !== persisted.noteId)]);
      setSaveToast('Generated & saved');
      setTimeout(() => setSaveToast(null), 2200);

      onUpdateTelemetry((prev) => ({
        ...prev,
        recentActivities: [
          {
            id: `notes-${Date.now()}`,
            type: 'note',
            title: `Generated ${NOTE_FORMATS.find((f) => f.id === format)?.label ?? format}: "${res.note.title}"`,
            deltaLabel:
              res.note.citations.length > 0
                ? `${res.note.citations.length} page citations`
                : 'Notes Created',
            timestamp: 'Just now',
          },
          ...prev.recentActivities,
        ],
      }));
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else if (err instanceof Error) {
        setError({
          message: err.message || 'Failed to generate structured notes.',
          hint: 'Verify Gemini API connectivity in System Readiness and try again.',
        });
      } else {
        setError({ message: 'Failed to generate structured notes.' });
      }
    } finally {
      setGenerating(false);
    }
  }

  async function handleRegenerateSection(sectionId: string) {
    if (!activeNote) return;
    const target = activeNote.sections.find((s) => s.id === sectionId);
    if (!target) return;

    setRegenSectionId(sectionId);
    setError(null);

    try {
      const res = await apiClient.regenerateNoteSection({
        noteTitle: activeNote.title,
        format: activeNote.format,
        sectionHeading: target.heading,
        currentBody: target.body,
        instruction: regenInstruction.trim() || undefined,
        documentId: activeNote.documentId,
      });

      const updatedNote: StudyNoteDocument = {
        ...activeNote,
        sections: activeNote.sections.map((s) =>
          s.id === sectionId
            ? {
                ...s,
                heading: res.heading,
                body: res.body,
                sourcePages: res.sourcePages.length > 0 ? res.sourcePages : s.sourcePages,
              }
            : s,
        ),
        updatedAt: new Date().toISOString(),
      };

      setActiveNote(updatedNote);
      setRegenOpenForId(null);
      setRegenInstruction('');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({ message: 'Failed to regenerate section.' });
      }
    } finally {
      setRegenSectionId(null);
    }
  }

  async function handleSaveActiveNote() {
    if (!activeNote) return;
    setSaving(true);
    try {
      const saved = await saveStudyNote(uid, activeNote);
      setActiveNote(saved);
      setSavedNotes((prev) => [saved, ...prev.filter((n) => n.noteId !== saved.noteId)]);
      setSaveToast(isAuthenticated ? 'Saved to Firestore' : 'Saved Locally');
      setTimeout(() => setSaveToast(null), 2200);
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyNotes() {
    if (!activeNote) return;
    const markdown = [
      `# ${activeNote.title}`,
      ...activeNote.sections.map((s) => {
        const pageTag =
          s.sourcePages.length > 0 ? ` *(Pages: ${s.sourcePages.join(', ')})*` : '';
        return `\n## ${s.heading}${pageTag}\n${s.body}`;
      }),
      ...(activeNote.flashcards.length > 0
        ? [
            '\n## Flashcards',
            ...activeNote.flashcards.map((c, idx) => `${idx + 1}. **${c.front}** — ${c.back}`),
          ]
        : []),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(markdown);
      setSaveToast('Copied Markdown');
      setTimeout(() => setSaveToast(null), 2000);
    } catch {
      setError({ message: 'Clipboard copy failed. Check browser permissions.' });
    }
  }

  async function handleDeleteSaved(noteId: string) {
    await deleteStudyNote(uid, noteId);
    setSavedNotes((prev) => {
      const next = prev.filter((n) => n.noteId !== noteId);
      if (activeNote?.noteId === noteId) {
        setActiveNote(next[0] ?? null);
        setFocusedSectionId(next[0]?.sections[0]?.id ?? '');
      }
      return next;
    });
  }

  function applyFormatting(prefix: string, suffix = '', placeholder = 'text') {
    if (!activeNote) return;
    const targetId = focusedSectionId || activeNote.sections[0]?.id;
    if (!targetId) return;

    const textarea = textareaRefs.current[targetId];
    const section = activeNote.sections.find((s) => s.id === targetId);
    if (!section) return;

    if (!textarea) {
      const appended = `${section.body}\n${prefix}${placeholder}${suffix}`;
      updateSectionBody(targetId, appended);
      return;
    }

    const start = textarea.selectionStart ?? section.body.length;
    const end = textarea.selectionEnd ?? section.body.length;
    const selected = section.body.slice(start, end) || placeholder;
    const nextText =
      section.body.slice(0, start) + prefix + selected + suffix + section.body.slice(end);

    updateSectionBody(targetId, nextText);
    setTimeout(() => {
      textarea.focus();
      const cursor = start + prefix.length + selected.length;
      textarea.setSelectionRange(cursor, cursor);
    }, 0);
  }

  function updateSectionBody(sectionId: string, body: string) {
    setActiveNote((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, body } : s)),
          }
        : prev,
    );
  }

  function updateSectionHeading(sectionId: string, heading: string) {
    setActiveNote((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, heading } : s)),
          }
        : prev,
    );
  }

  function addNewSection() {
    const newSec = {
      id: `sec-${Date.now()}`,
      heading: 'New Section',
      body: '- Key point\n- Supporting detail',
      sourcePages: [],
    };
    setActiveNote((prev) =>
      prev
        ? {
            ...prev,
            sections: [...prev.sections, newSec],
          }
        : prev,
    );
    setFocusedSectionId(newSec.id);
  }

  function addNewFlashcard() {
    setActiveNote((prev) =>
      prev
        ? {
            ...prev,
            flashcards: [
              ...prev.flashcards,
              {
                id: `fc-${Date.now()}`,
                front: 'New concept prompt?',
                back: 'Concise explanation or formula.',
              },
            ],
          }
        : prev,
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-[#D96846]/45 bg-[#D96846]/12 p-4 text-xs text-[#B94A2A]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B94A2A]" />
            <div>
              <p className="font-semibold">{error.message}</p>
              {error.hint && <p className="mt-1 text-[#B94A2A]">{error.hint}</p>}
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

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* LEFT PANEL: AI Note Generator + Saved Notes Library */}
        <div className="space-y-5 xl:col-span-4">
          <GlassCard elevated className="p-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D96846]/20 text-[#D96846]">
                <NotebookPen className="h-4 w-4" />
              </div>
              <div>
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#D96846]">
                  AI Knowledge Architect
                </span>
                <h1 className="font-display text-lg font-bold text-[#2F3020]">Notes Studio</h1>
              </div>
            </div>

            <form onSubmit={handleGenerateNotes} className="mt-5 space-y-4">
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Student Subject Context
                </span>
                <div className="mt-1.5">
                  <SubjectPickerBar
                    subjects={subjects}
                    selectedSubject={selectedSubject}
                    onSelectSubject={(subj) => {
                      setSelectedSubject(subj);
                      if (sourceKind === 'topic' && !topic.trim()) {
                        setTopic(subj);
                      }
                    }}
                    onUploadMaterial={
                      onSelectSection ? () => onSelectSection('documents') : undefined
                    }
                    compact
                  />
                </div>
              </div>

              {/* Source Kind Toggle */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-1">
                <button
                  type="button"
                  onClick={() => setSourceKind('topic')}
                  className={`rounded-lg py-2 font-mono text-xs transition-all cursor-pointer ${
                    sourceKind === 'topic'
                      ? 'bg-[#D96846]/30 text-white border border-[#D96846]/50'
                      : 'text-[#636553] hover:text-[#2F3020]'
                  }`}
                >
                  From Topic
                </button>
                <button
                  type="button"
                  onClick={() => setSourceKind('pdf')}
                  className={`rounded-lg py-2 font-mono text-xs transition-all cursor-pointer ${
                    sourceKind === 'pdf'
                      ? 'bg-[#D96846]/20 text-[#D96846] border border-[#D96846]/50'
                      : 'text-[#636553] hover:text-[#2F3020]'
                  }`}
                >
                  From PDF (RAG)
                </button>
              </div>

              {sourceKind === 'topic' ? (
                <div>
                  <label
                    htmlFor="notes-topic"
                    className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                  >
                    Topic
                  </label>
                  <input
                    id="notes-topic"
                    type="text"
                    required
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g., Eigenvalues, Fourier Transform, CAP Theorem"
                    className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="notes-pdf"
                    className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                  >
                    Uploaded PDF Document
                  </label>
                  {userDocs.length > 0 ? (
                    <select
                      id="notes-pdf"
                      value={selectedDocId}
                      onChange={(e) => setSelectedDocId(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2.5 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                    >
                      {userDocs.map((doc) => (
                        <option key={doc.documentId} value={doc.documentId}>
                          {doc.title} ({doc.pageCount} pages)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="mt-1.5 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3 text-[11px] text-[#636553]">
                      {isAuthenticated
                        ? 'Upload a PDF in My Documents first to generate RAG-grounded notes with page citations.'
                        : 'Sign in with Firebase Authentication and upload a PDF in My Documents to enable PDF note generation.'}
                    </p>
                  )}

                  <label
                    htmlFor="notes-chapter"
                    className="mt-3 block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                  >
                    Chapter or Specific Topic (RAG Focus)
                  </label>
                  <input
                    id="notes-chapter"
                    type="text"
                    value={chapter}
                    onChange={(e) => setChapter(e.target.value)}
                    placeholder="e.g., Chapter 3: Dropout & Regularization"
                    className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                  />
                </div>
              )}

              {/* 9 Note Modes */}
              <div>
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                  Notes Generation Mode
                </span>
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
                  {NOTE_FORMATS.map((f) => {
                    const selected = f.id === format;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFormat(f.id)}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-[#D96846]/60 bg-[#D96846]/12 text-[#2F3020]'
                            : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553] hover:border-[#D96846]/45'
                        }`}
                      >
                        <span className="font-display text-xs font-semibold">{f.label}</span>
                        <span className="font-mono text-[10px] opacity-80">{f.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="notes-focus"
                  className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
                >
                  Optional Focus Instruction
                </label>
                <input
                  id="notes-focus"
                  type="text"
                  value={focusPrompt}
                  onChange={(e) => setFocusPrompt(e.target.value)}
                  placeholder="e.g., Include matrix derivations and intuition"
                  className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                />
              </div>

              <NeonButton
                type="submit"
                className="w-full"
                disabled={
                  generating || (sourceKind === 'pdf' && (!isAuthenticated || !selectedDocId))
                }
              >
                <Sparkles className="h-4 w-4" />
                <span>{generating ? 'Synthesizing with Gemini...' : 'Generate Structured Notes'}</span>
              </NeonButton>
            </form>
          </GlassCard>

          {/* Saved Notes Library */}
          <GlassCard className="p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#636553]">
                <BookOpen className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Saved Notes ({savedNotes.length})</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const blank = createBlankNote();
                  setActiveNote(blank);
                  setFocusedSectionId(blank.sections[0].id);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-1 font-mono text-[10px] text-[#D96846] hover:border-[#D96846]/50 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Blank</span>
              </button>
            </div>

            <div className="mt-3 space-y-2 max-h-64 overflow-y-auto pr-1">
              {savedNotes.length === 0 ? (
                <p className="text-xs text-[#636553]">
                  {loadingNotes
                    ? 'Loading saved notes from Firestore...'
                    : 'No saved notes yet. Generate notes from a PDF or topic above.'}
                </p>
              ) : (
                savedNotes.map((note) => {
                  const active = note.noteId === activeNote?.noteId;
                  return (
                    <div
                      key={note.noteId}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition-colors ${
                        active
                          ? 'border-[#D96846]/55 bg-[#D96846]/10'
                          : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/45'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNote(note);
                          setFocusedSectionId(note.sections[0]?.id ?? '');
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="truncate font-display text-xs font-semibold text-[#2F3020]">
                          {note.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-[#636553]">
                          {note.format} · {note.sections.length} sections
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved(note.noteId)}
                        aria-label={`Delete ${note.title}`}
                        className="p-1 text-[#636553] hover:text-[#B91C1C] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </GlassCard>
        </div>

        {/* RIGHT / MAIN PANEL: Empty State OR Professional Document Editor */}
        <GlassCard elevated className="flex flex-col p-5 sm:p-6 xl:col-span-8">
          {!activeNote ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[#E5E0D8] bg-[#F7F5F1]/75 p-10 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D96846]/10 text-[#D96846]">
                <NotebookPen className="h-7 w-7" />
              </div>
              <h2 className="mt-4 font-display text-xl font-bold text-[#2F3020]">
                {loadingNotes ? 'Loading your Notes Studio...' : 'No Study Notes Yet'}
              </h2>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-[#636553]">
                Notes Studio only displays your authentic saved notes and PDF-grounded or topic-generated syntheses.
                Select an uploaded PDF or enter a topic on the left to generate structured notes, or start a manual draft.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {userDocs.length === 0 && onSelectSection && (
                  <NeonButton size="sm" onClick={() => onSelectSection('documents')}>
                    <FileText className="h-4 w-4" />
                    <span>Upload Study PDF</span>
                  </NeonButton>
                )}
                <NeonButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const blank = createBlankNote();
                    setActiveNote(blank);
                    setFocusedSectionId(blank.sections[0].id);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  <span>Start Blank Draft</span>
                </NeonButton>
              </div>
            </div>
          ) : (
            <>
              {/* Document Title + Save / Export Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D8] pb-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[#D96846]/30 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#D96846]">
                      {NOTE_FORMATS.find((f) => f.id === activeNote.format)?.label ?? activeNote.format}
                    </span>
                    {activeNote.sourceKind === 'pdf' && activeNote.documentTitle ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#D96846]">
                        <FileText className="h-3 w-3" />
                        <span>PDF-Grounded (RAG): {activeNote.documentTitle}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#596235]/30 bg-[#596235]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#596235]">
                        <span>Topic-Generated (AI Synthesis — not PDF-grounded)</span>
                      </span>
                    )}
                    {saveToast && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#596235]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{saveToast}</span>
                      </span>
                    )}
                  </div>

                  <input
                    type="text"
                    value={activeNote.title}
                    onChange={(e) =>
                      setActiveNote((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                    }
                    aria-label="Note document title"
                    className="mt-2 w-full border-b border-transparent bg-transparent font-display text-2xl font-bold text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                  />
                </div>

            <div className="flex flex-wrap items-center gap-2">
              <NeonButton
                variant="secondary"
                size="sm"
                onClick={() => void handleCopyNotes()}
              >
                <Copy className="h-3.5 w-3.5 text-[#D96846]" />
                <span>Copy Notes</span>
              </NeonButton>

              <NeonButton
                variant="secondary"
                size="sm"
                disabled={saving}
                onClick={() => void handleSaveActiveNote()}
              >
                <Save className="h-3.5 w-3.5 text-[#D96846]" />
                <span>{saving ? 'Saving...' : 'Save Notes'}</span>
              </NeonButton>

              <NeonButton
                size="sm"
                onClick={() => exportNoteAsPdf(activeNote)}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export PDF</span>
              </NeonButton>
            </div>
          </div>

          {/* Personalized Adaptation & Revision Banner */}
          {(activeNote.personalizationSummary ||
            (activeNote.recommendedRevision && activeNote.recommendedRevision.length > 0)) && (
            <div className="mt-4 rounded-xl border border-[#D96846]/35 bg-gradient-to-r from-[#D96846]/12 to-[#D96846]/10 p-3.5 text-xs">
              {activeNote.personalizationSummary && (
                <p className="text-[#2F3020]">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                    Personalized Adaptation:{' '}
                  </span>
                  {activeNote.personalizationSummary}
                </p>
              )}
              {activeNote.recommendedRevision && activeNote.recommendedRevision.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeNote.recommendedRevision.map((rec, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-2.5 py-1 text-[11px] text-[#D96846]"
                    >
                      • {rec}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Formatting & View Mode Toolbar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                title="Insert H2 Heading"
                onClick={() => applyFormatting('## ', '', 'Subheading')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
              >
                <Heading2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Insert H3 Heading"
                onClick={() => applyFormatting('### ', '', 'Minor Heading')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
              >
                <Heading3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Insert Bullet Point"
                onClick={() => applyFormatting('- ', '', 'Bullet point')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Bold"
                onClick={() => applyFormatting('**', '**', 'important term')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
              >
                <Bold className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Italic"
                onClick={() => applyFormatting('*', '*', 'emphasis')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
              >
                <Italic className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Inline Code"
                onClick={() => applyFormatting('`', '`', 'code')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#2F3020] cursor-pointer"
              >
                <Code className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Inline Math ($...$)"
                onClick={() => applyFormatting('$', '$', 'x^2 + y^2 = r^2')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#D96846] cursor-pointer"
              >
                <Sigma className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Display Formula Block ($$...$$)"
                onClick={() => applyFormatting('\n$$\n', '\n$$\n', '\\nabla J(\\theta) = 0')}
                className="rounded-lg p-1.5 text-[#636553] hover:bg-[#FFFFFF]/85 hover:text-[#D96846] cursor-pointer"
              >
                <Calculator className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex rounded-lg border border-[#E5E0D8] bg-[#FFFFFF]/85 p-0.5 text-[11px] font-mono">
                {(['edit', 'split', 'preview'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setViewMode(m)}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 capitalize cursor-pointer ${
                      viewMode === m
                        ? 'bg-[#D96846]/30 text-white'
                        : 'text-[#636553] hover:text-[#2F3020]'
                    }`}
                  >
                    {m === 'edit' && <PenLine className="h-3 w-3" />}
                    {m === 'preview' && <Eye className="h-3 w-3" />}
                    <span>{m}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={addNewSection}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-1.5 font-mono text-[11px] text-[#D96846] hover:bg-[#D96846]/20 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>Section</span>
              </button>
            </div>
          </div>

          {/* Structured Editable Sections */}
          <div className="mt-5 space-y-5">
            {activeNote.sections.map((section) => {
              const isRegenerating = regenSectionId === section.id;
              return (
                <div
                  key={section.id}
                  onClick={() => setFocusedSectionId(section.id)}
                  className={`rounded-2xl border p-4 transition-colors ${
                    focusedSectionId === section.id
                      ? 'border-[#D96846]/55 bg-[#F7F5F1]/75'
                      : 'border-[#E5E0D8] bg-[#F7F5F1]/75'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D8] pb-3">
                    <input
                      type="text"
                      value={section.heading}
                      onChange={(e) => updateSectionHeading(section.id, e.target.value)}
                      className="min-w-[200px] flex-1 bg-transparent font-display text-base font-bold text-[#2F3020] focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      {section.sourcePages.map((pageNum) => (
                        <span
                          key={pageNum}
                          className="inline-flex items-center gap-1 rounded-md border border-[#D96846]/35 bg-[#D96846]/10 px-2 py-0.5 font-mono text-[10px] text-[#D96846]"
                        >
                          <FileCheck2 className="h-3 w-3" />
                          <span>Page {pageNum}</span>
                        </span>
                      ))}

                      <button
                        type="button"
                        disabled={isRegenerating}
                        onClick={() =>
                          setRegenOpenForId((prev) => (prev === section.id ? null : section.id))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D96846]/40 bg-[#D96846]/15 px-2.5 py-1 font-mono text-[10px] text-[#D96846] hover:border-[#D96846]/60 hover:text-[#2F3020] cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${isRegenerating ? 'animate-spin' : ''}`} />
                        <span>{isRegenerating ? 'Regenerating...' : 'Regenerate Section'}</span>
                      </button>

                      {activeNote.sections.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setActiveNote((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    sections: prev.sections.filter((s) => s.id !== section.id),
                                  }
                                : prev,
                            )
                          }
                          aria-label={`Remove ${section.heading}`}
                          className="p-1 text-[#636553] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Section Regeneration Instruction Bar */}
                  {regenOpenForId === section.id && (
                    <div className="mt-3 flex flex-wrap gap-2 rounded-xl border border-[#D96846]/40 bg-[#FFFFFF]/85 p-3">
                      <input
                        type="text"
                        value={regenInstruction}
                        onChange={(e) => setRegenInstruction(e.target.value)}
                        placeholder="Instruction (e.g., Add worked numerical example, simplify, add LaTeX proof)..."
                        className="flex-1 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1.5 text-xs text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                      />
                      <NeonButton
                        size="sm"
                        disabled={isRegenerating}
                        onClick={() => void handleRegenerateSection(section.id)}
                      >
                        Apply AI Rewrite
                      </NeonButton>
                    </div>
                  )}

                  {/* Editor / Split / Preview Body */}
                  <div
                    className={`mt-3 grid gap-4 ${
                      viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {(viewMode === 'edit' || viewMode === 'split') && (
                      <textarea
                        ref={(el) => {
                          textareaRefs.current[section.id] = el;
                        }}
                        rows={7}
                        value={section.body}
                        onFocus={() => setFocusedSectionId(section.id)}
                        onChange={(e) => updateSectionBody(section.id, e.target.value)}
                        className="w-full rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-3 font-mono text-xs leading-relaxed text-[#2F3020] focus:border-[#D96846] focus:outline-none"
                      />
                    )}

                    {(viewMode === 'preview' || viewMode === 'split') && (
                      <div className="rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-3.5">
                        <RichMessageContent content={section.body} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Flashcards Section */}
          {(activeNote.flashcards.length > 0 || activeNote.format === 'flashcards') && (
            <div className="mt-7 border-t border-[#E5E0D8] pt-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#D96846]" />
                  <h2 className="font-display text-lg font-bold text-[#2F3020]">
                    Active-Recall Flashcards ({activeNote.flashcards.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={addNewFlashcard}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-1.5 font-mono text-[11px] text-[#D96846] hover:border-[#D96846]/50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Flashcard</span>
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {activeNote.flashcards.map((card, idx) => {
                  const flipped = Boolean(flippedCardIds[card.id]);
                  return (
                    <motion.button
                      key={card.id}
                      type="button"
                      whileHover={{ y: -2 }}
                      onClick={() =>
                        setFlippedCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                      }
                      className={`flex min-h-[140px] flex-col justify-between rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                        flipped
                          ? 'border-[#D96846]/55 bg-[#D96846]/10'
                          : 'border-[#D96846]/35 bg-[#F7F5F1]/75 hover:border-[#D96846]/55'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] uppercase text-[#636553]">
                        <span>
                          Card {idx + 1} · {flipped ? 'Answer' : 'Prompt'}
                        </span>
                        {card.sourcePage && (
                          <span className="text-[#D96846]">Page {card.sourcePage}</span>
                        )}
                      </div>

                      <div className="my-2 text-sm text-[#2F3020]">
                        <RichMessageContent content={flipped ? card.back : card.front} />
                      </div>

                      <span className="font-mono text-[10px] text-[#D96846]">
                        Click to flip ↻
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Grounded Citations Footer */}
          {activeNote.citations.length > 0 && (
            <div className="mt-6 rounded-2xl border border-[#D96846]/25 bg-[#F7F5F1]/75 p-4">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                Verified Source Page References
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeNote.citations.map((c) => (
                  <div
                    key={c.pageNumber}
                    className="rounded-xl border border-[#E5E0D8] bg-[#FFFFFF]/85 p-2.5 text-xs"
                  >
                    <span className="font-mono font-semibold text-[#D96846]">
                      {c.fileName ? `${c.fileName} · ` : ''}Page {c.pageNumber}
                    </span>
                    <p className="mt-1 text-[11px] text-[#636553]">{c.excerpt}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
            </>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
