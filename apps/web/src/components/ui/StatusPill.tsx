interface StatusPillProps {
  label: string;
  tone?: 'cyan' | 'purple' | 'magenta' | 'amber' | 'muted';
  pulse?: boolean;
}

const toneMap: Record<NonNullable<StatusPillProps['tone']>, { dot: string; border: string; text: string }> = {
  cyan: {
    dot: 'bg-[#D96846] shadow-[0_0_10px_#D96846]',
    border: 'border-[#D96846]/35 bg-[#D96846]/10',
    text: 'text-[#D96846]',
  },
  purple: {
    dot: 'bg-[#D96846] shadow-[0_0_10px_#D96846]',
    border: 'border-[#D96846]/35 bg-[#D96846]/10',
    text: 'text-[#C6B3FF]',
  },
  magenta: {
    dot: 'bg-[#596235] shadow-[0_0_10px_#596235]',
    border: 'border-[#596235]/35 bg-[#596235]/10',
    text: 'text-[#E7B5FF]',
  },
  amber: {
    dot: 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.85)]',
    border: 'border-amber-400/35 bg-amber-400/10',
    text: 'text-amber-200',
  },
  muted: {
    dot: 'bg-[#636553]',
    border: 'border-[#636553]/25 bg-[#FFFFFF]/80',
    text: 'text-[#636553]',
  },
};

export function StatusPill({ label, tone = 'cyan', pulse = false }: StatusPillProps) {
  const styles = toneMap[tone];
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium backdrop-blur-md ${styles.border} ${styles.text}`}
    >
      <span className="relative flex h-2 w-2">
        {pulse && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${styles.dot}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${styles.dot}`} />
      </span>
      {label}
    </span>
  );
}
