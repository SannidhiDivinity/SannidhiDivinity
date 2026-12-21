import Link from 'next/link';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

/** Lotus mark (public/brand/mark.svg) + "Sannidhi" wordmark in Noto Serif, linking home. */
export function BrandLink({ tone = 'light', className }: { tone?: 'light' | 'dark'; className?: string }) {
  return (
    <Link
      href="/"
      aria-label={messages.brand.homeLinkLabel}
      className={cn('inline-flex min-h-11 items-center gap-2 rounded-control', className)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG; next/image adds nothing here */}
      <img src="/brand/mark.svg" alt="" width={44} height={44} className="size-10 shrink-0 sm:size-12" />
      <span
        className={cn(
          'font-serif text-[1.75rem] leading-none font-bold sm:text-[2.25rem]',
          tone === 'light' ? 'text-maroon-700' : 'text-ivory-50',
        )}
      >
        {messages.brand.name}
      </span>
    </Link>
  );
}
