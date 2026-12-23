// A runner hands out local ports 32768–60999 to outgoing connections. Image downloads just before `supabase start`
// once held 54322, so Postgres could not bind it. Every job that starts Supabase reserves its ports first.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const START = /run: supabase (db )?start\b/;
const RESERVE = /run: sudo sysctl -w net\.ipv4\.ip_local_reserved_ports=54320-54329$/m;

describe.each(['ci.yml', 'regression.yml'])('%s', (file) => {
  const yaml = readFileSync(join(ROOT, '.github/workflows', file), 'utf8');
  const jobs = yaml.slice(yaml.indexOf('\njobs:')).split(/\n(?= {2}[\w-]+:\n)/).filter((job) => START.test(job));

  it('reserves the Supabase ports before starting it, in every job that does', () => {
    expect(jobs.length).toBeGreaterThan(1);
    for (const job of jobs) {
      const reserve = job.search(RESERVE);
      expect(reserve, job.split('\n')[0]).toBeGreaterThan(-1);
      expect(reserve).toBeLessThan(job.search(START));
    }
  });
});
