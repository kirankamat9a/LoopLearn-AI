export function AmbientBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#F7F5F1]"
    >
      {/* Subtle architectural perspective grid */}
      <div className="grid-horizon absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black_25%,transparent_82%)]" />

      {/* Soft Terracotta Wash */}
      <div
        className="absolute -left-52 -top-48 h-[640px] w-[640px] rounded-full opacity-[0.06] blur-[140px]"
        style={{
          background: 'radial-gradient(circle, #D96846 0%, rgba(217, 104, 70, 0) 70%)',
        }}
      />

      {/* Soft Lavender Grey Wash */}
      <div
        className="absolute -right-40 top-8 h-[560px] w-[560px] rounded-full opacity-[0.14] blur-[130px]"
        style={{
          background: 'radial-gradient(circle, #CDCBD6 0%, rgba(205, 203, 214, 0) 72%)',
        }}
      />

      {/* Soft Olive Wash */}
      <div
        className="absolute left-1/4 top-[42%] h-[620px] w-[620px] rounded-full opacity-[0.05] blur-[150px]"
        style={{
          background: 'radial-gradient(circle, #596235 0%, rgba(247, 245, 241, 0) 72%)',
        }}
      />
    </div>
  );
}
