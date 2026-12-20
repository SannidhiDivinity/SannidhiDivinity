import type { Metadata, Viewport } from 'next';
import { Noto_Sans, Noto_Serif } from 'next/font/google';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { SkipLink } from '@/components/ui/skip-link';
import { ToastProvider } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import './globals.css';

const notoSerif = Noto_Serif({
  subsets: ['latin'],
  weight: ['600', '700'],
  display: 'swap',
  variable: '--font-noto-serif',
});

const notoSans = Noto_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  variable: '--font-noto-sans',
});

export const metadata: Metadata = {
  title: {
    template: messages.meta.titleTemplate,
    default: messages.meta.defaultTitle,
  },
  description: messages.meta.description,
  applicationName: messages.brand.name,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#800014',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading request headers makes every page render per request, so Next can stamp the proxy's
  // per-request CSP nonce (x-nonce / Content-Security-Policy request headers) on its scripts (NFR-S4).
  await headers();
  return (
    <html lang="en" className={`${notoSerif.variable} ${notoSans.variable}`}>
      <body className="flex min-h-dvh flex-col bg-ivory-50 font-sans text-ink-900 antialiased">
        <SkipLink />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
