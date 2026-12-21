// Step 17 — manual dev purge self-check (zero-growth rule 6): fixture users only, prod ref refused,
// always lists before deleting, dry run unless --yes.
import { describe, expect, it } from 'vitest';
import { isFixtureEmail, purgeDev, selectFixtureUsers, type PurgeClient, type PurgeUser } from '../../fixtures/purge-dev';

const DEV_URL = 'https://devref456.supabase.co';

function fakeClient(users: PurgeUser[]) {
  const calls: string[] = [];
  const client: PurgeClient = {
    async listUsers(page, perPage) {
      calls.push(`list:${page}`);
      return users.slice((page - 1) * perPage, page * perPage);
    },
    async deleteUser(id) {
      calls.push(`delete:${id}`);
    },
  };
  return { client, calls };
}

const USERS: PurgeUser[] = [
  { id: 'u1', email: 'e2e-customer@sannidhi.test' },
  { id: 'u2', email: 'owner@example.com' },
  { id: 'u3', email: 'E2E-Store-Admin@Sannidhi.test' },
  { id: 'u4', email: 'e2e-x@sannidhi.test.evil.com' },
  { id: 'u5', email: 'someone.e2e-customer@sannidhi.test' },
  { id: 'u6', email: null },
  { id: 'u7', email: 'e2e-grant-target-0@sannidhi.test' },
];

describe('purge-dev (zero-growth rule 6)', () => {
  it('Zero-growth 6 selects only e2e-*@sannidhi.test addresses', () => {
    expect(isFixtureEmail('e2e-prohithar@sannidhi.test')).toBe(true);
    expect(isFixtureEmail('owner@example.com')).toBe(false);
    expect(isFixtureEmail('e2e-x@sannidhi.test.evil.com')).toBe(false);
    expect(isFixtureEmail('someone.e2e-customer@sannidhi.test')).toBe(false);
    expect(isFixtureEmail(null)).toBe(false);
    expect(selectFixtureUsers(USERS).map((u) => u.id).sort()).toEqual(['u1', 'u3', 'u7']);
  });

  it('Zero-growth 6 refuses the production project ref before listing anything', async () => {
    const { client, calls } = fakeClient(USERS);
    await expect(
      purgeDev({ client, url: 'https://prodref123.supabase.co', yes: true, env: { SANNIDHI_PROD_REF: 'prodref123' }, log: () => {} }),
    ).rejects.toThrow(/production/i);
    expect(calls).toEqual([]);
  });

  it('Zero-growth 6 refuses to run without a project URL', async () => {
    const { client, calls } = fakeClient(USERS);
    await expect(purgeDev({ client, url: undefined, yes: true, env: {}, log: () => {} })).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it('Zero-growth 6 dry run (no --yes) lists and deletes nothing', async () => {
    const { client, calls } = fakeClient(USERS);
    const lines: string[] = [];
    const r = await purgeDev({ client, url: DEV_URL, yes: false, env: {}, log: (l) => lines.push(l) });
    expect(r.dryRun).toBe(true);
    expect(r.deleted).toEqual([]);
    expect(r.listed).toHaveLength(3);
    expect(calls.some((c) => c.startsWith('delete:'))).toBe(false);
    expect(lines.join('\n')).toContain('e2e-customer@sannidhi.test');
    expect(lines.join('\n')).not.toContain('owner@example.com');
  });

  it('Zero-growth 6 with --yes lists every target before the first delete, then deletes only fixtures', async () => {
    const { client, calls } = fakeClient(USERS);
    const events: string[] = [];
    const r = await purgeDev({
      client: {
        listUsers: client.listUsers,
        async deleteUser(id) {
          events.push(`delete:${id}`);
          await client.deleteUser(id);
        },
      },
      url: DEV_URL,
      yes: true,
      env: { SANNIDHI_PROD_REF: 'prodref123' },
      log: (l) => events.push(`log:${l}`),
    });
    expect(r.deleted).toHaveLength(3);
    expect(calls.filter((c) => c.startsWith('delete:')).sort()).toEqual(['delete:u1', 'delete:u3', 'delete:u7']);
    const firstDelete = events.findIndex((e) => e.startsWith('delete:'));
    for (const email of r.listed) {
      const listedAt = events.findIndex((e) => e.startsWith('log:') && e.includes(email));
      expect(listedAt, email).toBeGreaterThan(-1);
      expect(listedAt).toBeLessThan(firstDelete);
    }
  });

  it('Zero-growth 6 pages through every user', async () => {
    const many: PurgeUser[] = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, email: `e2e-p${i}@sannidhi.test` }));
    const { client, calls } = fakeClient(many);
    const r = await purgeDev({ client, url: DEV_URL, yes: false, env: {}, log: () => {}, perPage: 2 });
    expect(r.listed).toHaveLength(5);
    expect(calls.filter((c) => c.startsWith('list:'))).toEqual(['list:1', 'list:2', 'list:3']);
  });
});
