// QA Phase 2: in-memory, READ-ONLY fake of the Supabase client used by pages.
// Serves rows from `db` (synthetic data, or a live snapshot loaded at runtime from
// the path in QA_SNAPSHOT - which is never stored in the repo). Records every query.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Row = Record<string, any>;
export const db: { tables: Record<string, Row[]> } = { tables: {} };

export interface QueryLog {
  table: string;
  ops: [string, ...any[]][];
}
export const queryLog: QueryLog[] = [];

type Pred = (r: Row) => boolean;

/** Minimal PostgREST `.or()` grammar: a,b,and(c,d) with col.op.value. */
function parseOr(expr: string): Pred {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of expr) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) parts.push(cur);
  const preds = parts.map(parseTerm);
  return (r) => preds.some((p) => p(r));
}
function parseTerm(t: string): Pred {
  const m = /^(and|or)\((.*)\)$/.exec(t.trim());
  if (m) {
    const inner = parseOr(m[2]);
    if (m[1] === "or") return inner;
    // and(): every sub-term must hold
    const subs: string[] = [];
    let depth = 0;
    let cur = "";
    for (const ch of m[2]) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        subs.push(cur);
        cur = "";
      } else cur += ch;
    }
    if (cur) subs.push(cur);
    const ps = subs.map(parseTerm);
    return (r) => ps.every((p) => p(r));
  }
  const [col, op, ...rest] = t.trim().split(".");
  const val = rest.join(".");
  switch (op) {
    case "eq":
      return (r) => String(r[col] ?? "") === val && r[col] !== null && r[col] !== undefined;
    case "neq":
      return (r) => String(r[col]) !== val;
    case "is":
      return (r) => (val === "null" ? r[col] === null || r[col] === undefined : String(r[col]) === val);
    case "ilike":
      return (r) => new RegExp("^" + val.replace(/%/g, ".*") + "$", "i").test(String(r[col] ?? ""));
    default:
      throw new Error("fakeSupabase: unsupported or-op " + op);
  }
}

const cmp = (a: any, b: any) => {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (typeof a === "string" && typeof b === "string" && !isNaN(ta) && !isNaN(tb)) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
};

function builder(table: string) {
  const log: QueryLog = { table, ops: [] };
  queryLog.push(log);
  const preds: Pred[] = [];
  let orderCol: string | null = null;
  let asc = true;
  let rangeFrom = 0;
  let rangeTo = Infinity;
  let limitN = Infinity;
  let writeOp: string | null = null;

  const run = () => {
    if (writeOp) throw new Error(`fakeSupabase: write op ${writeOp} on ${table} not allowed in QA`);
    let rows = (db.tables[table] ?? []).filter((r) => preds.every((p) => p(r)));
    if (orderCol) {
      const c = orderCol;
      rows = [...rows].sort((a, b) => (asc ? 1 : -1) * cmp(a[c], b[c]));
    }
    // PostgREST max-rows cap of 1000 per request
    const to = Math.min(rangeTo, rangeFrom + 999, rangeFrom + limitN - 1);
    return rows.slice(rangeFrom, to + 1);
  };

  const chain: any = {
    select: (...a: any[]) => (log.ops.push(["select", ...a]), chain),
    eq: (c: string, v: any) => (log.ops.push(["eq", c, v]), preds.push((r) => r[c] === v), chain),
    neq: (c: string, v: any) => (log.ops.push(["neq", c, v]), preds.push((r) => r[c] !== v), chain),
    in: (c: string, v: any[]) => (log.ops.push(["in", c, v]), preds.push((r) => v.includes(r[c])), chain),
    is: (c: string, v: any) => (log.ops.push(["is", c, v]), preds.push((r) => (v === null ? r[c] == null : r[c] === v)), chain),
    gte: (c: string, v: any) => (log.ops.push(["gte", c, v]), preds.push((r) => r[c] != null && cmp(r[c], v) >= 0), chain),
    gt: (c: string, v: any) => (log.ops.push(["gt", c, v]), preds.push((r) => r[c] != null && cmp(r[c], v) > 0), chain),
    lte: (c: string, v: any) => (log.ops.push(["lte", c, v]), preds.push((r) => r[c] != null && cmp(r[c], v) <= 0), chain),
    lt: (c: string, v: any) => (log.ops.push(["lt", c, v]), preds.push((r) => r[c] != null && cmp(r[c], v) < 0), chain),
    ilike: (c: string, v: string) => (log.ops.push(["ilike", c, v]), preds.push(parseTerm(`${c}.ilike.${v}`)), chain),
    or: (expr: string) => (log.ops.push(["or", expr]), preds.push(parseOr(expr)), chain),
    not: (...a: any[]) => (log.ops.push(["not", ...a]), chain),
    order: (c: string, o?: { ascending?: boolean }) => (
      log.ops.push(["order", c, o]), (orderCol = c), (asc = o?.ascending !== false), chain
    ),
    limit: (n: number) => (log.ops.push(["limit", n]), (limitN = n), chain),
    range: (f: number, t: number) => (log.ops.push(["range", f, t]), (rangeFrom = f), (rangeTo = t), chain),
    insert: () => ((writeOp = "insert"), chain),
    update: () => ((writeOp = "update"), chain),
    upsert: () => ((writeOp = "upsert"), chain),
    delete: () => ((writeOp = "delete"), chain),
    maybeSingle: () => Promise.resolve().then(() => ({ data: run()[0] ?? null, error: null })),
    single: () => Promise.resolve().then(() => ({ data: run()[0] ?? null, error: null })),
    then: (res: any, rej: any) =>
      Promise.resolve()
        .then(() => {
          const data = run();
          return { data, error: null, count: data.length };
        })
        .then(res, rej),
  };
  return chain;
}

export const fakeSupabase: any = {
  from: (table: string) => builder(table),
  rpc: (fn: string) => {
    queryLog.push({ table: `rpc:${fn}`, ops: [] });
    return Promise.resolve({ data: null, error: { message: "rpc not available in QA" } });
  },
  channel: () => {
    const ch: any = { on: () => ch, subscribe: () => ch, unsubscribe: () => {} };
    return ch;
  },
  removeChannel: () => {},
  auth: {
    getSession: () => Promise.resolve({ data: { session: null } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    signOut: () => Promise.resolve({ error: null }),
  },
};

export function resetFake(tables: Record<string, Row[]>) {
  db.tables = tables;
  queryLog.length = 0;
}
