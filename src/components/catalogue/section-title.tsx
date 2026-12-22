import type { ReactNode } from 'react';
import { GoldRule } from '@/components/layout/decor';
import { cn } from '@/lib/cn';

/** Mockup pattern 6: Noto Serif maroon h2, centred with gold rules, or left-aligned with an action on the right. */
export function SectionTitle({
  id,
  children,
  align = 'center',
  action,
  className,
}: {
  id: string;
  children: ReactNode;
  align?: 'center' | 'left';
  action?: ReactNode;
  className?: string;
}) {
  if (align === 'left') {
    return (
      <div className={cn('flex flex-wrap items-center justify-between gap-2', className)}>
        <h2 id={id} className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
          {children}
        </h2>
        {action}
      </div>
    );
  }
  return (
    <div className={cn('flex items-center justify-center gap-4', className)}>
      <GoldRule />
      <h2 id={id} className="text-center font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
        {children}
      </h2>
      <GoldRule />
    </div>
  );
}
