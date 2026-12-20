// Local mail catcher client (spec Part C §4, NFR-PR3). Only for @local-mail tests on an ephemeral stack:
// Supabase CLI routes every auth email there; nothing reaches a real inbox.
// MAILPIT_URL comes from `supabase status -o env` (CI exports it); default = CLI default port.
// Mailpit HTTP API v1: GET /api/v1/search?query=…, DELETE /api/v1/search?query=…, GET /api/v1/message/{ID}.

export function mailpitUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.MAILPIT_URL || env.INBUCKET_URL || 'http://127.0.0.1:54324').replace(/\/+$/, '');
}

type Summary = { ID: string; Created: string; To: { Address: string }[] };
type SearchResult = { messages: Summary[] | null };
type Message = { ID: string; Text?: string; HTML?: string; Subject?: string };

const toQuery = (email: string) => encodeURIComponent(`to:"${email.toLowerCase()}"`);

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${mailpitUrl()}${path}`, init);
  if (!res.ok) throw new Error(`Mailpit ${init?.method ?? 'GET'} ${path} → HTTP ${res.status}`);
  const text = await res.text();
  // Mailpit answers DELETE with plain-text "ok", not JSON.
  if (!text || !(res.headers.get('content-type') ?? '').includes('json')) return {} as T;
  return JSON.parse(text) as T;
}

/** Deletes every message to this address, so the next poll only sees new mail. */
export async function deleteMessagesTo(email: string): Promise<void> {
  await api(`/api/v1/search?query=${toQuery(email)}`, { method: 'DELETE' });
}

export async function messagesTo(email: string): Promise<Summary[]> {
  const res = await api<SearchResult>(`/api/v1/search?query=${toQuery(email)}`);
  return res.messages ?? [];
}

export type SignInEmail = { code: string; link: string; text: string; html: string };

// Not preceded by '#' (hex colours in the HTML template) or a word character.
const CODE = /(?<![#\w])(\d{6})(?!\w)/;
const CONFIRM_LINK = /https?:\/\/[^\s"'<>]+\/auth\/confirm\?[^\s"'<>]+/;

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&#x3D;|&#61;/g, '=').replace(/&quot;/g, '"');
}

/** Pulls the 6-digit code and the /auth/confirm link out of a sign-in email (template: supabase/templates/magic-link.html). */
export function parseSignInEmail(text: string, html: string): SignInEmail {
  const body = `${text}\n${decodeEntities(html)}`;
  const code = body.match(CODE)?.[1];
  const link = body.match(CONFIRM_LINK)?.[0];
  if (!code) throw new Error('sign-in email holds no 6-digit code');
  if (!link) throw new Error('sign-in email holds no /auth/confirm link');
  return { code, link: decodeEntities(link), text, html };
}

/**
 * Polls until a message to `email` created at or after `since` arrives, then returns its code and link.
 * Call deleteMessagesTo(email) before requesting the code.
 */
export async function waitForSignInEmail(
  email: string,
  opts: { since?: Date; timeoutMs?: number; intervalMs?: number } = {},
): Promise<SignInEmail> {
  const since = (opts.since?.getTime() ?? 0) - 1000; // allow 1 s clock skew between runner and stack
  const deadline = Date.now() + (opts.timeoutMs ?? 15_000);
  while (Date.now() < deadline) {
    const fresh = (await messagesTo(email))
      .filter((m) => new Date(m.Created).getTime() >= since)
      .sort((a, b) => new Date(b.Created).getTime() - new Date(a.Created).getTime());
    if (fresh.length > 0) {
      const msg = await api<Message>(`/api/v1/message/${fresh[0].ID}`);
      return parseSignInEmail(msg.Text ?? '', msg.HTML ?? '');
    }
    await new Promise((r) => setTimeout(r, opts.intervalMs ?? 250));
  }
  throw new Error(`no sign-in email for ${email} within ${opts.timeoutMs ?? 15_000} ms`);
}

/** Number of messages to `email` (used to prove that a refused request sent nothing). */
export async function countMessagesTo(email: string): Promise<number> {
  return (await messagesTo(email)).length;
}
