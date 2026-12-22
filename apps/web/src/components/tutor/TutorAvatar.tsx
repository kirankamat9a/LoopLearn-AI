import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';

interface TutorAvatarProps {
  thinking: boolean;
  reducedMotion: boolean;
  size?: 'sm' | 'md';
}

export function TutorAvatar({ thinking, reducedMotion, size = 'md' }: TutorAvatarProps) {
  const dim = size === 'sm' ? 'h-9 w-9' : 'h-12 w-12';

  return (
    <div className={`relative flex shrink-0 items-center justify-center ${dim}`}>
      {/* Outer orbital ring */}
      <motion.div
        animate={
          reducedMotion
            ? undefined
            : {
                rotate: 360,
                scale: thinking ? [1, 1.08, 1] : 1,
              }
        }
        transition={{
          rotate: { duration: thinking ? 3.2 : 10, repeat: Infinity, ease: 'linear' },
          scale: { duration: 1.4, repeat: Infinity, ease: 'easeInOut' },
        }}
        className={`absolute inset-0 rounded-2xl border ${
          thinking
            ? 'border-[#D96846] shadow-[0_0_24px_-2px_rgba(217,104,70,0.85)]'
            : 'border-[#D96846]/55 shadow-[0_0_18px_-4px_rgba(217,104,70,0.6)]'
        }`}
      />

      {/* Inner neural core */}
      <div className="relative flex h-[80%] w-[80%] items-center justify-center rounded-xl bg-gradient-to-br from-[#D96846]/45 via-[#596235]/35 to-[#D96846]/45 backdrop-blur-md">
        <Sparkles
          className={`${size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} ${
            thinking ? 'text-[#D96846]' : 'text-[#2F3020]'
          }`}
        />
      </div>
    </div>
  );
}
