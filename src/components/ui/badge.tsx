import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'gold' | 'maroon' | 'onMaroon' | 'success' | 'error';

const tones: Record<BadgeTone, string> = {
  gold: 'bg-ivory-100 text-gold-700 border border-line-soft',
  maroon: 'bg-maroon-50 text-maroon-700',
  onMaroon: 'bg-maroon-800 text-gold-400',
  success: 'bg-success-bg text-success',
  error: 'bg-error-bg text-error',
};

export function Badge({ tone = 'gold', className, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap', tones[tone], className)}
      {...rest}
    />
  );
}
