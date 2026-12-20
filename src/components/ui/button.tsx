import type { ButtonHTMLAttributes } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { SpinnerIcon } from './icons';

export type ButtonVariant = 'primary' | 'secondary' | 'gold' | 'destructive' | 'ghost';

/** Shared look so links styled as buttons match <Button>. */
export const buttonBase =
  'relative inline-flex min-h-12 min-w-11 items-center justify-center gap-2 rounded-full px-6 py-2 text-body font-semibold ' +
  'transition-colors duration-150 ease-out motion-reduce:transition-none ' +
  'disabled:cursor-not-allowed aria-busy:cursor-progress lg:min-h-11';

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-maroon-700 text-white hover:bg-maroon-600 active:bg-maroon-800 disabled:bg-maroon-600',
  secondary:
    'border-[1.5px] border-gold-400 bg-ivory-50 text-maroon-700 hover:bg-ivory-100 active:bg-maroon-50',
  gold: 'bg-gold-400 text-ink-900 hover:bg-gold-500 active:bg-gold-500',
  destructive: 'bg-error text-white hover:bg-maroon-700 active:bg-maroon-800',
  ghost: 'bg-transparent text-maroon-700 hover:bg-maroon-50 active:bg-ivory-100',
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  /** Busy state: keeps the idle label (hidden) so the width does not jump, disables only this button. */
  loading?: boolean;
  /** Text shown while loading; defaults to "Loading…". */
  loadingText?: string;
};

export function Button({
  variant = 'primary',
  loading = false,
  loadingText,
  type = 'button',
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonBase, buttonVariants[variant], className)}
      {...rest}
    >
      {/* Idle label stays (transparent) so the width does not jump; the accessible name becomes
          "<label> Loading…", consistent in every browser. */}
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>
        {children}
      </span>
      {loading ? (
        <span className="absolute inset-0 inline-flex items-center justify-center gap-2 whitespace-nowrap px-2">
          <span aria-hidden="true" className="inline-flex motion-reduce:hidden">
            <SpinnerIcon width={18} height={18} className="animate-spin" />
          </span>
          <span>{loadingText ?? messages.common.loading}</span>
        </span>
      ) : null}
    </button>
  );
}
