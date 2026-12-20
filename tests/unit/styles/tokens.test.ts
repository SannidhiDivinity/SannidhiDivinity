// Step 2 — brand tokens (A11Y-9, NFR-A1, ui-reference.md "Colour tokens" from mockup-v1).
// src/styles/tokens.css is the only file that holds colour values. Every text/background pair the
// UI uses must meet WCAG 2.2 AA; gold-500 (saffron) is decorative only.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const TOKENS_PATH = join(ROOT, 'src/styles/tokens.css');

// Values sampled from Raja's mockup (sdlc/product/references/ui-reference.md).
const COLOURS: Record<string, string> = {
  'maroon-800': '#5C000E',
  'maroon-700': '#800014',
  'maroon-600': '#8C001C',
  'maroon-50': '#FBEFEF',
  'gold-400': '#F4C480',
  'gold-500': '#E89404',
  'gold-700': '#7A4E00',
  'ivory-50': '#FCF8F0',
  'ivory-100': '#FCECDC',
  white: '#FFFFFF',
  'ink-900': '#1C1714',
  'ink-600': '#5A4C44',
  'line-strong': '#8C7B6B',
  'line-soft': '#EAD9C0',
  success: '#1E6B3A',
  'success-bg': '#E8F3EC',
  error: '#B3261E',
  'error-bg': '#FCEBEA',
  warning: '#8A5A00',
  info: '#1D4F91',
};
const ALIASES: Record<string, string> = {
  maroon: 'maroon-700',
  'gold-light': 'gold-400',
  saffron: 'gold-500',
  'cream-100': 'ivory-100',
};

// [foreground, background] text pairs used by the UI (ui-reference.md contrast table) → ≥ 4.5:1.
const TEXT_PAIRS: Array<[string, string]> = [
  ['ink-900', 'ivory-50'], ['ink-900', 'ivory-100'],
  ['ink-600', 'ivory-50'], ['ink-600', 'ivory-100'], ['ink-600', 'white'],
  ['maroon-700', 'ivory-50'], ['maroon-700', 'ivory-100'], ['maroon-700', 'maroon-50'], ['maroon-700', 'white'],
  ['maroon-600', 'ivory-50'], ['maroon-600', 'ivory-100'],
  ['white', 'maroon-700'], ['white', 'maroon-600'], ['white', 'maroon-800'],
  ['ivory-50', 'maroon-700'],
  ['gold-400', 'maroon-700'], ['gold-400', 'maroon-800'],
  ['maroon-700', 'gold-400'], ['ink-900', 'gold-400'], ['ink-900', 'gold-500'],
  ['gold-700', 'ivory-50'], ['gold-700', 'ivory-100'],
  ['success', 'ivory-50'], ['error', 'ivory-50'], ['warning', 'ivory-50'], ['info', 'ivory-50'],
  ['success', 'ivory-100'], ['error', 'ivory-100'],
  ['success', 'success-bg'], ['error', 'error-bg'],
  ['white', 'error'],
];
// Non-text UI parts (input borders, focus rings) → ≥ 3:1.
const UI_PAIRS: Array<[string, string]> = [
  ['line-strong', 'ivory-50'], ['line-strong', 'ivory-100'], ['line-strong', 'white'],
  ['maroon-700', 'ivory-50'], // focus ring on light
  ['gold-400', 'maroon-700'], // focus ring on maroon
];

function readTokens(): Map<string, string> {
  const css = readFileSync(TOKENS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = new Map<string, string>();
  for (const m of css.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) vars.set(m[1], m[2].trim());
  return vars;
}

function resolve(vars: Map<string, string>, name: string, depth = 0): string | undefined {
  const raw = vars.get(name);
  if (raw === undefined || depth > 10) return raw;
  const ref = /^var\(--([a-z0-9-]+)\)$/i.exec(raw);
  return ref ? resolve(vars, ref[1], depth + 1) : raw;
}

function hex(vars: Map<string, string>, token: string): string {
  const v = resolve(vars, `color-${token}`);
  if (!v) throw new Error(`--color-${token} is not defined in src/styles/tokens.css`);
  let h = v.toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(h)) h = '#' + [...h.slice(1)].map((c) => c + c).join('');
  return h;
}

function luminance(h: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function walk(dir: string, ext: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p, ext) : ext.test(name) ? [p] : [];
  });
}

describe('A11Y-9 brand colour tokens', () => {
  it('A11Y-9 tokens.css is a Tailwind v4 @theme and globals.css imports it', () => {
    const css = readFileSync(TOKENS_PATH, 'utf8');
    expect(css).toMatch(/@theme\b/);
    const globals = readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8');
    expect(globals).toMatch(/@import\s+["'][^"']*tailwindcss["']/);
    expect(globals).toMatch(/@import\s+["'][^"']*styles\/tokens\.css["']/);
  });

  it.each(Object.entries(COLOURS))('A11Y-9 --color-%s = %s (mockup value)', (token, value) => {
    expect(hex(readTokens(), token)).toBe(value);
  });

  it.each(Object.entries(ALIASES))('A11Y-9 alias --color-%s resolves to --color-%s', (alias, target) => {
    const vars = readTokens();
    expect(hex(vars, alias)).toBe(hex(vars, target));
  });

  it.each(TEXT_PAIRS)('A11Y-9 text %s on %s meets 4.5:1', (fg, bg) => {
    const vars = readTokens();
    expect(contrast(hex(vars, fg), hex(vars, bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)('A11Y-9 UI part %s on %s meets 3:1', (fg, bg) => {
    const vars = readTokens();
    expect(contrast(hex(vars, fg), hex(vars, bg))).toBeGreaterThanOrEqual(3);
  });

  it('A11Y-9 the contrast helper matches the WCAG formula (sanity)', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#E89404', '#FCF8F0')).toBeLessThan(4.5); // why gold-500 is decorative only
  });
});

describe('A11Y-9 fonts, spacing and radius tokens', () => {
  it('A11Y-9 --font-serif starts with the next/font variable and falls back to Georgia, serif', () => {
    const v = resolve(readTokens(), 'font-serif') ?? '';
    expect(v).toMatch(/^var\(--font-[a-z0-9-]+\)/i);
    expect(v).toMatch(/Georgia/);
    expect(v).toMatch(/serif\s*$/);
  });

  it('A11Y-9 --font-sans starts with the next/font variable and falls back to system-ui, sans-serif', () => {
    const v = resolve(readTokens(), 'font-sans') ?? '';
    expect(v).toMatch(/^var\(--font-[a-z0-9-]+\)/i);
    expect(v).toMatch(/system-ui/);
    expect(v).toMatch(/sans-serif\s*$/);
  });

  it('A11Y-9 spacing base is 4 px and radii 8 px / 12 px exist', () => {
    const vars = readTokens();
    expect(['4px', '0.25rem']).toContain(vars.get('spacing'));
    const radii = [...vars.entries()].filter(([k]) => k.startsWith('radius')).map(([, v]) => v);
    expect(radii.some((v) => v === '8px' || v === '0.5rem')).toBe(true);
    expect(radii.some((v) => v === '12px' || v === '0.75rem')).toBe(true);
  });
});

describe('A11Y-9 token usage in source', () => {
  const sources = () => walk(join(ROOT, 'src'), /\.(tsx?|css|mjs)$/).filter((p) => p !== TOKENS_PATH);

  it('A11Y-9 no hex colour literals outside src/styles/tokens.css', () => {
    const HEX = /(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g;
    const offenders: string[] = [];
    for (const file of sources()) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (/themeColor/.test(line)) return; // <meta name="theme-color"> needs a literal
        for (const m of line.matchAll(HEX)) offenders.push(`${relative(ROOT, file)}:${i + 1} ${m[0]}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('A11Y-9 gold-500 / saffron is used as a text colour only on aria-hidden decoration', () => {
    const offenders: string[] = [];
    for (const file of sources().filter((p) => p.endsWith('.tsx'))) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/<[A-Za-z][^<>]*\btext-(?:gold-500|saffron)\b[^<>]*>/g)) {
        if (!/aria-hidden/.test(m[0])) offenders.push(`${relative(ROOT, file)}: ${m[0].slice(0, 120)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('A11Y-9 brand assets (ui-reference.md "Logo")', () => {
  it('A11Y-9 public/brand/logo.svg and mark.svg exist and name the brand Sannidhi', () => {
    const logo = readFileSync(join(ROOT, 'public/brand/logo.svg'), 'utf8');
    const mark = readFileSync(join(ROOT, 'public/brand/mark.svg'), 'utf8');
    expect(logo).toMatch(/<svg[\s>]/);
    expect(mark).toMatch(/<svg[\s>]/);
    expect(logo).toMatch(/Sannidhi/);
    expect(logo + mark).not.toMatch(/\bSanidhi\b/); // mockup typo; brand is Sannidhi
  });

  it('A11Y-9 the lotus mark is square and drawn in gold-500 #E89404', () => {
    const mark = readFileSync(join(ROOT, 'public/brand/mark.svg'), 'utf8');
    const vb = /viewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/.exec(mark);
    expect(vb, 'mark.svg needs a viewBox').not.toBeNull();
    expect(Number(vb![1])).toBe(Number(vb![2]));
    expect(mark.toUpperCase()).toContain('#E89404');
    expect(mark).not.toMatch(/Gradient/i);
  });
});
