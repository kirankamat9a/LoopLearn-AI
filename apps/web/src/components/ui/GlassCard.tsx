import { motion, type HTMLMotionProps } from 'framer-motion';
import type { ReactNode } from 'react';

interface GlassCardProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
  elevated?: boolean;
  interactive?: boolean;
  className?: string;
}

export function GlassCard({
  children,
  elevated = false,
  interactive = false,
  className = '',
  ...rest
}: GlassCardProps) {
  return (
    <motion.div
      whileHover={interactive ? { y: -3, transition: { duration: 0.22, ease: 'easeOut' } } : undefined}
      className={`relative overflow-hidden rounded-2xl ${
        elevated ? 'glass-panel-elevated' : 'glass-panel'
      } ${interactive ? 'transition-all duration-300 hover:border-[#D96846]/50 hover:shadow-md' : ''} ${className}`}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
