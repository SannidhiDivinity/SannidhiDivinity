// Step 18 — `.claude/hooks/production-gate.sh` (spec §6.8; CLAUDE.md "Never create or change a hosted
// Supabase project without Raja's explicit OK"; architecture "Code reaches prod only via … release gate").
// Executes the real hook with Claude Code PreToolUse JSON on stdin and checks its decision:
//   deny  → exit 2, reason on stderr (Claude Code blocks the call and shows the reason)
//   ask   → exit 0, stdout JSON { hookSpecificOutput: { hookEventName: 'PreToolUse',
//           permissionDecision: 'ask', permissionDecisionReason: <non-empty> } }
//   allow → exit 0, and stdout is empty or carries no 'deny'/'ask' decision
// Contract (builder): bash script, reads stdin with `jq -r .tool_input.command` (jq is on the runner);
// non-Bash tool calls are allowed; prod project ref comes from env SANNIDHI_PROD_REF (unset = rule off).
// deny:  vercel … --prod · vercel promote · gh workflow run regression… target=prod · any supabase/psql
//        command naming SANNIDHI_PROD_REF · git push whose destination ref is main (orchestrator, step 18).
// ask:   supabase db push (not --local) · supabase link · supabase config push · supabase migration repair ·
//        supabase secrets set · supabase projects … · vercel env add|rm · gh secret set ·
//        psql to *.supabase.co / *.pooler.supabase.com.
// Deny wins over ask (e.g. `supabase db push --project-ref <prod ref>`). Compound commands are checked as a whole.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const HOOK = join(ROOT, '.claude/hooks/production-gate.sh');
const PROD_REF = 'prodref0testonly';
const DEV_REF = 'devref0testonly';

type Run = { status: number | null; stdout: string; stderr: string };

function runHook(input: unknown, env: Record<string, string> = {}, cwd: string = ROOT): Run {
  const clean: Record<string, string | undefined> = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
  const r = spawnSync('bash', [HOOK], {
    cwd,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env: clean as NodeJS.ProcessEnv,
    encoding: 'utf8',
    timeout: 10_000,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const bash = (command: string) => ({
  session_id: 'test',
  hook_event_name: 'PreToolUse',
  tool_name: 'Bash',
  tool_input: { command, description: 'test' },
});

function decisionOf(stdout: string): string | undefined {
  const text = stdout.trim();
  if (!text) return undefined;
  try {
    const parsed = JSON.parse(text) as { hookSpecificOutput?: { permissionDecision?: string } };
    return parsed.hookSpecificOutput?.permissionDecision;
  } catch {
    return undefined;
  }
}

const WITH_PROD = { SANNIDHI_PROD_REF: PROD_REF };

const DENY: string[] = [
  'vercel --prod',
  'vercel deploy --prod --yes',
  'npx vercel --prod',
  'npm run build && vercel --prod',
  'vercel promote https://sannidhi-abc123.vercel.app',
  'gh workflow run regression.yml -f target=prod',
  'gh workflow run regression.yml --field target=prod',
  'gh workflow run regression -f target=prod -f base_url=https://example.com',
  `supabase db push --project-ref ${PROD_REF}`,
  `supabase link --project-ref ${PROD_REF}`,
  `psql "postgresql://postgres@db.${PROD_REF}.supabase.co:5432/postgres" -c 'select 1'`,
  'git push origin main',
  'git push -u origin main',
  'git push --force origin main',
  'git push origin HEAD:main',
  'git push origin refs/heads/main',
  'git status && git push origin main',
  // git global options before `push` (review fix): still a push to main, whatever the current branch.
  'git -C . push origin main',
  'git -c k=v push origin main',
  'git -c push.default=current push origin HEAD:main',
];

const ASK: string[] = [
  'supabase db push',
  'supabase db push --linked',
  `supabase db push --project-ref ${DEV_REF}`,
  `supabase link --project-ref ${DEV_REF}`,
  'supabase config push',
  'supabase migration repair --status applied 20261220000100',
  'supabase secrets set EXAMPLE_FLAG=1',
  'supabase projects list',
  'supabase projects create sannidhi-staging',
  'vercel env add NEXT_PUBLIC_SITE_URL preview',
  'vercel env rm NEXT_PUBLIC_SITE_URL preview',
  'gh secret set EXAMPLE_NAME',
  `psql "postgresql://postgres@db.${DEV_REF}.supabase.co:5432/postgres"`,
  'psql -h aws-0-ap-south-1.pooler.supabase.com -U postgres',
];

const ALLOW: string[] = [
  'npm run test',
  'npm run lint && npm run typecheck',
  'git status',
  'git push -u origin claude/project-thread-aw9dj1',
  'git push origin feature/main-menu',
  'git push origin maintenance',
  'supabase start',
  'supabase db start',
  'supabase test db',
  'supabase status -o env',
  'supabase db push --local',
  'supabase migration list --linked',
  'vercel env ls',
  'vercel --version',
  'gh workflow run regression.yml -f target=dev',
  'gh pr create --title x --body y',
  'psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -c "select 1"',
];

describe('production-gate.sh (spec §6.8)', () => {
  it('GOV hook exists, is a bash script and is executable', () => {
    expect(existsSync(HOOK)).toBe(true);
    expect(statSync(HOOK).mode & 0o111, 'executable bit').not.toBe(0);
  });

  it.each(DENY)('GOV deny (exit 2, reason on stderr): %s', (command) => {
    const r = runHook(bash(command), WITH_PROD);
    expect(r.status, `${command}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(2);
    expect(r.stderr.trim().length).toBeGreaterThan(0);
  });

  it.each(ASK)('GOV ask (exit 0, permissionDecision ask): %s', (command) => {
    const r = runHook(bash(command), WITH_PROD);
    expect(r.status, `${command}\nstderr: ${r.stderr}`).toBe(0);
    const out = JSON.parse(r.stdout.trim()) as {
      hookSpecificOutput: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string };
    };
    expect(out.hookSpecificOutput.hookEventName).toBe('PreToolUse');
    expect(out.hookSpecificOutput.permissionDecision).toBe('ask');
    expect(out.hookSpecificOutput.permissionDecisionReason.trim().length).toBeGreaterThan(0);
  });

  it.each(ALLOW)('GOV allow (exit 0, no decision): %s', (command) => {
    const r = runHook(bash(command), WITH_PROD);
    expect(r.status, `${command}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(0);
    expect(['deny', 'ask']).not.toContain(decisionOf(r.stdout));
  });

  it('GOV prod-ref rule is off when SANNIDHI_PROD_REF is unset (supabase command falls back to ask)', () => {
    const r = runHook(bash(`supabase db push --project-ref ${PROD_REF}`));
    expect(r.status).toBe(0);
    expect(decisionOf(r.stdout)).toBe('ask');
  });

  it('GOV deny wins over ask for a hosted-state command naming the prod ref', () => {
    expect(runHook(bash(`supabase secrets set EXAMPLE_FLAG=1 --project-ref ${PROD_REF}`), WITH_PROD).status).toBe(2);
  });

  it('GOV non-Bash tool calls are allowed', () => {
    const r = runHook({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/tmp/x' } }, WITH_PROD);
    expect(r.status).toBe(0);
    expect(['deny', 'ask']).not.toContain(decisionOf(r.stdout));
  });

  // Review fix: the current branch decides where HEAD / @ / a bare push go. Each case runs the hook inside a
  // throwaway git repo whose current branch is set by the test (the gate reads it with git in its cwd).
  describe('current branch (review fix)', () => {
    let root: string;
    const repos: Record<string, string> = {};
    const git = (cwd: string, ...args: string[]) => {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    };
    beforeAll(() => {
      root = mkdtempSync(join(tmpdir(), 'gate-branch-'));
      for (const branch of ['main', 'feature/x']) {
        const dir = join(root, branch.replace('/', '-'));
        git(root, 'init', '-q', dir);
        git(dir, 'checkout', '-q', '-b', branch);
        git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'init');
        repos[branch] = dir;
      }
    });
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it.each(['git push origin HEAD', 'git push origin @', 'git push -u origin HEAD', 'git push'])(
      'GOV deny on branch main: %s',
      (command) => {
        const r = runHook(bash(command), WITH_PROD, repos.main);
        expect(r.status, `${command}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(2);
        expect(r.stderr.trim().length).toBeGreaterThan(0);
      },
    );

    it.each(['git push origin HEAD', 'git push origin @', 'git push -u origin HEAD', 'git push'])(
      'GOV allow on a feature branch: %s',
      (command) => {
        const r = runHook(bash(command), WITH_PROD, repos['feature/x']);
        expect(r.status, `${command}\nstdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(0);
        expect(['deny', 'ask']).not.toContain(decisionOf(r.stdout));
      },
    );

    it.each(['git -C . push origin main', 'git -c k=v push origin main'])('GOV deny on a feature branch: %s', (command) => {
      expect(runHook(bash(command), WITH_PROD, repos['feature/x']).status).toBe(2);
    });
  });

  // Review fix: without jq the gate cannot read the command, so it must fail closed (deny), never allow.
  describe('jq missing (review fix)', () => {
    let bin: string;
    beforeAll(() => {
      bin = mkdtempSync(join(tmpdir(), 'gate-nojq-'));
      for (const dir of (process.env.PATH ?? '').split(delimiter)) {
        if (!dir || !existsSync(dir)) continue;
        let names: string[];
        try {
          names = readdirSync(dir);
        } catch {
          continue;
        }
        for (const name of names) {
          if (name === 'jq' || existsSync(join(bin, name))) continue;
          try {
            symlinkSync(join(dir, name), join(bin, name));
          } catch {
            /* name clash or unreadable entry: skip */
          }
        }
      }
    });
    afterAll(() => rmSync(bin, { recursive: true, force: true }));

    it('GOV the test PATH has bash and git but no jq', () => {
      const which = (cmd: string) => spawnSync('bash', ['-c', `command -v ${cmd}`], { env: { PATH: bin } as unknown as NodeJS.ProcessEnv }).status;
      expect(which('bash')).toBe(0);
      expect(which('git')).toBe(0);
      expect(which('jq')).not.toBe(0);
    });

    it.each(['npm run test', 'git push origin main'])('GOV deny (exit 2, mentions jq) when jq is missing: %s', (command) => {
      const r = runHook(bash(command), { ...WITH_PROD, PATH: bin });
      expect(r.status, `stdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(2);
      expect(r.stderr).toMatch(/jq/);
    });
  });
});
