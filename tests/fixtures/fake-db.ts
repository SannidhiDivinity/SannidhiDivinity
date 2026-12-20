// In-memory stand-in for the user-scoped Supabase client (`Db` = SupabaseClient<Database>) used by unit
// tests of src/server/services/staff-roles.ts and the staff server actions. Tester-owned.
//
// It behaves like PostgREST where that matters for correctness, so a wrong query fails the way it would
// against the real stack:
// - `.ilike()` uses real LIKE semantics (`_` and `%` are wildcards): matching an email with ilike is a bug.
// - Embedding (`alias:profiles!staff_roles_user_id_fkey(email)`, or the column hint `profiles!user_id(...)`)
//   follows the real foreign keys only: staff_roles.user_id and staff_roles.granted_by → profiles.
//   audit_log has no FK to profiles (actor_id outlives users), so embedding profiles there returns the
//   PostgREST error PGRST200, as the real API does. Two un-aliased/un-hinted profile embeds → PGRST201.
// - staff_roles has unique (user_id, role): a plain insert of a held role → 23505.
//   `upsert(..., { ignoreDuplicates: true })` = ON CONFLICT DO NOTHING (needs insert only) → returns [].
//   `upsert` without ignoreDuplicates = ON CONFLICT DO UPDATE, which needs UPDATE (not granted) → 42501.
// - `update()` on staff_roles → 42501 (no update grant: roles are granted/revoked, never edited).
// - rpc('revoke_staff_role', { p_id, p_reason }) mirrors the migration: trims the reason, REASON_REQUIRED
//   unless 5–500 chars, LAST_STORE_ADMIN when deleting the only store_admin, returns the id or null.
// - rpc('health') → 'ok'.
// Unsupported builder methods throw "fake db: .x() is not supported" so a gap shows up loudly.
import { randomUUID } from 'node:crypto';

export type Row = Record<string, unknown>;
export type Tables = { profiles: Row[]; staff_roles: Row[]; audit_log: Row[] };
export type PgError = { code: string; message: string; details: string | null; hint: string | null };
export type Result = { data: unknown; error: PgError | null; count?: number | null; status: number };
export type Call = {
  table: string;
  op: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
  columns?: string;
  filters: [string, string, unknown][];
  payload?: unknown;
  options?: Record<string, unknown>;
};
export type RpcCall = { fn: string; args: Record<string, unknown> };

export const pgError = (code: string, message: string): PgError => ({ code, message, details: null, hint: null });

let clock = Date.parse('2026-12-20T00:00:00.000Z');
export const nextTimestamp = () => new Date((clock += 1000)).toISOString();

export function profile(id: string, email: string | null, displayName: string | null = null): Row {
  const t = nextTimestamp();
  return { id, email, display_name: displayName, preferred_locale: 'en', created_at: t, updated_at: t };
}

export function staffRole(id: string, userId: string, role: string, grantedBy: string | null): Row {
  const t = nextTimestamp();
  return { id, user_id: userId, role, granted_by: grantedBy, created_at: t, updated_at: t };
}

const FK: Record<string, Record<string, string>> = {
  staff_roles: {
    staff_roles_user_id_fkey: 'user_id',
    user_id: 'user_id',
    staff_roles_granted_by_fkey: 'granted_by',
    granted_by: 'granted_by',
  },
};

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function likeToRegex(pattern: string): RegExp {
  let re = '';
  for (const ch of pattern) {
    if (ch === '%') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i');
}

export function createFakeDb(init: Partial<Tables> = {}) {
  const tables: Tables = {
    profiles: [...(init.profiles ?? [])],
    staff_roles: [...(init.staff_roles ?? [])],
    audit_log: [...(init.audit_log ?? [])],
  };
  const calls: Call[] = [];
  const rpcCalls: RpcCall[] = [];
  const failures: { table: string; op?: Call['op']; error: PgError }[] = [];
  const rpcOverrides: Record<string, (args: Record<string, unknown>) => Result> = {};

  type Projected = { row: Row } | { error: PgError };

  function project(table: string, row: Row, columns: string): Projected {
    const out: Row = {};
    for (const token of splitTopLevel(columns || '*')) {
      const m = /^(?:(\w+):)?(\w+)(?:!(\w+))?\((.*)\)$/s.exec(token);
      if (m) {
        const [, alias, target, hintRaw, inner] = m;
        const hint = hintRaw === 'inner' || hintRaw === 'left' ? undefined : hintRaw;
        const fks = FK[table];
        if (target !== 'profiles' || !fks) {
          return { error: pgError('PGRST200', `Could not find a relationship between '${table}' and '${target}'`) };
        }
        // staff_roles has two FKs to profiles (user_id, granted_by): an embed without a hint is ambiguous.
        if (!hint) return { error: pgError('PGRST201', `More than one relationship was found for '${table}' and 'profiles'`) };
        const col = fks[hint];
        if (!col) return { error: pgError('PGRST200', `Could not find a relationship between '${table}' and 'profiles' (hint ${hint})`) };
        const ref = tables.profiles.find((p) => p.id === row[col]) ?? null;
        const key = alias ?? target;
        if (!ref) out[key] = null;
        else {
          const sub = project('profiles', ref, inner);
          if ('error' in sub) return sub;
          out[key] = sub.row;
        }
        continue;
      }
      if (token === '*') Object.assign(out, row);
      else {
        const [a, c] = token.includes(':') ? token.split(':') : [token, token];
        out[a.trim()] = row[c.trim().replace(/::\w+$/, '')];
      }
    }
    return { row: out };
  }

  function builder(table: string) {
    const st = {
      op: 'select' as Call['op'],
      columns: '*',
      returning: false,
      filters: [] as [string, string, unknown][],
      order: [] as { col: string; asc: boolean }[],
      limit: undefined as number | undefined,
      range: undefined as [number, number] | undefined,
      single: 'none' as 'none' | 'single' | 'maybe',
      payload: undefined as unknown,
      options: {} as Record<string, unknown>,
      head: false,
      count: false,
      throwOnError: false,
    };

    const matches = (row: Row) =>
      st.filters.every(([op, col, v]) => {
        if (col.includes('.')) throw new Error(`fake db: filtering on embedded column ${col} is not supported`);
        const cell = row[col];
        switch (op) {
          case 'eq':
            return cell === v;
          case 'neq':
            return cell !== v;
          case 'in':
            return (v as unknown[]).includes(cell);
          case 'is':
            return cell === v;
          case 'ilike':
            return typeof cell === 'string' && likeToRegex(String(v)).test(cell);
          case 'like':
            return typeof cell === 'string' && new RegExp(likeToRegex(String(v)).source).test(cell);
          default:
            throw new Error(`fake db: filter ${op}`);
        }
      });

    function finish(rows: Row[] | null, status: number): Result {
      if (rows === null) return { data: null, error: null, status };
      if (st.op !== 'select' && !st.returning) return { data: null, error: null, status, count: null };
      let projected: Row[] = [];
      for (const r of rows) {
        const p = project(table, r, st.columns);
        if ('error' in p) return { data: null, error: p.error, status: 400 };
        projected.push(p.row);
      }
      if (st.head) return { data: null, error: null, count: projected.length, status };
      const count = st.count ? projected.length : null;
      if (st.single !== 'none') {
        if (projected.length === 1) return { data: projected[0], error: null, count, status };
        if (projected.length === 0 && st.single === 'maybe') return { data: null, error: null, count, status };
        return {
          data: null,
          error: pgError('PGRST116', `JSON object requested, multiple (or no) rows returned (${projected.length})`),
          count,
          status: 406,
        };
      }
      if (st.range) projected = projected.slice(st.range[0], st.range[1] + 1);
      return { data: projected, error: null, count, status };
    }

    function run(): Result {
      calls.push({ table, op: st.op, columns: st.columns, filters: st.filters, payload: st.payload, options: st.options });
      const failure = failures.findIndex((f) => f.table === table && (!f.op || f.op === st.op));
      if (failure >= 0) {
        const [f] = failures.splice(failure, 1);
        return { data: null, error: f.error, status: 400 };
      }
      const t = tables[table as keyof Tables];
      if (!t) return { data: null, error: pgError('42P01', `relation "public.${table}" does not exist`), status: 404 };

      if (st.op === 'select') {
        let rows = t.filter(matches);
        for (const o of [...st.order].reverse()) {
          rows = [...rows].sort((a, b) => {
            const x = String(a[o.col] ?? '');
            const y = String(b[o.col] ?? '');
            return o.asc ? x.localeCompare(y) : y.localeCompare(x);
          });
        }
        if (st.limit !== undefined) rows = rows.slice(0, st.limit);
        return finish(rows, 200);
      }

      if (st.op === 'update') {
        if (table === 'staff_roles' || table === 'audit_log') {
          return { data: null, error: pgError('42501', `permission denied for table ${table}`), status: 403 };
        }
        const rows = t.filter(matches);
        for (const r of rows) Object.assign(r, st.payload as Row, { updated_at: nextTimestamp() });
        return finish(rows, 200);
      }

      if (st.op === 'delete') {
        if (table === 'audit_log') return { data: null, error: pgError('P0001', 'AUDIT_LOG_APPEND_ONLY'), status: 400 };
        const rows = t.filter(matches);
        tables[table as keyof Tables] = t.filter((r) => !rows.includes(r));
        return finish(rows, 200);
      }

      // insert / upsert
      if (table === 'audit_log') {
        return { data: null, error: pgError('42501', 'permission denied for table audit_log'), status: 403 };
      }
      const input = (Array.isArray(st.payload) ? st.payload : [st.payload]) as Row[];
      if (st.op === 'upsert' && !st.options.ignoreDuplicates) {
        return { data: null, error: pgError('42501', `permission denied for table ${table} (ON CONFLICT DO UPDATE needs UPDATE)`), status: 403 };
      }
      const inserted: Row[] = [];
      for (const raw of input) {
        const row: Row = { id: randomUUID(), created_at: nextTimestamp(), ...raw };
        row.updated_at = row.created_at;
        if (table === 'staff_roles') {
          if (!tables.profiles.some((p) => p.id === row.user_id)) {
            return { data: null, error: pgError('23503', 'insert or update on table "staff_roles" violates foreign key constraint'), status: 409 };
          }
          const dup = tables.staff_roles.some((r) => r.user_id === row.user_id && r.role === row.role);
          if (dup) {
            if (st.op === 'upsert') continue; // ON CONFLICT DO NOTHING
            return {
              data: null,
              error: pgError('23505', 'duplicate key value violates unique constraint "staff_roles_user_id_role_key"'),
              status: 409,
            };
          }
          if (!('granted_by' in row)) row.granted_by = null;
        }
        tables[table as keyof Tables].push(row);
        inserted.push(row);
      }
      return finish(inserted, 201);
    }

    const api: Record<string, unknown> = {
      select(columns?: string, opts?: { count?: string; head?: boolean }) {
        if (st.op === 'select') st.columns = columns ?? '*';
        else {
          st.returning = true;
          st.columns = columns ?? '*';
        }
        if (opts?.count) st.count = true;
        if (opts?.head) st.head = true;
        return proxy;
      },
      insert(payload: unknown, opts?: Record<string, unknown>) {
        st.op = 'insert';
        st.payload = payload;
        st.options = opts ?? {};
        return proxy;
      },
      upsert(payload: unknown, opts?: Record<string, unknown>) {
        st.op = 'upsert';
        st.payload = payload;
        st.options = opts ?? {};
        return proxy;
      },
      update(payload: unknown) {
        st.op = 'update';
        st.payload = payload;
        return proxy;
      },
      delete() {
        st.op = 'delete';
        return proxy;
      },
      eq: (c: string, v: unknown) => (st.filters.push(['eq', c, v]), proxy),
      neq: (c: string, v: unknown) => (st.filters.push(['neq', c, v]), proxy),
      in: (c: string, v: unknown[]) => (st.filters.push(['in', c, v]), proxy),
      is: (c: string, v: unknown) => (st.filters.push(['is', c, v]), proxy),
      ilike: (c: string, v: string) => (st.filters.push(['ilike', c, v]), proxy),
      like: (c: string, v: string) => (st.filters.push(['like', c, v]), proxy),
      match: (o: Row) => {
        for (const [c, v] of Object.entries(o)) st.filters.push(['eq', c, v]);
        return proxy;
      },
      order: (col: string, o?: { ascending?: boolean }) => (st.order.push({ col, asc: o?.ascending ?? true }), proxy),
      limit: (n: number) => ((st.limit = n), proxy),
      range: (a: number, b: number) => ((st.range = [a, b]), proxy),
      single: () => ((st.single = 'single'), proxy),
      maybeSingle: () => ((st.single = 'maybe'), proxy),
      throwOnError: () => ((st.throwOnError = true), proxy),
      abortSignal: () => proxy,
      then(resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) {
        return Promise.resolve()
          .then(run)
          .then((r) => {
            if (st.throwOnError && r.error) throw r.error;
            return r;
          })
          .then(resolve, reject);
      },
    };
    const proxy: Record<string, unknown> = new Proxy(api, {
      get(target, prop) {
        if (prop in target) return target[prop as string];
        if (typeof prop === 'symbol') return undefined;
        return () => {
          throw new Error(`fake db: .${String(prop)}() is not supported (tests/fixtures/fake-db.ts)`);
        };
      },
    });
    return proxy;
  }

  function revokeStaffRole(args: Record<string, unknown>): Result {
    const reason = String(args.p_reason ?? '').trim();
    if (reason.length < 5 || reason.length > 500) return { data: null, error: pgError('P0001', 'REASON_REQUIRED'), status: 400 };
    const row = tables.staff_roles.find((r) => r.id === args.p_id);
    if (!row) return { data: null, error: null, status: 200 };
    if (row.role === 'store_admin' && !tables.staff_roles.some((r) => r !== row && r.role === 'store_admin')) {
      return { data: null, error: pgError('P0001', 'LAST_STORE_ADMIN'), status: 400 };
    }
    tables.staff_roles = tables.staff_roles.filter((r) => r !== row);
    tables.audit_log.push({
      id: randomUUID(),
      actor_id: null,
      action: 'staff_role.revoked',
      entity_type: 'staff_roles',
      entity_id: row.id,
      subject_user_id: row.user_id,
      details: { role: row.role, source: 'app' },
      reason,
      created_at: nextTimestamp(),
    });
    return { data: row.id, error: null, status: 200 };
  }

  const client = {
    from: (table: string) => builder(table),
    rpc: (fn: string, args: Record<string, unknown> = {}) => {
      rpcCalls.push({ fn, args });
      const result: Result = rpcOverrides[fn]
        ? rpcOverrides[fn](args)
        : fn === 'revoke_staff_role'
          ? revokeStaffRole(args)
          : fn === 'health'
            ? { data: 'ok', error: null, status: 200 }
            : { data: null, error: pgError('PGRST202', `Could not find the function public.${fn}`), status: 404 };
      return Promise.resolve(result);
    },
    auth: {
      getClaims: async () => ({ data: null, error: null }),
      getSession: async () => {
        throw new Error('fake db: getSession() must never be used for authorisation (NFR-P2)');
      },
    },
  };

  return {
    client,
    get tables() {
      return tables;
    },
    calls,
    rpcCalls,
    /** The next query on `table` (optionally only for `op`) fails with `error`. */
    failNext(table: string, error: PgError, op?: Call['op']) {
      failures.push({ table, op, error });
    },
    overrideRpc(fn: string, impl: (args: Record<string, unknown>) => Result) {
      rpcOverrides[fn] = impl;
    },
  };
}

export type FakeDb = ReturnType<typeof createFakeDb>;
