interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  description: string;
  align?: 'left' | 'center';
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  align = 'left',
}: SectionHeaderProps) {
  const alignment = align === 'center' ? 'text-center mx-auto items-center' : 'text-left items-start';

  return (
    <div className={`flex max-w-3xl flex-col gap-3 ${alignment}`}>
      <span className="inline-flex items-center gap-2 rounded-full border border-[#D96846]/35 bg-[#D96846]/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.2em] text-[#D96846]">
        {eyebrow}
      </span>
      <h2 className="font-display text-3xl font-bold tracking-tight text-[#2F3020] sm:text-4xl lg:text-[2.65rem] lg:leading-[1.12]">
        {title}
      </h2>
      <p className="text-base leading-relaxed text-[#636553] sm:text-lg">{description}</p>
    </div>
  );
}
