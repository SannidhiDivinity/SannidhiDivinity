// FR-2 / AC-5: only same-origin relative paths survive; everything else becomes '/'.
const MAX_LENGTH = 512;
const SAME_ORIGIN_PATH = /^\/(?!\/|\\)/;
// Browsers strip ASCII control characters from Location values, so '/\t/evil.example' would
// become the protocol-relative '//evil.example'.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isSafePath(v: string): boolean {
  return SAME_ORIGIN_PATH.test(v) && !CONTROL_CHARS.test(v);
}

export function safeNext(v?: string | null): string {
  if (!v || v.length > MAX_LENGTH) return '/';
  if (!isSafePath(v)) return '/';
  // A path that decodes to '//host' or '/\host' (e.g. '/%2F/evil.example') is refused too, in case
  // anything downstream decodes it before redirecting.
  let decoded: string;
  try {
    decoded = decodeURIComponent(v);
  } catch {
    return '/';
  }
  return isSafePath(decoded) ? v : '/';
}
