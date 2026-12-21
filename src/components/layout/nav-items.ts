import { messages } from '@/lib/i18n/messages/en';

export type NavItem = { label: string; href?: string };

/**
 * Main nav (mockup order). Items without an href have not shipped yet: they render with a
 * "Coming soon" badge and no link, so the nav never has a dead link.
 */
export const mainNavItems: NavItem[] = [
  { label: messages.nav.home, href: '/' },
  { label: messages.nav.shop, href: '/shop' },
  { label: messages.nav.kits },
  { label: messages.nav.priest },
  { label: messages.nav.poojas },
  { label: messages.nav.festivals },
  { label: messages.nav.offers },
];
