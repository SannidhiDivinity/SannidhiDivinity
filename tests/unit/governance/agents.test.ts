// Step 18 — governance files (spec §6.8, CLAUDE.md "Role orchestration", architecture "Release & regression
// policy"). Static checks on files the builder writes:
//   .claude/agents/{planner,architect,designer,tester,builder,verifier,reviewer}.md
//       frontmatter (between `---` lines): name (= file name), description, model: claude-opus-5-5, tools
//       (comma list or YAML list). verifier/reviewer: only Read, Grep, Glob, Bash. Body copies the CLAUDE.md
//       boundaries (test paths, 3 fix attempts → `Blocked - needs <role>`, handoff = plan.md session log).
//   .claude/settings.json  hooks.PreToolUse[] { matcher: "Bash", hooks: [{ type: "command", command: …production-gate.sh }] }
//   REVIEW.md              reviewer checklist (§6.8 + "no @writes test runs hosted")
//   sdlc/releases/README.md release record template + evidence layout
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseYaml, type YamlValue } from '../../fixtures/parse/yaml';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const AGENTS = ['planner', 'architect', 'designer', 'tester', 'builder', 'verifier', 'reviewer'] as const;
const READ_ONLY = ['verifier', 'reviewer'] as const;
const WRITE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const TEST_PATH_GLOBS = ['**/*.test.ts', 'tests/**', 'e2e/**', 'supabase/tests/**'];

const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');
const agentPath = (name: string): string => `.claude/agents/${name}.md`;

type Agent = { front: Record<string, YamlValue>; body: string };

function parseAgent(name: string): Agent {
  const text = read(agentPath(name));
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  expect(m, `${name}: frontmatter between --- lines`).not.toBeNull();
  const front = parseYaml(m?.[1] ?? '');
  return { front: (front && typeof front === 'object' && !Array.isArray(front) ? front : {}) as Record<string, YamlValue>, body: m?.[2] ?? '' };
}

function toolsOf(a: Agent): string[] {
  const t = a.front.tools;
  if (Array.isArray(t)) return t.map((x) => String(x).trim());
  return String(t ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

describe('.claude/agents (spec §6.8)', () => {
  it.each(AGENTS)('GOV %s.md exists', (name) => {
    expect(existsSync(join(ROOT, agentPath(name)))).toBe(true);
  });

  it.each(AGENTS)('GOV %s frontmatter: name, description, model claude-opus-5-5, tools', (name) => {
    const a = parseAgent(name);
    expect(a.front.name).toBe(name);
    expect(String(a.front.description ?? '').trim().length).toBeGreaterThan(20);
    expect(a.front.model).toBe('claude-opus-5-5');
    expect(toolsOf(a).length).toBeGreaterThan(0);
  });

  it.each(READ_ONLY)('GOV %s is read-only: Read, Grep, Glob and Bash only', (name) => {
    const tools = toolsOf(parseAgent(name));
    for (const t of tools) expect(['Read', 'Grep', 'Glob', 'Bash'], t).toContain(t);
    for (const t of ['Read', 'Grep', 'Glob', 'Bash']) expect(tools).toContain(t);
    for (const t of WRITE_TOOLS) expect(tools).not.toContain(t);
  });

  it.each(READ_ONLY)('GOV %s body limits Bash to the verification commands and forbids edits', (name) => {
    const body = parseAgent(name).body;
    for (const cmd of ['npm run lint', 'npm run typecheck', 'npm run test', 'npm run test:db', 'npm run test:e2e', 'npm run build']) {
      expect(body, cmd).toContain(cmd);
    }
    expect(body).toMatch(/read-only/i);
  });

  it.each(['builder', 'tester'])('GOV %s can edit files (Edit/Write tools)', (name) => {
    const tools = toolsOf(parseAgent(name));
    expect(tools).toContain('Edit');
    expect(tools).toContain('Write');
  });

  it('GOV builder body: never edits test paths, max 3 fix attempts, then `Blocked - needs <role>`', () => {
    const body = parseAgent('builder').body;
    for (const g of TEST_PATH_GLOBS) expect(body, g).toContain(g);
    expect(body).toMatch(/\b(never|must not|do not)\b[^\n]*\b(edit|change|write)\w*\b[^\n]*test/i);
    expect(body).toMatch(/\b3\b[^\n]*(fix )?attempts?|three[^\n]*attempts?/i);
    expect(body).toContain('Blocked - needs <role>');
    expect(body).toMatch(/approved steps?/i);
  });

  it('GOV tester body: never edits source; writes only test paths', () => {
    const body = parseAgent('tester').body;
    expect(body).toMatch(/\b(never|must not|do not)\b[^\n]*\b(edit|change|write)\w*\b[^\n]*source/i);
    for (const g of TEST_PATH_GLOBS) expect(body, g).toContain(g);
  });

  it('GOV reviewer body points at REVIEW.md', () => {
    expect(parseAgent('reviewer').body).toContain('REVIEW.md');
  });

  it('GOV architect body names its scope: spec technical sections, architecture.md, locks', () => {
    const body = parseAgent('architect').body;
    expect(body).toContain('architecture.md');
    expect(body).toMatch(/lock/i);
  });

  it.each(AGENTS)('GOV %s body: handoff is the plan.md session log; never edit a test to make it pass', (name) => {
    const body = parseAgent(name).body;
    expect(body).toContain('plan.md');
    expect(body).toMatch(/session log/i);
    if (name !== 'designer' && name !== 'planner') expect(body).toMatch(/never (edit|weaken|delete)[^\n]*test/i);
  });

  it.each(AGENTS)('GOV %s holds no secret-shaped value', (name) => {
    const text = read(agentPath(name));
    expect(text).not.toMatch(/eyJ[\w-]{20,}\.[\w-]{20,}/);
    expect(text).not.toMatch(/sb_(secret|publishable)_[\w-]{10,}/);
  });
});

describe('.claude/settings.json (spec §6.8)', () => {
  const settings = (): { hooks?: { PreToolUse?: { matcher?: string; hooks?: { type?: string; command?: string }[] }[] } } =>
    JSON.parse(read('.claude/settings.json'));

  it('GOV registers production-gate.sh as a PreToolUse command hook on Bash', () => {
    const entries = settings().hooks?.PreToolUse ?? [];
    const bash = entries.filter((e) => e.matcher === 'Bash');
    expect(bash.length).toBeGreaterThan(0);
    const cmds = bash.flatMap((e) => e.hooks ?? []).filter((h) => h.type === 'command').map((h) => String(h.command));
    expect(cmds.some((c) => c.includes('.claude/hooks/production-gate.sh'))).toBe(true);
  });

  it('GOV hook command is project-relative ($CLAUDE_PROJECT_DIR), not an absolute machine path', () => {
    const cmds = (settings().hooks?.PreToolUse ?? []).flatMap((e) => e.hooks ?? []).map((h) => String(h.command));
    const gate = cmds.find((c) => c.includes('production-gate.sh')) ?? '';
    expect(gate).toMatch(/CLAUDE_PROJECT_DIR/);
    expect(gate).not.toMatch(/\/home\/|\/Users\//);
  });
});

describe('REVIEW.md (spec §6.8)', () => {
  const review = (): string => read('REVIEW.md');

  it('GOV REVIEW.md exists with a checklist', () => {
    expect(existsSync(join(ROOT, 'REVIEW.md'))).toBe(true);
    expect((review().match(/^\s*- \[ \]/gm) ?? []).length).toBeGreaterThanOrEqual(10);
  });

  it.each([
    ['AC → test → result table', /AC\s*(→|->)\s*test\s*(→|->)\s*result/i],
    ['RLS on every new table, grants explicit', /RLS[^\n]*every[^\n]*table/i],
    ['explicit grants', /grant/i],
    ['definer functions with search_path', /search_path\s*=\s*''/],
    ['service-role import boundary', /service[- ]role[^\n]*(scripts\/|admin\.ts)/i],
    ['server/supabase/admin.ts named', /server\/supabase\/admin\.ts/],
    ['error format', /\{\s*error:\s*\{\s*code,\s*message/],
    ['no PII in logs and fixtures', /PII[^\n]*(logs?|fixtures?)/i],
    ['360 px screenshot', /360\s*px/i],
    ['no test edited to pass', /no test[^\n]*(edited|weakened|changed)[^\n]*pass/i],
    ['test-path diff reviewed separately', /test path/i],
    ['evidence artifact link', /evidence[^\n]*(artifact|link)/i],
    ['no @writes test runs hosted', /@writes[^\n]*hosted|hosted[^\n]*@writes/i],
  ] as const)('GOV REVIEW.md covers: %s', (_label, pattern) => {
    expect(review()).toMatch(pattern);
  });
});

describe('sdlc/releases/README.md (spec §6.8, architecture release policy 3–4)', () => {
  const readme = (): string => read('sdlc/releases/README.md');

  it('GOV releases README exists', () => {
    expect(existsSync(join(ROOT, 'sdlc/releases/README.md'))).toBe(true);
  });

  it.each([
    ['record file name <Rn>.md', /<Rn>\.md/],
    ['evidence layout <Rn>/evidence/', /<Rn>\/evidence\//],
    ['features', /features/i],
    ['main sha', /main[^\n]*sha/i],
    ['staging run link', /staging[^\n]*run[^\n]*link|staging[^\n]*link/i],
    ['regression summary', /regression summary/i],
    ['manual checklist', /manual checklist/i],
    ['Raja sign-off date', /Raja[^\n]*sign-off[^\n]*date|sign-off[^\n]*Raja[^\n]*date/i],
    ['90-day evidence retention', /90[- ]day|90 days/i],
    ['prod: smoke only, no data-writing tests', /smoke/i],
  ] as const)('GOV template covers: %s', (_label, pattern) => {
    expect(readme()).toMatch(pattern);
  });

  it('GOV template has a fenced record skeleton with a heading for the release', () => {
    expect(readme()).toMatch(/```[\s\S]*#\s*(Release\s*)?<Rn>[\s\S]*```/);
  });
});
