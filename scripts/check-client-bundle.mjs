#!/usr/bin/env node
// AC-36 / NFR-S3: fail if the client bundle contains the service-role marker or a server key value.
// Usage: node scripts/check-client-bundle.mjs [dir]   (default: .next/static)
// Exit 0 clean · 1 on any hit (names files, never prints a key) · 1 when dir is missing (fails closed).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? '.next/static');

if (!existsSync(dir) || !statSync(dir).isDirectory()) {
  console.error(`check-client-bundle: directory not found: ${dir} (run \`npm run build\` first)`);
  process.exit(1);
}

/** @type {{ label: string, value: string }[]} */
const needles = [{ label: 'the literal "service_role"', value: 'service_role' }];
for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY']) {
  const value = process.env[name];
  if (value && value.trim().length > 0) needles.push({ label: `the value of ${name}`, value });
}

/** @param {string} d @returns {string[]} */
function walk(d) {
  const out = [];
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else if (st.isFile()) out.push(p);
  }
  return out;
}

const files = walk(dir);
const hits = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const n of needles) if (text.includes(n.value)) hits.push(`${relative(process.cwd(), file)}: contains ${n.label}`);
}

if (hits.length > 0) {
  console.error('check-client-bundle: server-only secrets found in the client bundle:');
  for (const h of hits) console.error(`  - ${h}`);
  process.exit(1);
}
console.log(`check-client-bundle: ok (${files.length} files scanned in ${relative(process.cwd(), dir) || dir})`);
