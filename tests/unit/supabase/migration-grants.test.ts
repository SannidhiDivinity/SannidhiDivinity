// Hotfix before 03 · explicit API-role grants (sdlc/features/03-admin-catalogue/fix-explicit-grants.md §3, §5.2).
// Static check of supabase/migrations/*.sql (no database). Hosted dev applies no Supabase default privileges, so a
// privilege must never come from a default: every public object is explicitly revoked from all API roles, then
// granted per role. pgTAP 19_api_grants pins the resulting matrix; this file pins how migrations are written.
//   R1 every `create table public.X` is followed (same file later, or a later file) by
//      `revoke all [privileges] on [table] … public.X … from …` whose role list holds public, anon, authenticated
//      and service_role
//   R2 every `create [or replace] function public.F(args)` is followed by `revoke all|execute on function …
//      public.F(<same input types>) … from …` with the same four roles (blanket `on all functions in schema`
//      does not count: the revoke must name the function)
//   R3 no `alter default privileges … grant` (revoking default privileges is allowed and expected)
//   R4 every migration has supabase/rollbacks/<same name>.down.sql
// Parsing: comments, quoted strings and dollar-quoted bodies are removed before splitting on `;`, so text inside
// function bodies never counts. Files run in filename order (the CLI's order).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MIGRATIONS = join(ROOT, "supabase/migrations");
const ROLLBACKS = join(ROOT, "supabase/rollbacks");
const API_ROLES = ["public", "anon", "authenticated", "service_role"];

type Stmt = { file: string; index: number; sql: string };
type MigrationFile = { name: string; text: string };

/** Remove -- and block comments, '…' strings, "…" kept (identifiers), and $tag$…$tag$ bodies. */
function stripSql(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    if (rest.startsWith("--")) {
      const nl = text.indexOf("\n", i);
      i = nl === -1 ? text.length : nl;
      continue;
    }
    if (rest.startsWith("/*")) {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      out += " ";
      continue;
    }
    const dollar = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
    if (dollar) {
      const tag = dollar[0];
      const end = text.indexOf(tag, i + tag.length);
      i = end === -1 ? text.length : end + tag.length;
      out += " '' ";
      continue;
    }
    if (text[i] === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'" && text[j + 1] === "'") j += 2;
        else if (text[j] === "'") break;
        else j += 1;
      }
      i = j + 1;
      out += " '' ";
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function statements(files: MigrationFile[]): Stmt[] {
  const out: Stmt[] = [];
  for (const f of files) {
    for (const raw of stripSql(f.text).split(";")) {
      const sql = raw.replace(/\s+/g, " ").trim().toLowerCase();
      if (sql) out.push({ file: f.name, index: out.length, sql });
    }
  }
  return out;
}

/** Split on commas at parenthesis depth 0. */
function splitTop(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Text inside the parentheses that open at `open` (index of '('). */
function balanced(s: string, open: number): string {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    if (s[i] === "(") depth += 1;
    if (s[i] === ")") {
      depth -= 1;
      if (depth === 0) return s.slice(open + 1, i);
    }
  }
  return s.slice(open + 1);
}

const TYPE_ALIASES: Record<string, string> = {
  int: "integer",
  int4: "integer",
  int8: "bigint",
  int2: "smallint",
  bool: "boolean",
  varchar: "character varying",
  timestamptz: "timestamp with time zone",
  float8: "double precision",
};

function normType(t: string): string {
  const s = t
    .trim()
    .replace(/^public\./, "")
    .replace(/"/g, "");
  return TYPE_ALIASES[s] ?? s;
}

/** Input types of a `create function` argument list (names, defaults and OUT args removed). */
function createArgTypes(args: string): string[] {
  const types: string[] = [];
  for (const arg of splitTop(args)) {
    let a = arg.replace(/\s+(default|=)\s.*$/, "").trim();
    const mode = /^(in|out|inout|variadic)\s+/.exec(a);
    if (mode?.[1] === "out") continue;
    if (mode) a = a.slice(mode[0].length);
    const tokens = a.split(" ");
    types.push(normType(tokens.length > 1 ? tokens.slice(1).join(" ") : a));
  }
  return types;
}

const fnKey = (name: string, types: string[]): string =>
  `${name}(${types.join(", ")})`;

function rolesOf(fromClause: string): string[] {
  return fromClause
    .replace(/\b(cascade|restrict)\b/g, "")
    .split(",")
    .map((r) => r.trim().replace(/"/g, ""))
    .filter(Boolean);
}

const hasAllRoles = (roles: string[]): boolean =>
  API_ROLES.every((r) => roles.includes(r));

type Analysis = {
  missingTableRevokes: string[];
  missingFunctionRevokes: string[];
  defaultGrants: string[];
  tables: string[];
  functions: string[];
};

function analyse(files: MigrationFile[]): Analysis {
  const stmts = statements(files);
  const tableCreated = new Map<string, number>();
  const fnCreated = new Map<string, number>();
  const tableRevoked: { objects: string[]; index: number }[] = [];
  const fnRevoked: { objects: string[]; index: number }[] = [];
  const defaultGrants: string[] = [];

  for (const s of stmts) {
    const t =
      /^create (?:unlogged )?table (?:if not exists )?public\.("?[a-z0-9_]+"?)/.exec(
        s.sql,
      );
    if (t) {
      const name = t[1]!.replace(/"/g, "");
      if (!tableCreated.has(name)) tableCreated.set(name, s.index);
    }
    const f =
      /^create (or replace )?function public\.("?[a-z0-9_]+"?)\s*\(/.exec(
        s.sql,
      );
    if (f) {
      const name = f[2]!.replace(/"/g, "");
      const key = fnKey(name, createArgTypes(balanced(s.sql, f[0].length - 1)));
      // a plain create (re)creates the object with fresh privileges; create or replace keeps them
      if (!fnCreated.has(key) || !f[1]) fnCreated.set(key, s.index);
    }
    const rt =
      /^revoke all (?:privileges )?on (?:table )?(?!function|functions|all |schema|sequence)(.+?) from (.+)$/.exec(
        s.sql,
      );
    if (rt && hasAllRoles(rolesOf(rt[2]!))) {
      tableRevoked.push({
        objects: splitTop(rt[1]!).map((o) => o.replace(/"/g, "").trim()),
        index: s.index,
      });
    }
    const rf =
      /^revoke (?:all(?: privileges)?|execute) on function (.+?) from (.+)$/.exec(
        s.sql,
      );
    if (rf && hasAllRoles(rolesOf(rf[2]!))) {
      const keys = splitTop(rf[1]!).flatMap((sig) => {
        const m = /^public\.("?[a-z0-9_]+"?)\s*\(/.exec(sig.trim());
        if (!m) return [];
        const inner = balanced(sig.trim(), m[0].length - 1);
        const types = splitTop(inner)
          .filter(Boolean)
          .map((a) => {
            const tokens = a.replace(/^(in|inout|variadic)\s+/, "").split(" ");
            // revoke lists may carry argument names too: `name type`; a bare type is one token
            return normType(
              tokens.length > 1 &&
                !/^(double|character|timestamp|time|bit)$/.test(tokens[0]!)
                ? tokens.slice(1).join(" ")
                : tokens.join(" "),
            );
          });
        return [fnKey(m[1]!.replace(/"/g, ""), types)];
      });
      fnRevoked.push({ objects: keys, index: s.index });
    }
    const adp = /^alter default privileges\b.*?\b(grant|revoke)\b/.exec(s.sql);
    if (adp?.[1] === "grant")
      defaultGrants.push(`${s.file}: ${s.sql.slice(0, 160)}`);
  }

  const missingTableRevokes = [...tableCreated]
    .filter(
      ([name, at]) =>
        !tableRevoked.some(
          (r) => r.index > at && r.objects.includes(`public.${name}`),
        ),
    )
    .map(([name]) => `public.${name}`)
    .sort();
  const missingFunctionRevokes = [...fnCreated]
    .filter(
      ([key, at]) =>
        !fnRevoked.some((r) => r.index > at && r.objects.includes(key)),
    )
    .map(([key]) => `public.${key}`)
    .sort();
  return {
    missingTableRevokes,
    missingFunctionRevokes,
    defaultGrants,
    tables: [...tableCreated.keys()].sort(),
    functions: [...fnCreated.keys()].sort(),
  };
}

const migrationNames = readdirSync(MIGRATIONS)
  .filter((n) => n.endsWith(".sql"))
  .sort();
const migrations: MigrationFile[] = migrationNames.map((name) => ({
  name,
  text: readFileSync(join(MIGRATIONS, name), "utf8"),
}));

describe("migration-grants parser (self-check)", () => {
  const RT =
    "revoke all on table public.a, public.b from public, anon, authenticated, service_role;";
  it("R1 accepts a later full revoke and rejects a partial role list or a revoke before the create", () => {
    expect(
      analyse([
        { name: "1.sql", text: `create table public.a (id int);\n${RT}` },
      ]).missingTableRevokes,
    ).toEqual([]);
    expect(
      analyse([
        { name: "1.sql", text: "create table public.a (id int);" },
        { name: "2.sql", text: RT },
      ]).missingTableRevokes,
    ).toEqual([]);
    expect(
      analyse([
        {
          name: "1.sql",
          text: "create table public.a (id int);\nrevoke all on public.a from anon, authenticated, service_role;",
        },
      ]).missingTableRevokes,
    ).toEqual(["public.a"]);
    expect(
      analyse([
        { name: "1.sql", text: `${RT}\ncreate table public.a (id int);` },
      ]).missingTableRevokes,
    ).toEqual(["public.a"]);
    expect(
      analyse([
        {
          name: "1.sql",
          text: "create table public.a (id int);\nrevoke select on public.a from public, anon, authenticated, service_role;",
        },
      ]).missingTableRevokes,
    ).toEqual(["public.a"]);
  });

  it("R2 matches by name and input types; ignores names, defaults, OUT args and text inside bodies", () => {
    const create =
      "create function public.f(p_x uuid, p_r public.staff_role, out o int, p_k text default null) returns int\n" +
      "language sql as $$ select 1; revoke all on function public.f(uuid, staff_role, text) from public, anon, authenticated, service_role $$;";
    expect(
      analyse([{ name: "1.sql", text: create }]).missingFunctionRevokes,
    ).toEqual(["public.f(uuid, staff_role, text)"]);
    const ok = `${create}\n-- revoke nothing here\nrevoke execute on function public.f(uuid, public.staff_role, text), public.g() from public, anon, authenticated, service_role;`;
    expect(
      analyse([{ name: "1.sql", text: ok }]).missingFunctionRevokes,
    ).toEqual([]);
    const wrongTypes = `${create}\nrevoke all on function public.f(uuid, text) from public, anon, authenticated, service_role;`;
    expect(
      analyse([{ name: "1.sql", text: wrongTypes }]).missingFunctionRevokes,
    ).toEqual(["public.f(uuid, staff_role, text)"]);
    const blanket = `${create}\nrevoke all on all functions in schema public from public, anon, authenticated, service_role;`;
    expect(
      analyse([{ name: "1.sql", text: blanket }]).missingFunctionRevokes,
    ).toEqual(["public.f(uuid, staff_role, text)"]);
    const noPublic = `${create}\nrevoke execute on function public.f(uuid, staff_role, text) from anon, authenticated, service_role;`;
    expect(
      analyse([{ name: "1.sql", text: noPublic }]).missingFunctionRevokes,
    ).toEqual(["public.f(uuid, staff_role, text)"]);
  });

  it("R3 flags default-privilege grants, not revokes", () => {
    const grant =
      "alter default privileges for role postgres in schema public grant all on tables to anon;";
    const revoke =
      "alter default privileges for role postgres in schema public revoke all on tables from anon;";
    expect(
      analyse([{ name: "1.sql", text: grant }]).defaultGrants,
    ).toHaveLength(1);
    expect(
      analyse([{ name: "1.sql", text: revoke }]).defaultGrants,
    ).toHaveLength(0);
  });
});

describe("supabase/migrations explicit API-role grants (fix-explicit-grants §5.2)", () => {
  const result = analyse(migrations);

  it("FIX-GRANTS migrations exist and the parser sees the known public tables and functions", () => {
    expect(migrationNames.length).toBeGreaterThan(0);
    expect(result.tables).toEqual(
      expect.arrayContaining([
        "profiles",
        "staff_roles",
        "audit_log",
        "categories",
      ]),
    );
    expect(result.functions).toEqual(
      expect.arrayContaining(["health()", "is_spec_list(jsonb)"]),
    );
  });

  it("FIX-GRANTS R1 every public table is revoked from public, anon, authenticated and service_role after it is created", () => {
    expect(result.missingTableRevokes).toEqual([]);
  });

  it("FIX-GRANTS R2 every public function is revoked (by signature) from public, anon, authenticated and service_role", () => {
    expect(result.missingFunctionRevokes).toEqual([]);
  });

  it("FIX-GRANTS R3 no migration grants through alter default privileges", () => {
    expect(result.defaultGrants).toEqual([]);
  });

  it.each(migrationNames)(
    "FIX-GRANTS R4 %s has a rollback in supabase/rollbacks",
    (name) => {
      expect(
        existsSync(join(ROLLBACKS, name.replace(/\.sql$/, ".down.sql"))),
      ).toBe(true);
    },
  );
});
