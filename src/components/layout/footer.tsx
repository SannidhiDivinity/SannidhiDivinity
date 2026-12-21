import { messages } from '@/lib/i18n/messages/en';

/** Footer (maroon-800, mockup). Link placeholders stay hidden until real pages exist. */
export function Footer() {
  return (
    <footer className="surface-maroon mt-auto bg-maroon-800 text-ivory-50">
      <div className="mx-auto flex max-w-content flex-col gap-2 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG */}
          <img src="/brand/mark.svg" alt="" width={32} height={32} className="size-8" />
          <p className="font-serif text-h3 font-bold">{messages.brand.name}</p>
        </div>
        <p className="text-small text-gold-400">{messages.brand.tagline}</p>
        <p className="text-small">{messages.footer.copyright}</p>
      </div>
    </footer>
  );
}
