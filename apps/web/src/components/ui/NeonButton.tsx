import { motion } from 'framer-motion';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface NeonButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
}

export function NeonButton({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...rest
}: NeonButtonProps) {
  const sizeClasses =
    size === 'sm'
      ? 'px-3.5 py-2 text-xs'
      : size === 'lg'
        ? 'px-6 py-3.5 text-sm md:text-base'
        : 'px-5 py-2.5 text-sm';

  const variantClasses =
    variant === 'primary'
      ? 'bg-[#D96846] text-white shadow-[0_6px_16px_-6px_rgba(217,104,70,0.55)] hover:bg-[#C75938] hover:shadow-[0_10px_22px_-6px_rgba(217,104,70,0.65)]'
      : variant === 'secondary'
        ? 'bg-[#596235] text-white border border-[#596235] hover:bg-[#49512B] shadow-xs'
        : 'bg-transparent text-[#636553] hover:text-[#2F3020] hover:bg-[#CDCBD6]/35';

  return (
    <motion.button
      type={type}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium tracking-tight transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D96846] ${sizeClasses} ${variantClasses} ${className}`}
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </motion.button>
  );
}
