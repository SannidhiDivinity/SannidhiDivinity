import type { ReactNode } from 'react';
import { GoldRule } from '@/components/layout/decor';
import { cn } from '@/lib/cn';

type EmptyStateProps = {
  icon?: ReactNode;
  title: string;
  /** Heading level for the title; pages whose only content is the empty state use 1. */
  headingLevel?: 1 | 2 | 3;
  titleId?: string;
  /** Mockup section-title style: short gold rules either side of the title. */
  ruled?: boolean;
  text?: string;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
};

export function EmptyState({ icon, title, headingLevel = 2, titleId, ruled = false, text, action, children, className }: EmptyStateProps) {
  const Heading = `h${headingLevel}` as 'h1' | 'h2' | 'h3';
  return (
    <div className={cn('flex flex-col items-center gap-3 text-center', className)}>
      {icon ? (
        <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-ivory-50 text-gold-500">
          {icon}
        </span>
      ) : null}
      <div className="flex max-w-full items-center justify-center gap-3">
        {ruled ? <GoldRule /> : null}
        <Heading
          id={titleId}
          tabIndex={headingLevel === 1 ? -1 : undefined}
          className={cn(
            'font-serif font-bold text-maroon-700 focus:outline-none',
            headingLevel === 1 ? 'text-h1 lg:text-h1-lg' : headingLevel === 2 ? 'text-h2 lg:text-h2-lg' : 'text-h3',
          )}
        >
          {title}
        </Heading>
        {ruled ? <GoldRule /> : null}
      </div>
      {text ? <p className="max-w-prose text-ink-600">{text}</p> : null}
      {children}
      {action ? <div className="mt-2 flex flex-wrap justify-center gap-3">{action}</div> : null}
    </div>
  );
}
