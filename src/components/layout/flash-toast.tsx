'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useToast } from '@/components/ui/toast';
import { FLASH_COOKIE, FLASH_MESSAGES, parseFlash } from '@/lib/flash';

// Ids already shown in this tab, so a re-render or a remount never repeats a toast.
const shown = new Set<string>();

function readFlashCookie(): string | null {
  const entry = document.cookie.split('; ').find((c) => c.startsWith(`${FLASH_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(FLASH_COOKIE.length + 1)) : null;
}

/**
 * Shows the one-shot sign-in / sign-out flash as a toast (A11Y-11) and deletes the cookie, so a reload
 * never shows it again. `initial` is the value the server saw; the cookie is re-checked after navigation.
 */
export function FlashToast({ initial }: { initial?: string | null }) {
  const toast = useToast();
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    const flash = parseFlash(readFlashCookie()) ?? parseFlash(initial);
    if (!flash) return;
    document.cookie = `${FLASH_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
    if (shown.has(flash.id)) return;
    shown.add(flash.id);
    toast.show(FLASH_MESSAGES[flash.kind]);
  }, [initial, pathname, search, toast]);

  return null;
}
