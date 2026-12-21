// Minimal YAML reader for GitHub workflow files (tester-owned helper; no YAML dependency in §6.1).
// Supports: block mappings and sequences (incl. sequences at the parent key's indent), `- key: v`
// items, block scalars (| and >, with chomping indicators), flow sequences/maps of scalars,
// single/double quoted strings, booleans, numbers, null, comments, and plain multi-line scalars.
// It is NOT a general YAML parser: anchors, tags and multi-document files are out of scope.
export type YamlValue = string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };

type Line = { indent: number; text: string };

function stripComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle) inDouble = !inDouble;
    else if (c === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).replace(/\s+$/, '');
    }
  }
  return raw.replace(/\s+$/, '');
}

function splitFlow(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  let quote: string | null = null;
  for (const c of inner) {
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    if (c === '[' || c === '{') depth++;
    if (c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (cur.trim() !== '') parts.push(cur.trim());
  return parts;
}

export function parseScalar(text: string): YamlValue {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
  }
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1).replace(/''/g, "'");
  if (t.startsWith('[') && t.endsWith(']')) return splitFlow(t.slice(1, -1)).map(parseScalar);
  if (t.startsWith('{') && t.endsWith('}') && !t.startsWith('{{')) {
    const obj: { [key: string]: YamlValue } = {};
    for (const part of splitFlow(t.slice(1, -1))) {
      const idx = part.indexOf(':');
      obj[String(parseScalar(part.slice(0, idx)))] = parseScalar(part.slice(idx + 1));
    }
    return obj;
  }
  return t;
}

/** Index of the `:` that separates key and value, or -1 if the text is not a `key:` line. */
function keySeparator(text: string): number {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (i === 0 && (c === '"' || c === "'")) {
      quote = c;
      continue;
    }
    if (c === '$' && text[i + 1] === '{') return -1; // expression before any key separator
    if (c === ':' && (i === text.length - 1 || text[i + 1] === ' ')) return i;
  }
  return -1;
}

export function parseYaml(source: string): YamlValue {
  const raw = source.replace(/\r\n/g, '\n').split('\n');
  let pos = 0;

  const peek = (): Line | null => {
    while (pos < raw.length) {
      const stripped = stripComment(raw[pos]);
      if (stripped.trim() === '' || stripped.trim() === '---') {
        pos++;
        continue;
      }
      return { indent: stripped.length - stripped.trimStart().length, text: stripped.trim() };
    }
    return null;
  };

  function blockScalar(header: string, parentIndent: number): string {
    const folded = header.startsWith('>');
    const keep = header.includes('+');
    const strip = header.includes('-');
    const lines: string[] = [];
    let blockIndent = -1;
    while (pos < raw.length) {
      const line = raw[pos];
      if (line.trim() === '') {
        lines.push('');
        pos++;
        continue;
      }
      const ind = line.length - line.trimStart().length;
      if (ind <= parentIndent) break;
      if (blockIndent < 0) blockIndent = ind;
      lines.push(line.slice(Math.min(blockIndent, ind)));
      pos++;
    }
    while (!keep && lines.length && lines[lines.length - 1] === '') lines.pop();
    let out = folded ? lines.join(' ').replace(/ {2,}/g, ' ') : lines.join('\n');
    if (!strip && out !== '') out += '\n';
    return out;
  }

  function valueAfterKey(rest: string, indent: number): YamlValue {
    if (/^[|>][+-]?$/.test(rest)) {
      pos++;
      return blockScalar(rest, indent);
    }
    if (rest === '') {
      pos++;
      const next = peek();
      if (!next) return null;
      if (next.indent > indent) return parseBlock(next.indent);
      if (next.indent === indent && next.text.startsWith('- ')) return parseBlock(indent);
      return null;
    }
    pos++;
    // plain multi-line scalar continuation
    let text = rest;
    for (;;) {
      const next = peek();
      if (!next || next.indent <= indent || keySeparator(next.text) >= 0 || next.text.startsWith('- ')) break;
      text += ' ' + next.text;
      pos++;
    }
    return parseScalar(text);
  }

  function parseMapping(indent: number, first?: string): { [key: string]: YamlValue } {
    const obj: { [key: string]: YamlValue } = {};
    let pending = first;
    for (;;) {
      let text: string;
      if (pending !== undefined) {
        text = pending;
        pending = undefined;
      } else {
        const line = peek();
        if (!line || line.indent !== indent || line.text.startsWith('- ')) break;
        text = line.text;
      }
      const sep = keySeparator(text);
      if (sep < 0) throw new Error(`yaml-lite: expected "key:" at line ${pos + 1}: ${text}`);
      const key = String(parseScalar(text.slice(0, sep)));
      obj[key] = valueAfterKey(text.slice(sep + 1).trim(), indent);
    }
    return obj;
  }

  function parseSequence(indent: number): YamlValue[] {
    const arr: YamlValue[] = [];
    for (;;) {
      const line = peek();
      if (!line || line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) break;
      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      const itemIndent = indent + 2;
      if (rest === '') {
        pos++;
        const next = peek();
        arr.push(next && next.indent > indent ? parseBlock(next.indent) : null);
      } else if (keySeparator(rest) >= 0 && !rest.startsWith('{') && !rest.startsWith('[')) {
        arr.push(parseMapping(itemIndent, rest));
      } else {
        pos++;
        arr.push(parseScalar(rest));
      }
    }
    return arr;
  }

  function parseBlock(indent: number): YamlValue {
    const line = peek();
    if (!line) return null;
    if (line.text === '-' || line.text.startsWith('- ')) return parseSequence(indent);
    return parseMapping(indent);
  }

  const first = peek();
  return first ? parseBlock(first.indent) : null;
}
