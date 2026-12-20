// FR-2 / AC-5: only same-origin relative paths survive; everything else becomes '/'.
const MAX_LENGTH = 512;
const SAME_ORIGIN_PATH = /^\/(?!\/|\\)/;
// Browsers strip ASCII control characters from Location values, so '/\t/evil.example' would
// become the protocol-relative '//evil.example'.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function safeNext(v?: string | null): string {
  if (!v || v.length > MAX_LENGTH) return '/';
  if (CONTROL_CHARS.test(v)) return '/';
  if (!SAME_ORIGIN_PATH.test(v)) return '/';
  return v;
}
