// Minimal TOML reader for supabase/config.toml (tester-owned helper; no TOML dependency in §6.1).
// Supports: [table] and [a.b.c] headers ([[array]] headers are read as tables), bare/quoted/dotted
// keys, basic and literal strings, integers, floats, booleans, arrays (also multi-line) and inline
// tables. Out of scope: multi-line strings, dates.
export type TomlValue = string | number | boolean | TomlValue[] | { [key: string]: TomlValue };
export type TomlTable = { [key: string]: TomlValue };

function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#') return line.slice(0, i);
  }
  return line;
}

function splitTop(inner: string, sepChar: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      cur += c;
      if (c === '\\' && quote === '"') cur += inner[++i] ?? '';
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    if (c === '[' || c === '{') depth++;
    if (c === ']' || c === '}') depth--;
    if (c === sepChar && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (cur.trim() !== '') parts.push(cur.trim());
  return parts;
}

function parseKey(key: string): string[] {
  return splitTop(key, '.').map((k) => k.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1'));
}

export function parseTomlValue(text: string): TomlValue {
  const t = text.trim();
  if (t.startsWith('"')) return JSON.parse(t) as string;
  if (t.startsWith("'")) return t.slice(1, -1);
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t.startsWith('[')) return splitTop(t.slice(1, -1), ',').map(parseTomlValue);
  if (t.startsWith('{')) {
    const obj: TomlTable = {};
    for (const part of splitTop(t.slice(1, -1), ',')) {
      const eq = part.indexOf('=');
      setPath(obj, parseKey(part.slice(0, eq).trim()), parseTomlValue(part.slice(eq + 1)));
    }
    return obj;
  }
  const n = Number(t.replace(/_/g, ''));
  if (!Number.isNaN(n)) return n;
  throw new Error(`toml-lite: cannot parse value ${t}`);
}

function setPath(root: TomlTable, path: string[], value: TomlValue): void {
  let cur = root;
  for (const k of path.slice(0, -1)) {
    if (typeof cur[k] !== 'object' || cur[k] === null || Array.isArray(cur[k])) cur[k] = {};
    cur = cur[k] as TomlTable;
  }
  cur[path[path.length - 1]] = value;
}

function tableAt(root: TomlTable, path: string[]): TomlTable {
  let cur = root;
  for (const k of path) {
    if (typeof cur[k] !== 'object' || cur[k] === null || Array.isArray(cur[k])) cur[k] = {};
    cur = cur[k] as TomlTable;
  }
  return cur;
}

const bracketBalance = (s: string): number => {
  let depth = 0;
  let quote: string | null = null;
  for (const c of s) {
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
  }
  return depth;
};

export function parseToml(source: string): TomlTable {
  const root: TomlTable = {};
  let current = root;
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    let line = stripComment(lines[i]).trim();
    if (line === '') continue;
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (header) {
      current = tableAt(root, parseKey(header[1].trim()));
      continue;
    }
    while (bracketBalance(line) > 0 && i + 1 < lines.length) line += ' ' + stripComment(lines[++i]).trim();
    const eq = line.indexOf('=');
    if (eq < 0) throw new Error(`toml-lite: expected key = value at line ${i + 1}`);
    setPath(current, parseKey(line.slice(0, eq).trim()), parseTomlValue(line.slice(eq + 1)));
  }
  return root;
}
