import type {
  ClosedLoopProbeResponse,
  IngestDocumentResponse,
  LoopStageId,
  SystemHealthResponse,
} from '@looplearn/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  BookOpenCheck,
  Database,
  FileUp,
  Gauge,
  Send,
  Sparkles,
  Target,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient, ApiRequestError } from '../../lib/apiClient';
import { extractPagesFromPdf } from '../../lib/pdfExtractor';
import { GlassCard } from '../ui/GlassCard';
import { NeonButton } from '../ui/NeonButton';
import { SectionHeader } from '../ui/SectionHeader';
import { StatusPill } from '../ui/StatusPill';

interface ClosedLoopShowcaseProps {
  activeStage: LoopStageId;
  onSelectStage: (stage: LoopStageId) => void;
  health: SystemHealthResponse | null;
  onOpenDiagnostics: () => void;
}

interface StageDefinition {
  id: LoopStageId;
  step: string;
  title: string;
  subtitle: string;
  description: string;
  metricLabel: string;
  metricValue: string;
  accent: string;
}

const LOOP_STAGES: StageDefinition[] = [
  {
    id: 'ingest',
    step: '01',
    title: 'Ingest & Embed',
    subtitle: 'PDF.js + Vector Store',
    description:
      'Extracts structure from lecture PDFs and technical notes in-browser, chunks at semantic boundaries, and indexes Gemini embeddings.',
    metricLabel: 'Chunk Overlap',
    metricValue: '900 chars · 15%',
    accent: '#D96846',
  },
  {
    id: 'diagnose',
    step: '02',
    title: 'Diagnose & Retrieve',
    subtitle: 'Cosine RAG Context',
    description:
      'Matches the learner’s reasoning against top-K vector passages to pinpoint exact conceptual gaps instead of generic grading.',
    metricLabel: 'Retrieval Mode',
    metricValue: 'Top-K Cosine',
    accent: '#596235',
  },
  {
    id: 'adapt',
    step: '03',
    title: 'Generative Adaptation',
    subtitle: 'Gemini Socratic Shift',
    description:
      'Selects scaffold, remediate, reinforce, or challenge mode and synthesizes a targeted micro-question calibrated to your state.',
    metricLabel: 'Pedagogy Modes',
    metricValue: '4 Adaptive Paths',
    accent: '#D96846',
  },
  {
    id: 'calibrate',
    step: '04',
    title: 'Mastery Calibration',
    subtitle: 'Closed-Loop Telemetry',
    description:
      'Updates concept mastery vectors in real time and feeds performance deltas back into the next retrieval and prompt cycle.',
    metricLabel: 'Loop Latency',
    metricValue: 'Continuous Delta',
    accent: '#D96846',
  },
];

interface TrajectoryPoint {
  cycle: string;
  baseline: number;
  loopLearn: number;
}

const INITIAL_TRAJECTORY: TrajectoryPoint[] = [
  { cycle: 'Cycle 1', baseline: 34, loopLearn: 36 },
  { cycle: 'Cycle 2', baseline: 39, loopLearn: 49 },
  { cycle: 'Cycle 3', baseline: 44, loopLearn: 63 },
  { cycle: 'Cycle 4', baseline: 48, loopLearn: 76 },
  { cycle: 'Cycle 5', baseline: 52, loopLearn: 87 },
];

export function ClosedLoopShowcase({
  activeStage,
  onSelectStage,
  health,
  onOpenDiagnostics,
}: ClosedLoopShowcaseProps) {
  const probeInputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [concept, setConcept] = useState('Gradient Descent & Learning Rate');
  const [learnerResponse, setLearnerResponse] = useState(
    'Gradient descent always finds the global minimum as long as we pick a very large learning rate so it converges faster.',
  );
  const [currentMastery, setCurrentMastery] = useState(52);
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeResult, setProbeResult] = useState<ClosedLoopProbeResponse | null>(null);
  const [probeError, setProbeError] = useState<{ message: string; hint?: string } | null>(null);

  const [ingestLoading, setIngestLoading] = useState(false);
  const [ingestStatus, setIngestStatus] = useState<IngestDocumentResponse | null>(null);
  const [ingestError, setIngestError] = useState<string | null>(null);

  const [trajectory, setTrajectory] = useState<TrajectoryPoint[]>(INITIAL_TRAJECTORY);

  const currentStageMeta = LOOP_STAGES.find((s) => s.id === activeStage) ?? LOOP_STAGES[0];
  const geminiReady = health?.capabilities.gemini.configured ?? false;

  async function handleRunProbe(event: FormEvent) {
    event.preventDefault();
    setProbeLoading(true);
    setProbeError(null);

    try {
      const result = await apiClient.runClosedLoopProbe({
        concept: concept.trim(),
        learnerResponse: learnerResponse.trim(),
        currentMastery,
        documentId: ingestStatus?.document.documentId,
      });

      setProbeResult(result);
      setCurrentMastery(result.masteryAfter);
      setTrajectory((prev) => [
        ...prev,
        {
          cycle: `Live #${prev.length - INITIAL_TRAJECTORY.length + 1}`,
          baseline: Math.min(100, (prev[prev.length - 1]?.baseline ?? 52) + 3),
          loopLearn: result.masteryAfter,
        },
      ]);
      onSelectStage('calibrate');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setProbeError({ message: err.message, hint: err.hint });
      } else {
        setProbeError({ message: 'Failed to reach LoopLearn API.' });
      }
    } finally {
      setProbeLoading(false);
    }
  }

  async function handlePdfUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setIngestLoading(true);
    setIngestError(null);
    onSelectStage('ingest');

    try {
      const { pages } = await extractPagesFromPdf(file);
      if (!pages.some((p) => p.text.trim().length >= 20)) {
        throw new Error('Selected PDF contained insufficient extractable text.');
      }

      const ingested = await apiClient.ingestDocument({
        title: file.name.replace(/\.pdf$/i, ''),
        pages,
        sourceType: 'pdf',
      });
      setIngestStatus(ingested);
      onSelectStage('diagnose');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setIngestError(`${err.message}${err.hint ? ` — ${err.hint}` : ''}`);
      } else if (err instanceof Error) {
        setIngestError(err.message);
      } else {
        setIngestError('PDF ingestion failed.');
      }
    } finally {
      setIngestLoading(false);
      event.target.value = '';
    }
  }

  return (
    <section id="closed-loop" className="relative py-24 lg:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
        >
          <SectionHeader
            eyebrow="Closed-Loop Learning"
            title="Continuous Student Improvement, Measured in Real Time."
            description="Every answer feeds back into your mastery profile—eliminating blind spots faster than static study while grounding every adaptation in your own materials."
          />
        </motion.div>

        {/* 4-Stage Interactive Loop Selector */}
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {LOOP_STAGES.map((stage) => {
            const isSelected = stage.id === activeStage;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => onSelectStage(stage.id)}
                className={`group relative rounded-2xl border p-5 text-left transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D96846] ${
                  isSelected
                    ? 'glass-panel-elevated border-[#D96846]/55'
                    : 'glass-panel border-[#E5E0D8] hover:border-[#D96846]/45'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="font-mono text-xs font-semibold"
                    style={{ color: stage.accent }}
                  >
                    {stage.step}
                  </span>
                  {isSelected && (
                    <motion.span
                      layoutId="active-stage-dot"
                      className="h-2.5 w-2.5 rounded-full"
                      style={{
                        backgroundColor: stage.accent,
                        boxShadow: `0 0 12px ${stage.accent}`,
                      }}
                    />
                  )}
                </div>
                <h3 className="mt-3 font-display text-lg font-semibold text-[#2F3020]">
                  {stage.title}
                </h3>
                <p className="mt-1 font-mono text-[11px] text-[#636553]">{stage.subtitle}</p>
                <p className="mt-3 text-xs leading-relaxed text-[#636553]">{stage.description}</p>
              </button>
            );
          })}
        </div>

        {/* Split Live Console: Adaptive Trajectory + Live API Loop Probe */}
        <div id="loop-probe" className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Adaptive Trajectory Chart + Stage Telemetry */}
          <GlassCard className="flex flex-col justify-between p-6 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
                    Mastery Velocity Model
                  </span>
                  <h3 className="mt-1 font-display text-xl font-bold text-[#2F3020]">
                    Closed-Loop vs. Static Study
                  </h3>
                </div>
                <Gauge className="h-5 w-5 text-[#D96846]" />
              </div>

              <div className="mt-5 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trajectory} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                    <defs>
                      <linearGradient id="loopLearnGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D96846" stopOpacity={0.5} />
                        <stop offset="95%" stopColor="#D96846" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(99,101,83,0.12)" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="cycle"
                      stroke="#636553"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      stroke="#636553"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: 'rgba(217, 104, 70, 0.35)',
                        borderRadius: '12px',
                        color: '#2F3020',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="baseline"
                      name="Static Linear Study"
                      stroke="#636553"
                      strokeDasharray="4 4"
                      fill="transparent"
                      strokeWidth={1.8}
                    />
                    <Area
                      type="monotone"
                      dataKey="loopLearn"
                      name="LoopLearn Closed-Loop"
                      stroke="#D96846"
                      fill="url(#loopLearnGrad)"
                      strokeWidth={2.5}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Active Stage Spec Bar */}
            <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 p-4">
              <div>
                <p className="font-mono text-[10px] uppercase text-[#636553]">
                  {currentStageMeta.metricLabel}
                </p>
                <p className="mt-1 font-display text-sm font-semibold text-[#2F3020]">
                  {currentStageMeta.metricValue}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase text-[#636553]">
                  Current Probe Mastery
                </p>
                <p className="mt-1 font-display text-sm font-semibold text-[#D96846]">
                  {currentMastery}%
                </p>
              </div>
            </div>
          </GlassCard>

          {/* Right: Live Backend Closed-Loop Probe & PDF.js RAG Ingest */}
          <GlassCard elevated className="p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#D96846]" />
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#D96846]">
                    Live Backend AI Probe
                  </span>
                </div>
                <h3 className="mt-1 font-display text-xl font-bold text-[#2F3020]">
                  Test Real Gemini Closed-Loop Evaluation
                </h3>
              </div>

              <StatusPill
                label={geminiReady ? 'Live Gemini Active' : 'Requires GEMINI_API_KEY'}
                tone={geminiReady ? 'cyan' : 'amber'}
              />
            </div>

            {/* Optional PDF.js RAG Context Upload */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-[#636553]">
                <Database className="h-4 w-4 text-[#D96846]" />
                <span>
                  {ingestStatus
                    ? `Indexed "${ingestStatus.document.title}" (${ingestStatus.document.chunkCount} chunks)`
                    : 'Optional: Sign in & index a PDF via PDF.js + Gemini Embeddings'}
                </span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={handlePdfUpload}
                className="hidden"
              />
              <NeonButton
                variant="secondary"
                size="sm"
                disabled={ingestLoading}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp className="h-3.5 w-3.5 text-[#D96846]" />
                <span>{ingestLoading ? 'Extracting & Embedding...' : 'Upload PDF Context'}</span>
              </NeonButton>
            </div>

            {ingestError && (
              <div className="mt-3 rounded-xl border border-[#D96846]/45 bg-[#D96846]/12 px-4 py-2.5 text-xs text-[#B94A2A]">
                {ingestError}
              </div>
            )}

            <form onSubmit={handleRunProbe} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="probe-concept"
                    className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                  >
                    Target Concept
                  </label>
                  <input
                    id="probe-concept"
                    type="text"
                    value={concept}
                    onChange={(e) => setConcept(e.target.value)}
                    required
                    className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] placeholder:text-[#636553]/60 focus:border-[#D96846] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="probe-mastery"
                    className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                  >
                    Prior Mastery ({currentMastery}%)
                  </label>
                  <input
                    id="probe-mastery"
                    type="range"
                    min={0}
                    max={100}
                    value={currentMastery}
                    onChange={(e) => setCurrentMastery(Number(e.target.value))}
                    className="mt-3.5 w-full accent-[#D96846]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="probe-response"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#636553]"
                >
                  Learner Explanation (Try introducing a misconception)
                </label>
                <textarea
                  id="probe-response"
                  ref={probeInputRef}
                  rows={3}
                  value={learnerResponse}
                  onChange={(e) => setLearnerResponse(e.target.value)}
                  required
                  className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/75 px-3.5 py-2.5 text-sm text-[#2F3020] placeholder:text-[#636553]/60 focus:border-[#D96846] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#636553]">
                  Calls <code className="text-[#D96846]">POST /api/ai/loop-probe</code> — zero
                  mocked AI output.
                </span>

                <NeonButton type="submit" disabled={probeLoading}>
                  <Send className="h-3.5 w-3.5" />
                  <span>{probeLoading ? 'Evaluating via Gemini...' : 'Execute Closed-Loop Probe'}</span>
                </NeonButton>
              </div>
            </form>

            {/* Real Backend Response OR Explicit Config Diagnostic */}
            {probeError && (
              <div className="mt-5 rounded-xl border border-[#D96846]/45 bg-[#D96846]/12 p-4 text-xs text-[#B94A2A]">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B94A2A]" />
                  <div>
                    <p className="font-semibold">{probeError.message}</p>
                    {probeError.hint && <p className="mt-1 text-[#B94A2A]">{probeError.hint}</p>}
                    <button
                      type="button"
                      onClick={onOpenDiagnostics}
                      className="mt-2 font-mono text-[11px] underline decoration-amber-300/60 underline-offset-4 hover:text-[#2F3020] cursor-pointer"
                    >
                      Open System Readiness Drawer →
                    </button>
                  </div>
                </div>
              </div>
            )}

            {probeResult && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-5 space-y-3 rounded-xl border border-[#D96846]/35 bg-[#F7F5F1]/75 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpenCheck className="h-4 w-4 text-[#D96846]" />
                    <span className="font-mono text-xs uppercase text-[#D96846]">
                      Strategy: {probeResult.adaptationStrategy}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-[#2F3020]">
                    Mastery: {probeResult.masteryBefore}% →{' '}
                    <strong className="text-[#D96846]">{probeResult.masteryAfter}%</strong> (
                    {probeResult.masteryDelta >= 0 ? `+${probeResult.masteryDelta}` : probeResult.masteryDelta})
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-[#2F3020]">{probeResult.feedback}</p>

                {probeResult.detectedMisconceptions.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {probeResult.detectedMisconceptions.map((item) => (
                      <span
                        key={item}
                        className="rounded-lg border border-[#D96846]/35 bg-[#D96846]/10 px-2.5 py-1 text-xs text-[#D96846]"
                      >
                        Gap: {item}
                      </span>
                    ))}
                  </div>
                )}

                <div className="rounded-lg border border-[#D96846]/30 bg-[#D96846]/10 p-3">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#D96846]">
                    <Target className="h-3.5 w-3.5" />
                    <span>Next Adaptive Micro-Question</span>
                  </div>
                  <p className="mt-1 text-sm text-[#2F3020]">{probeResult.nextMicroQuestion}</p>
                </div>
              </motion.div>
            )}
          </GlassCard>
        </div>
      </div>
    </section>
  );
}
