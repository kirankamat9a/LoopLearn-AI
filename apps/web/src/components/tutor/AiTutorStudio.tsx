import type {
  DashboardSectionId,
  DashboardTelemetry,
  StudentProfileDocument,
  TutorAnswerEnrichment,
  TutorModeId,
} from '@looplearn/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BookOpen,
  Code2,
  Compass,
  FileCheck2,
  HelpCircle,
  Layers,
  Lightbulb,
  MessageSquarePlus,
  Send,
  Sparkles,
  Square,
  StepForward,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ApiRequestError } from '../../lib/apiClient';
import {
  createNewTutorConversation,
  fetchTutorHistory,
  streamTutorTurn,
} from '../../lib/tutorClient';
import {
  loadTutorMessages,
  saveTutorMessages,
  type TutorMessageRecord,
} from '../../lib/tutorHistoryService';
import { deriveStudentSubjects } from '../../lib/studentSubjects';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { SubjectPickerBar } from '../ui/SubjectPickerBar';
import { RichMessageContent } from './RichMessageContent';
import { TutorAvatar } from './TutorAvatar';

interface AiTutorStudioProps {
  uid?: string;
  studentName: string;
  focusTopic: string | null;
  profile: StudentProfileDocument | null;
  telemetry: DashboardTelemetry;
  onUpdateTelemetry: (updater: (prev: DashboardTelemetry) => DashboardTelemetry) => void;
  onOpenDiagnostics: () => void;
  onSelectSection?: (section: DashboardSectionId, topic?: string) => void;
}

const TUTOR_MODES: Array<{
  id: TutorModeId;
  label: string;
  shortDesc: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'explain-simply',
    label: 'Explain Simply',
    shortDesc: 'Intuitive & jargon-free',
    icon: Lightbulb,
  },
  {
    id: 'deep-concept',
    label: 'Deep Concept Explanation',
    shortDesc: 'First-principles & rigor',
    icon: Layers,
  },
  {
    id: 'exam-prep',
    label: 'Exam Preparation',
    shortDesc: 'High-yield & traps',
    icon: FileCheck2,
  },
  {
    id: 'step-by-step',
    label: 'Step-by-Step Problem Solver',
    shortDesc: 'Numbered derivations',
    icon: StepForward,
  },
  {
    id: 'programming-mentor',
    label: 'Programming Mentor',
    shortDesc: 'Clean code & complexity',
    icon: Code2,
  },
  {
    id: 'socratic',
    label: 'Socratic Learning Mode',
    shortDesc: 'Guided discovery',
    icon: HelpCircle,
  },
];

type EnrichmentTab = 'example' | 'simplified' | 'practice' | 'related';

function EnrichmentInspector({
  enrichment,
  onTryPractice,
  onExploreRelated,
}: {
  enrichment: TutorAnswerEnrichment;
  onTryPractice: (question: string) => void;
  onExploreRelated: (concept: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<EnrichmentTab>('example');

  const tabs: Array<{ id: EnrichmentTab; label: string }> = [
    { id: 'example', label: 'Example' },
    { id: 'simplified', label: 'Simplified Explanation' },
    { id: 'practice', label: 'Practice Question' },
    { id: 'related', label: 'Related Concept' },
  ];

  return (
    <div className="mt-4 rounded-2xl border border-[#D96846]/30 bg-[#F7F5F1]/75 p-3.5">
      <div className="flex flex-wrap gap-1.5 border-b border-[#E5E0D8] pb-2.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#D96846]/25 text-[#D96846] border border-[#D96846]/40'
                : 'text-[#636553] hover:text-[#2F3020]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="pt-3 text-xs leading-relaxed text-[#2F3020]">
        {activeTab === 'example' && <RichMessageContent content={enrichment.example} />}
        {activeTab === 'simplified' && (
          <RichMessageContent content={enrichment.simplifiedExplanation} />
        )}
        {activeTab === 'practice' && (
          <div className="space-y-2.5">
            <RichMessageContent content={enrichment.practiceQuestion} />
            <button
              type="button"
              onClick={() => onTryPractice(enrichment.practiceQuestion)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-1.5 font-mono text-[10px] text-[#D96846] hover:bg-[#D96846]/20 cursor-pointer"
            >
              <span>Attempt This Practice Question →</span>
            </button>
          </div>
        )}
        {activeTab === 'related' && (
          <div className="space-y-2.5">
            <RichMessageContent content={enrichment.relatedConcept} />
            <button
              type="button"
              onClick={() => onExploreRelated(enrichment.relatedConcept)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D96846]/40 bg-[#D96846]/10 px-3 py-1.5 font-mono text-[10px] text-[#D96846] hover:bg-[#D96846]/20 cursor-pointer"
            >
              <Compass className="h-3 w-3" />
              <span>Explore Related Concept →</span>
            </button>
          </div>
        )}
      </div>

      {enrichment.followUpSuggestions.length > 0 && (
        <div className="mt-3 border-t border-[#E5E0D8] pt-3">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
            Follow-up Suggestions
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {enrichment.followUpSuggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => onExploreRelated(suggestion)}
                className="rounded-full border border-[#E5E0D8] bg-[#FFFFFF]/85 px-3 py-1 text-left text-[11px] text-[#2F3020] transition-colors hover:border-[#D96846]/55 hover:text-[#D96846] cursor-pointer"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function AiTutorStudio({
  uid,
  studentName,
  focusTopic,
  profile,
  telemetry,
  onUpdateTelemetry,
  onOpenDiagnostics,
  onSelectSection,
}: AiTutorStudioProps) {
  const reducedMotion = useReducedMotion();
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const availableSubjects = useMemo(
    () => deriveStudentSubjects(profile, telemetry),
    [profile, telemetry],
  );

  const [mode, setMode] = useState<TutorModeId>('deep-concept');
  const [currentSubject, setCurrentSubject] = useState<string>(availableSubjects[0] ?? '');

  useEffect(() => {
    if (availableSubjects.length > 0 && (!currentSubject || !availableSubjects.includes(currentSubject))) {
      setCurrentSubject(availableSubjects[0]);
    }
  }, [availableSubjects, currentSubject]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<TutorMessageRecord[]>([]);
  const [input, setInput] = useState<string>('');
  const [streaming, setStreaming] = useState<boolean>(false);
  const [waitingFirstToken, setWaitingFirstToken] = useState<boolean>(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);

  // Load persisted tutor history from Firestore or backend session store
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const firestoreSaved = await loadTutorMessages(uid);
      if (!mounted) return;
      if (firestoreSaved.length > 0) {
        setMessages(firestoreSaved);
        return;
      }

      try {
        const backendHistory = await fetchTutorHistory();
        if (!mounted) return;
        setConversationId(backendHistory.conversationId);
        if (backendHistory.messages.length > 0) {
          setMessages(backendHistory.messages);
        }
      } catch {
        // Non-blocking fallback if API isn't reachable on mount
      }
    })();
    return () => {
      mounted = false;
    };
  }, [uid]);

  // Pre-fill topic if user jumped here from a Weak Concept or Continue Learning card
  useEffect(() => {
    if (focusTopic) {
      setInput(`Help me master "${focusTopic}" with intuition, math/code where relevant, and check my understanding.`);
    }
  }, [focusTopic]);

  // Smooth auto-scroll on new streamed tokens
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages, reducedMotion, waitingFirstToken]);

  const starterQuestions = useMemo(() => {
    const gap = telemetry.weakConcepts[0]?.topic;
    if (gap && currentSubject) {
      return [
        `Walk me through ${gap} from first principles with an example.`,
        `What are the most common exam mistakes students make in ${currentSubject}?`,
        `Quiz me step by step on ${gap} using Socratic questioning.`,
      ];
    }
    if (currentSubject) {
      return [
        `Explain the foundational concepts of ${currentSubject} in simple English.`,
        `What are the core definitions and formulas I should master in ${currentSubject}?`,
        `Walk me through one practical worked example in ${currentSubject}.`,
      ];
    }
    return [
      'Explain how to break down a difficult engineering concept from first principles.',
      'Teach me how active recall and spaced repetition improve exam retention.',
      'Help me structure a study plan before uploading my first lecture PDF.',
    ];
  }, [currentSubject, telemetry.weakConcepts]);

  async function sendPrompt(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || streaming) return;

    setError(null);
    const userMessage: TutorMessageRecord = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      mode,
      subject: currentSubject,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const assistantId = `ai-${Date.now() + 1}`;
    const assistantPlaceholder: TutorMessageRecord = {
      id: assistantId,
      role: 'assistant',
      content: '',
      mode,
      subject: currentSubject,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const historySnapshot = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
    setInput('');
    setStreaming(true);
    setWaitingFirstToken(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let latestMessages: TutorMessageRecord[] = [];

    try {
      await streamTutorTurn(
        {
          prompt: trimmed,
          mode,
          context: {
            studentName,
            academicLevel: profile?.academicYear || 'University / Self-Directed',
            department: profile?.department || 'STEM',
            currentSubject,
            weakConcepts: telemetry.weakConcepts.map((w) => w.topic),
            learningStyle: profile?.preferredLearningStyle || 'visual',
            learningGoals: profile?.learningGoals || [],
          },
          history: historySnapshot,
          conversationId,
        },
        {
          onContext: (info) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, ragCount: info.ragCount, modelUsed: info.model }
                  : m,
              ),
            );
          },
          onDelta: (chunkText) => {
            setWaitingFirstToken(false);
            setMessages((prev) => {
              const next = prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + chunkText } : m,
              );
              latestMessages = next;
              return next;
            });
          },
          onEnrichment: (enrichment) => {
            setMessages((prev) => {
              const next = prev.map((m) =>
                m.id === assistantId ? { ...m, enrichment } : m,
              );
              latestMessages = next;
              return next;
            });
          },
          onDone: () => {
            setWaitingFirstToken(false);
          },
        },
        controller.signal,
      );

      if (latestMessages.length > 0) {
        void saveTutorMessages(uid, latestMessages);
      }

      onUpdateTelemetry((prev) => ({
        ...prev,
        learningHours: Number((prev.learningHours + 0.1).toFixed(1)),
        recentActivities: [
          {
            id: `tutor-${Date.now()}`,
            type: 'tutor',
            title: `AI Professor (${TUTOR_MODES.find((t) => t.id === mode)?.label}) · ${currentSubject}`,
            deltaLabel: 'Session Logged',
            timestamp: 'Just now',
          },
          ...prev.recentActivities,
        ],
      }));
    } catch (err) {
      // Remove empty assistant placeholder if request failed before any streamed text
      setMessages((prev) =>
        prev.filter((m) => !(m.id === assistantId && m.content.trim().length === 0)),
      );

      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }

      if (err instanceof ApiRequestError) {
        setError({ message: err.message, hint: err.hint });
      } else if (err instanceof Error) {
        setError({ message: err.message });
      } else {
        setError({ message: 'Failed to connect to LoopLearn AI Tutor service.' });
      }
    } finally {
      setStreaming(false);
      setWaitingFirstToken(false);
      abortControllerRef.current = null;
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void sendPrompt(input);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendPrompt(input);
    }
  }

  function handleClearThread() {
    if (streaming) {
      abortControllerRef.current?.abort();
    }
    setMessages([]);
    setError(null);
    void saveTutorMessages(uid, []);
    void createNewTutorConversation()
      .then((res) => {
        setConversationId(res.conversationId);
      })
      .catch(() => {
        // Non-blocking backend conversation reset
      });
  }

  const activeModeMeta = TUTOR_MODES.find((m) => m.id === mode) ?? TUTOR_MODES[0];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* LEFT / MAIN: Conversational Professor Studio */}
      <GlassCard elevated className="flex min-h-[76vh] flex-col justify-between p-4 sm:p-6 xl:col-span-8">
        {/* Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D8] pb-4">
          <div className="flex items-center gap-3.5">
            <TutorAvatar thinking={streaming} reducedMotion={reducedMotion} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-xl font-bold text-[#2F3020]">
                  LoopLearn AI Tutor Studio
                </h1>
                <span className="rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-0.5 font-mono text-[10px] uppercase text-[#D96846]">
                  {streaming ? 'Streaming' : 'Ready'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#636553]">
                Mode: <strong className="text-[#D96846]">{activeModeMeta.label}</strong> · Subject:{' '}
                <strong className="text-[#2F3020]">{currentSubject || 'General Study'}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearThread}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3 py-2 text-xs text-[#636553] transition-colors hover:border-rose-500/40 hover:text-[#B91C1C] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>New Thread</span>
              </button>
            )}
          </div>
        </div>

        {/* 6 AI Mode Selector Bar */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TUTOR_MODES.map((m) => {
            const Icon = m.icon;
            const selected = m.id === mode;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-[#D96846]/65 bg-[#D96846]/12 shadow-[0_0_20px_-8px_rgba(217,104,70,0.65)]'
                    : 'border-[#E5E0D8] bg-[#F7F5F1]/75 hover:border-[#D96846]/45'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    selected ? 'text-[#D96846]' : 'text-[#636553]'
                  }`}
                />
                <div className="min-w-0">
                  <p className="truncate font-display text-xs font-semibold text-[#2F3020]">
                    {m.label}
                  </p>
                  <p className="truncate text-[10px] text-[#636553]">{m.shortDesc}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Conversational Stream Area */}
        <div className="my-4 flex-1 space-y-5 overflow-y-auto pr-1">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-8 text-center">
              <TutorAvatar thinking={false} reducedMotion={reducedMotion} />
              <h2 className="mt-4 font-display text-xl font-bold text-[#2F3020]">
                Ask Your Personal AI Professor
              </h2>
              <p className="mt-2 max-w-md text-sm text-[#636553]">
                Every answer adapts to your level, weak concepts, and uploaded PDFs—complete with
                worked examples, LaTeX math, formatted code, and practice checks.
              </p>

              <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {starterQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendPrompt(q)}
                    className="rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3.5 text-left text-xs text-[#2F3020] transition-all hover:border-[#D96846]/55 hover:bg-[#FFFFFF]/85 cursor-pointer"
                  >
                    <MessageSquarePlus className="mb-1.5 h-3.5 w-3.5 text-[#D96846]" />
                    <span>{q}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <TutorAvatar
                        thinking={streaming && msg.id === messages[messages.length - 1]?.id}
                        reducedMotion={reducedMotion}
                        size="sm"
                      />
                    )}

                    <div
                      className={`max-w-[88%] rounded-2xl p-4 sm:max-w-[82%] ${
                        isUser
                          ? 'border border-[#D96846]/30 bg-gradient-to-br from-[#D96846]/25 via-[#596235]/20 to-[#FFFFFF]/90 text-[#2F3020]'
                          : 'border border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#2F3020] shadow-2xs'
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#636553]">
                        <span>
                          {isUser
                            ? studentName
                            : `LoopLearn Professor · ${
                                TUTOR_MODES.find((m) => m.id === msg.mode)?.label ?? msg.mode
                              }`}
                        </span>
                        <div className="flex items-center gap-2">
                          {!isUser && typeof msg.ragCount === 'number' && msg.ragCount > 0 && (
                            <span className="rounded-md border border-[#D96846]/35 bg-[#D96846]/10 px-1.5 py-0.5 text-[#D96846]">
                              {msg.ragCount} RAG citations
                            </span>
                          )}
                          <span>{msg.timestamp}</span>
                        </div>
                      </div>

                      {isUser ? (
                        <p className="text-sm leading-relaxed text-[#2F3020]">{msg.content}</p>
                      ) : msg.content ? (
                        <RichMessageContent content={msg.content} />
                      ) : (
                        waitingFirstToken && (
                          <div className="flex items-center gap-2.5 py-1">
                            <span className="flex gap-1">
                              <span className="h-2 w-2 animate-pulse rounded-full bg-[#D96846]" />
                              <span className="h-2 w-2 animate-pulse rounded-full bg-[#D96846] [animation-delay:150ms]" />
                              <span className="h-2 w-2 animate-pulse rounded-full bg-[#D96846] [animation-delay:300ms]" />
                            </span>
                            <span className="font-mono text-xs text-[#D96846]">
                              Synthesizing personalized explanation...
                            </span>
                          </div>
                        )
                      )}

                      {!isUser && msg.enrichment && (
                        <EnrichmentInspector
                          enrichment={msg.enrichment}
                          onTryPractice={(question) =>
                            setInput(`Here is my attempt at your practice question ("${question}"): `)
                          }
                          onExploreRelated={(topic) => void sendPrompt(topic)}
                        />
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Error Display (No fake fallback!) */}
        {error && (
          <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-[#D96846]/45 bg-[#D96846]/12 p-3.5 text-xs text-[#B94A2A]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B94A2A]" />
            <div>
              <p className="font-semibold">{error.message}</p>
              {error.hint && <p className="mt-1 text-[#B94A2A]">{error.hint}</p>}
              <button
                type="button"
                onClick={onOpenDiagnostics}
                className="mt-2 font-mono underline cursor-pointer"
              >
                Open System Readiness Drawer →
              </button>
            </div>
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSubmit} className="border-t border-[#E5E0D8] pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                currentSubject
                  ? `Ask anything about ${currentSubject}... (Shift+Enter for new line)`
                  : 'Ask your AI Tutor anything... (Shift+Enter for new line)'
              }
              className="flex-1 resize-none rounded-2xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-3 text-sm text-[#2F3020] placeholder:text-[#636553]/60 focus:border-[#D96846] focus:outline-none"
            />

            {streaming ? (
              <NeonButton
                type="button"
                variant="secondary"
                onClick={() => abortControllerRef.current?.abort()}
                className="shrink-0"
              >
                <Square className="h-3.5 w-3.5 text-[#B91C1C]" />
                <span>Stop</span>
              </NeonButton>
            ) : (
              <NeonButton
                type="submit"
                disabled={!input.trim()}
                className="shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </NeonButton>
            )}
          </div>
        </form>
      </GlassCard>

      {/* RIGHT SIDE: Live Personalization & Context Memory Rail */}
      <div className="space-y-5 xl:col-span-4">
        <GlassCard className="p-5">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Personalization Context</span>
          </div>
          <p className="mt-1.5 text-xs text-[#636553]">
            Sent securely with every Gemini Tutor request so explanations match your level and blind
            spots.
          </p>

          <div className="mt-4 space-y-3.5">
            <div>
              <label
                htmlFor="tutor-subject"
                className="block font-mono text-[10px] uppercase tracking-wider text-[#636553]"
              >
                Current Subject
              </label>
              <div className="mt-1.5">
                <SubjectPickerBar
                  subjects={availableSubjects}
                  selectedSubject={currentSubject}
                  onSelectSubject={setCurrentSubject}
                  onUploadMaterial={
                    onSelectSection ? () => onSelectSection('documents') : undefined
                  }
                  compact
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3">
                <p className="font-mono text-[10px] uppercase text-[#636553]">Academic Level</p>
                <p className="mt-1 text-xs font-semibold text-[#2F3020]">
                  {profile?.academicYear || 'University'}
                </p>
              </div>
              <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-3">
                <p className="font-mono text-[10px] uppercase text-[#636553]">Learning Style</p>
                <p className="mt-1 text-xs font-semibold capitalize text-[#D96846]">
                  {profile?.preferredLearningStyle || 'visual'}
                </p>
              </div>
            </div>

            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#636553]">
                Identified Weak Concepts
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {telemetry.weakConcepts.length === 0 ? (
                  <p className="text-xs italic text-[#636553]">
                    No weak topics identified yet. Complete a quiz or flashcard review to populate targeted guidance.
                  </p>
                ) : (
                  telemetry.weakConcepts.map((wc) => (
                    <button
                      key={wc.id}
                      type="button"
                      onClick={() =>
                        void sendPrompt(
                          `Help me fix my weak understanding of "${wc.topic}" (${wc.errorPattern}).`,
                        )
                      }
                      className="rounded-full border border-[#D96846]/30 bg-[#D96846]/8 px-3 py-1 text-[11px] font-medium text-[#D96846] transition-colors hover:border-[#D96846] hover:bg-[#D96846]/15 cursor-pointer"
                    >
                      {wc.topic} ({wc.mastery}%)
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Every Answer Guarantees</span>
          </div>
          <ul className="mt-3 space-y-2 text-xs text-[#636553]">
            <li>• Concrete worked or real-world example</li>
            <li>• Plain-English simplified explanation</li>
            <li>• Calibrated practice question</li>
            <li>• Next related concept + 3 follow-ups</li>
          </ul>
        </GlassCard>
      </div>
    </div>
  );
}
