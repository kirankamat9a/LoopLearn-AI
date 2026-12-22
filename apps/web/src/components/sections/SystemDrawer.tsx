import type { GeminiConnectionState, ServiceReadiness, SystemHealthResponse } from '@looplearn/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, RefreshCw, Server, ShieldAlert, TriangleAlert, X } from 'lucide-react';
import { isFirebaseClientConfigured } from '../../lib/firebase';
import { NeonButton } from '../ui/NeonButton';

interface SystemDrawerProps {
  open: boolean;
  onClose: () => void;
  health: SystemHealthResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

function getStatusBadgeConfig(
  readiness: ServiceReadiness,
  labels?: { ready?: string; unconfigured?: string; degraded?: string },
): {
  label: string;
  classes: string;
  Icon: typeof CheckCircle2;
} {
  if (readiness.statusLabel) {
    const lbl = readiness.statusLabel;
    if (lbl === 'Connected' || lbl === 'Working') {
      return {
        label: lbl,
        classes: 'border-[#D96846]/40 bg-[#D96846]/12 text-[#D96846]',
        Icon: CheckCircle2,
      };
    }
    if (lbl === 'Pending') {
      return {
        label: lbl,
        classes: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
        Icon: TriangleAlert,
      };
    }
    if (lbl === 'Failed') {
      return {
        label: lbl,
        classes: 'border-rose-400/45 bg-rose-500/15 text-[#B91C1C]',
        Icon: ShieldAlert,
      };
    }
    return {
      label: 'Not Configured',
      classes: 'border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]',
      Icon: TriangleAlert,
    };
  }

  const state: GeminiConnectionState | undefined = readiness.connectionState;
  if (state === 'connected') {
    return {
      label: labels?.ready ?? 'Connected',
      classes: 'border-[#D96846]/40 bg-[#D96846]/12 text-[#D96846]',
      Icon: CheckCircle2,
    };
  }
  if (state === 'missing_key') {
    return {
      label: 'Not Configured',
      classes: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
      Icon: TriangleAlert,
    };
  }
  if (state === 'invalid_key' || state === 'api_error') {
    return {
      label: 'Failed',
      classes: 'border-rose-400/45 bg-rose-500/15 text-[#B91C1C]',
      Icon: ShieldAlert,
    };
  }

  if (readiness.configured) {
    return {
      label: labels?.ready ?? 'Connected',
      classes: 'border-[#D96846]/40 bg-[#D96846]/12 text-[#D96846]',
      Icon: CheckCircle2,
    };
  }

  if (readiness.status === 'degraded') {
    return {
      label: labels?.degraded ?? 'Failed',
      classes: 'border-rose-400/45 bg-rose-500/15 text-[#B91C1C]',
      Icon: ShieldAlert,
    };
  }

  return {
    label: labels?.unconfigured ?? 'Not Configured',
    classes: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
    Icon: TriangleAlert,
  };
}

function ServiceRow({
  name,
  readiness,
  labels,
}: {
  name: string;
  readiness: ServiceReadiness;
  labels?: { ready?: string; unconfigured?: string; degraded?: string };
}) {
  const { label, classes, Icon } = getStatusBadgeConfig(readiness, labels);

  return (
    <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/80 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-display text-sm font-semibold text-[#2F3020]">{name}</span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${classes}`}
        >
          <Icon className="h-3 w-3" />
          {label}
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-[#636553]">{readiness.detail}</p>
      {readiness.model && readiness.checkedAt && (
        <p className="mt-1.5 font-mono text-[10px] text-[#636553]/80">
          Model: {readiness.model} · Verified {new Date(readiness.checkedAt).toLocaleTimeString()}
        </p>
      )}
    </div>
  );
}

export function SystemDrawer({
  open,
  onClose,
  health,
  loading,
  error,
  onRefresh,
}: SystemDrawerProps) {
  const clientFirebaseReady = isFirebaseClientConfigured();

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#2F3020]/30 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            aria-label="System Readiness Diagnostics"
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#D96846]/30 bg-[#FFFFFF]/95 p-6 backdrop-blur-2xl shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-4">
              <div className="flex items-center gap-2.5">
                <Server className="h-5 w-5 text-[#D96846]" />
                <div>
                  <h3 className="font-display text-lg font-bold text-[#2F3020]">
                    System Readiness
                  </h3>
                  <p className="font-mono text-[11px] text-[#636553]">
                    Live /api/health diagnostics
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close system diagnostics"
                className="rounded-lg border border-[#E5E0D8] p-1.5 text-[#636553] transition-colors hover:border-[#D96846]/50 hover:text-[#2F3020] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 flex-1 space-y-3.5 overflow-y-auto pr-1">
              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-[#B91C1C]">
                  <p className="font-semibold">Backend Unreachable</p>
                  <p className="mt-1 text-[#B91C1C]/80">{error}</p>
                </div>
              )}

              {health && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/80 p-3">
                      <p className="font-mono text-[10px] uppercase text-[#636553]">Environment</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-[#2F3020]">
                        {health.environment}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/80 p-3">
                      <p className="font-mono text-[10px] uppercase text-[#636553]">Uptime</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-[#D96846]">
                        {health.uptimeSeconds}s
                      </p>
                    </div>
                  </div>

                  <ServiceRow name="Gemini API" readiness={health.capabilities.gemini} />
                  {health.capabilities.pdfExtraction && (
                    <ServiceRow
                      name="PDF Extraction & OCR"
                      readiness={health.capabilities.pdfExtraction}
                      labels={{ ready: 'Working' }}
                    />
                  )}
                  <ServiceRow
                    name="Embedding Model"
                    readiness={health.capabilities.embeddingModel}
                    labels={{ ready: 'Connected' }}
                  />
                  <ServiceRow
                    name="Embedding Generation"
                    readiness={health.capabilities.embeddingGeneration}
                    labels={{ ready: 'Working' }}
                  />
                  <ServiceRow
                    name="Firestore Vector Storage"
                    readiness={health.capabilities.vectorStorage}
                    labels={{ ready: 'Working' }}
                  />
                  <ServiceRow
                    name="Vector Search"
                    readiness={health.capabilities.vectorSearch}
                    labels={{ ready: 'Connected', degraded: 'Working', unconfigured: 'Pending' }}
                  />
                  <ServiceRow
                    name="Vector Index"
                    readiness={health.capabilities.vectorIndex}
                    labels={{ ready: 'Connected', unconfigured: 'Pending', degraded: 'Failed' }}
                  />
                  <ServiceRow name="RAG Pipeline" readiness={health.capabilities.rag} />
                  <ServiceRow name="Firebase Admin SDK" readiness={health.capabilities.firebase} />
                  <ServiceRow name="Cloud Firestore (Read / Write)" readiness={health.capabilities.firestore} />
                  <ServiceRow name="Firebase ID Token Auth" readiness={health.capabilities.auth} />

                  {health.vectorIndexCommand && (
                    <div className="rounded-xl border border-amber-400/35 bg-amber-400/10 p-3.5 text-[11px] text-amber-100">
                      <p className="font-semibold">Native Vector Index: Pending Deployment</p>
                      <p className="mt-1 text-amber-200/85">
                        Cosine-similarity RAG fallback is active. To deploy native Firestore{' '}
                        <code className="text-[#2F3020]">findNearest()</code> indexing on{' '}
                        <code className="text-[#2F3020]">chunks.embedding</code>, run with Project Owner / Index Admin CLI:
                      </p>
                      <pre className="mt-2 overflow-x-auto rounded-lg border border-[#E5E0D8] bg-[#F7F5F1] p-2 font-mono text-[10px] text-[#D96846]">
                        {health.vectorIndexCommand}
                      </pre>
                    </div>
                  )}
                </>
              )}

              <div className="rounded-xl border border-[#E5E0D8] bg-[#F7F5F1]/80 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[#2F3020]">
                    Frontend Firebase Client SDK
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                      clientFirebaseReady
                        ? 'border-[#D96846]/35 bg-[#D96846]/10 text-[#D96846]'
                        : 'border-[#E5E0D8] bg-[#FFFFFF]/85 text-[#636553]'
                    }`}
                  >
                    {clientFirebaseReady ? 'Connected' : 'Not Configured'}
                  </span>
                </div>
                <p className="mt-2 text-xs text-[#636553]">
                  Client auth keys live in <code className="text-[#2F3020]">apps/web/.env</code>.
                  Gemini API keys remain strictly isolated on the backend.
                </p>
              </div>
            </div>

            <div className="mt-5 border-t border-[#E5E0D8] pt-4">
              <NeonButton
                variant="secondary"
                className="w-full"
                onClick={onRefresh}
                disabled={loading}
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                <span>{loading ? 'Refreshing...' : 'Re-check Backend Health'}</span>
              </NeonButton>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
