import { cn } from '@/lib/cn';

/** Short gold-500 rule beside section titles (mockup pattern 6). Decorative. */
export function GoldRule({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('hidden h-0.5 w-12 shrink-0 bg-gold-500 sm:block lg:w-16', className)} />;
}

/** Kolam-style motif in currentColor (callers pass a gold text colour). Always decorative. */
export function Kolam({ className }: { className?: string }) {
  const dots = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if ((r + c) % 2 === 0) dots.push(<circle key={`${r}-${c}`} cx={40 + c * 30} cy={40 + r * 30} r="3" />);
    }
  }
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false" className={cn(className)} fill="none" stroke="currentColor">
      <g strokeWidth="2.5" strokeLinecap="round">
        <path d="M100 10 L190 100 L100 190 L10 100 Z" />
        <path d="M100 40 L160 100 L100 160 L40 100 Z" />
        <path d="M100 25 C130 55 145 70 175 100 C145 130 130 145 100 175 C70 145 55 130 25 100 C55 70 70 55 100 25 Z" opacity="0.6" />
        <circle cx="100" cy="100" r="22" />
        <path d="M100 78 C108 90 108 110 100 122 C92 110 92 90 100 78 Z" />
        <path d="M78 100 C90 92 110 92 122 100 C110 108 90 108 78 100 Z" />
      </g>
      <g fill="currentColor" stroke="none">{dots}</g>
    </svg>
  );
}
