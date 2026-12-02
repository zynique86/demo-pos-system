/* eslint-disable @typescript-eslint/no-explicit-any */
// A stand-in for the Supabase client, used only in demo mode.
//
// It answers the same calls the app makes (from().select().eq()..., rpc(),
// auth, realtime channels, storage) from the in-browser database in ./db.ts,
// so every screen runs unchanged with no network and no real backend.

import { DEMO_ADMIN_EMAIL, DEMO_STAFF_EMAIL } from './config';
import {
  DbError,
  actorEmail,
  actorName,
  clone,
  db,
  deleteRows,
  getSession,
  insertRow,
  onChange,
  persist,
  rows,
  setSession,
  updateRows,
  type Row,
} from './db';
import { callRpc } from './rpc';

type PgError = { message: string; code?: string; details: string | null; hint: string | null };
type Result = { data: any; error: PgError | null; count?: number | null; status: number; statusText: string };

function toPgError(e: unknown): PgError {
  const message = e instanceof Error ? e.message : String(e);
  return { message, code: e instanceof DbError ? e.code ?? 'P0001' : 'P0001', details: null, hint: null };
}

const ok = (data: any, count: number | null = null): Result => ({ data, error: null, count, status: 200, statusText: 'OK' });
const bad = (e: unknown): Result => ({ data: null, error: toPgError(e), count: null, status: 400, statusText: 'Bad Request' });

// ── Value comparison (Postgres-like) ──────────────────────────────────────

function cmp(a: any, b: any): number {
  if (typeof a === 'number' || typeof b === 'number') {
    const x = Number(a);
    const y = Number(b);
    if (!isNaN(x) && !isNaN(y)) return x - y;
  }
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b);
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
const isNull = (v: any) => v === null || v === undefined;
const eq = (a: any, b: any) => !isNull(a) && !isNull(b) && (a === b || String(a) === String(b));

function parseList(v: any): any[] {
  if (Array.isArray(v)) return v;
  return String(v)
    .replace(/^\(|\)$/g, '')
    .split(',')
    .map((s) => s.trim().replace(/^"|"$/g, ''));
}

function applyOp(op: string, val: any, arg: any): boolean {
  switch (op) {
    case 'eq': return eq(val, arg);
    case 'neq': return !isNull(val) && !eq(val, arg);
    case 'gt': return !isNull(val) && cmp(val, arg) > 0;
    case 'gte': return !isNull(val) && cmp(val, arg) >= 0;
    case 'lt': return !isNull(val) && cmp(val, arg) < 0;
    case 'lte': return !isNull(val) && cmp(val, arg) <= 0;
    case 'in': return parseList(arg).some((x) => eq(val, x));
    case 'is': return arg === null || arg === 'null' ? isNull(val) : val === arg || String(val) === String(arg);
    case 'like':
    case 'ilike': {
      if (isNull(val)) return false;
      const re = new RegExp('^' + String(arg).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', op === 'ilike' ? 'i' : '');
      return re.test(String(val));
    }
    case 'contains': {
      if (isNull(val)) return false;
      if (Array.isArray(val)) return parseList(arg).every((x) => val.some((y: any) => eq(y, x)));
      if (typeof val === 'object') return Object.entries(arg ?? {}).every(([k, v]) => JSON.stringify(val[k]) === JSON.stringify(v));
      return false;
    }
    default:
      throw new DbError(`Filter "${op}" is not available in the demo.`);
  }
}

// ── Query builder ─────────────────────────────────────────────────────────

type Op = 'select' | 'insert' | 'update' | 'delete' | 'upsert';

class Query implements PromiseLike<Result> {
  private op: Op = 'select';
  private cols = '*';
  private returning = false;
  private filters: ((r: Row) => boolean)[] = [];
  private orders: { col: string; asc: boolean; nullsFirst: boolean }[] = [];
  private lim: number | null = null;
  private rangeFrom: number | null = null;
  private one: 'single' | 'maybe' | null = null;
  private payload: Row | Row[] | null = null;
  private countMode: string | null = null;
  private head = false;

  constructor(private table: string) {}

  select(cols = '*', opts?: { count?: string; head?: boolean }) {
    if (this.op === 'select') {
      this.cols = cols || '*';
      this.countMode = opts?.count ?? null;
      this.head = Boolean(opts?.head);
    } else {
      this.returning = true;
      this.cols = cols || '*';
    }
    return this;
  }
  insert(v: Row | Row[]) { this.op = 'insert'; this.payload = v; return this; }
  upsert(v: Row | Row[]) { this.op = 'upsert'; this.payload = v; return this; }
  update(v: Row) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }

  private where(col: string, op: string, arg: any) {
    this.filters.push((r) => applyOp(op, r[col], arg));
    return this;
  }
  eq(c: string, v: any) { return this.where(c, 'eq', v); }
  neq(c: string, v: any) { return this.where(c, 'neq', v); }
  gt(c: string, v: any) { return this.where(c, 'gt', v); }
  gte(c: string, v: any) { return this.where(c, 'gte', v); }
  lt(c: string, v: any) { return this.where(c, 'lt', v); }
  lte(c: string, v: any) { return this.where(c, 'lte', v); }
  in(c: string, v: any[]) { return this.where(c, 'in', v); }
  is(c: string, v: any) { return this.where(c, 'is', v); }
  like(c: string, v: string) { return this.where(c, 'like', v); }
  ilike(c: string, v: string) { return this.where(c, 'ilike', v); }
  contains(c: string, v: any) { return this.where(c, 'contains', v); }
  match(obj: Row) { Object.entries(obj).forEach(([k, v]) => this.eq(k, v)); return this; }
  not(c: string, op: string, v: any) {
    this.filters.push((r) => {
      if (op === 'is') return !applyOp('is', r[c], v);
      // NOT (x op v) is unknown (filtered out) when x is null, as in SQL.
      return !isNull(r[c]) && !applyOp(op, r[c], v);
    });
    return this;
  }
  filter(c: string, op: string, v: any) { return this.where(c, op, v); }
  or(expr: string) {
    // "a.eq.1,b.is.null" style; enough for simple uses.
    const parts = expr.split(',').map((p) => {
      const [col, op, ...rest] = p.split('.');
      let arg: any = rest.join('.');
      if (arg === 'null') arg = null;
      return { col, op, arg };
    });
    this.filters.push((r) => parts.some((p) => applyOp(p.op, r[p.col], p.arg)));
    return this;
  }
  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }) {
    const asc = opts?.ascending ?? true;
    this.orders.push({ col, asc, nullsFirst: opts?.nullsFirst ?? !asc });
    return this;
  }
  limit(n: number) { this.lim = n; return this; }
  range(from: number, to: number) { this.rangeFrom = from; this.lim = to - from + 1; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  returns() { return this; }
  throwOnError() { return this; }
  abortSignal() { return this; }

  private matchAll = (r: Row) => this.filters.every((f) => f(r));

  private project(list: Row[]): Row[] {
    const c = this.cols.trim();
    if (c === '*' || c === '') return list.map((r) => clone(r));
    const keys = c.split(',').map((k) => k.trim()).filter(Boolean);
    return list.map((r) => Object.fromEntries(keys.map((k) => [k, clone(r[k] ?? null)])));
  }

  private sortRows(list: Row[]): Row[] {
    if (!this.orders.length) return list;
    return [...list].sort((a, b) => {
      for (const o of this.orders) {
        const va = a[o.col];
        const vb = b[o.col];
        if (isNull(va) && isNull(vb)) continue;
        if (isNull(va)) return o.nullsFirst ? -1 : 1;
        if (isNull(vb)) return o.nullsFirst ? 1 : -1;
        const c = cmp(va, vb);
        if (c !== 0) return o.asc ? c : -c;
      }
      return 0;
    });
  }

  private finish(list: Row[], count: number | null): Result {
    if (this.one) {
      if (list.length === 1) return ok(list[0], count);
      if (list.length === 0 && this.one === 'maybe') return ok(null, count);
      return {
        data: null,
        error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116', details: null, hint: null },
        count,
        status: 406,
        statusText: 'Not Acceptable',
      };
    }
    return ok(list, count);
  }

  private run(): Result {
    db();
    switch (this.op) {
      case 'select': {
        let list = this.sortRows(rows(this.table).filter(this.matchAll));
        const count = this.countMode ? list.length : null;
        if (this.rangeFrom != null) list = list.slice(this.rangeFrom);
        if (this.lim != null) list = list.slice(0, this.lim);
        if (this.head) return ok(null, count);
        return this.finish(this.project(list), count);
      }
      case 'insert':
      case 'upsert': {
        const input = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
        const out: Row[] = [];
        for (const r of input) {
          const existing = this.op === 'upsert' && r.id != null ? rows(this.table).find((x) => eq(x.id, r.id)) : null;
          if (existing) out.push(...updateRows(this.table, (x) => x === existing, r));
          else out.push(insertRow(this.table, r));
        }
        return this.returning ? this.finish(this.project(out), null) : ok(null);
      }
      case 'update': {
        const out = updateRows(this.table, this.matchAll, this.payload as Row);
        return this.returning ? this.finish(this.project(out), null) : ok(null);
      }
      case 'delete': {
        const out = deleteRows(this.table, this.matchAll);
        return this.returning ? this.finish(this.project(out), null) : ok(null);
      }
    }
  }

  then<A = Result, B = never>(onOk?: ((v: Result) => A | PromiseLike<A>) | null, onErr?: ((e: any) => B | PromiseLike<B>) | null): Promise<A | B> {
    let res: Result;
    try {
      res = this.run();
    } catch (e) {
      res = bad(e);
    }
    // Resolve on a later tick, like a network call would.
    return new Promise<Result>((r) => setTimeout(() => r(res), 0)).then(onOk, onErr);
  }
}

// ── Realtime channels ─────────────────────────────────────────────────────

type ChangeFilter = { event?: string; schema?: string; table?: string; filter?: string };
type Handler = { filter: ChangeFilter; cb: (payload: any) => void };

class Channel {
  private handlers: Handler[] = [];
  private off: (() => void) | null = null;
  constructor(public topic: string) {}
  on(_type: string, filter: ChangeFilter, cb: (payload: any) => void) {
    this.handlers.push({ filter, cb });
    return this;
  }
  subscribe(status?: (s: string, err?: Error) => void) {
    this.off = onChange((e) => {
      for (const h of this.handlers) {
        if (h.filter.table && h.filter.table !== e.table) continue;
        if (h.filter.event && h.filter.event !== '*' && h.filter.event !== e.eventType) continue;
        if (h.filter.filter) {
          const m = /^(\w+)=(\w+)\.(.+)$/.exec(h.filter.filter);
          if (m && e.eventType !== 'DELETE' && Object.keys(e.new).length && !applyOp(m[2], e.new[m[1]], m[3])) continue;
        }
        h.cb({ schema: 'public', table: e.table, eventType: e.eventType, new: e.new, old: e.old, commit_timestamp: new Date().toISOString() });
      }
    });
    if (status) setTimeout(() => status('SUBSCRIBED'), 0);
    return this;
  }
  unsubscribe() {
    this.off?.();
    this.off = null;
    return Promise.resolve('ok');
  }
}

// ── Auth ──────────────────────────────────────────────────────────────────

type AuthCb = (event: string, session: any) => void;
const authListeners = new Set<AuthCb>();

function sessionOut() {
  const s = getSession();
  if (!s) return null;
  return { ...s, access_token: 'demo', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 86400 };
}

function nameFor(email: string) {
  const e = email.toLowerCase();
  if (e === DEMO_ADMIN_EMAIL) return 'Demo Owner';
  if (e === DEMO_STAFF_EMAIL) return 'Demo Staff';
  return '';
}

const auth = {
  async getSession() {
    return { data: { session: sessionOut() }, error: null };
  },
  async getUser() {
    const s = getSession();
    return { data: { user: s?.user ?? null }, error: null };
  },
  async signInWithPassword({ email, password }: { email: string; password: string }) {
    const e = String(email ?? '').trim();
    if (!e || !password) {
      return { data: { user: null, session: null }, error: { message: 'Enter any email and password to try the demo.', status: 400 } };
    }
    const name = nameFor(e);
    setSession({ user: { id: 'demo-' + e.toLowerCase(), email: e, user_metadata: name ? { name } : {} } });
    insertRow('order_logs', {
      order_id: null, table_number: null, action: 'login', reason: 'Signed in',
      actor_email: actorEmail(), actor_name: actorName(), details: null,
    });
    const s = sessionOut();
    authListeners.forEach((cb) => setTimeout(() => cb('SIGNED_IN', s), 0));
    return { data: { user: s?.user ?? null, session: s }, error: null };
  },
  async signOut() {
    if (getSession()) {
      insertRow('order_logs', {
        order_id: null, table_number: null, action: 'logout', reason: 'Signed out',
        actor_email: actorEmail(), actor_name: actorName(), details: null,
      });
    }
    setSession(null);
    authListeners.forEach((cb) => setTimeout(() => cb('SIGNED_OUT', null), 0));
    return { error: null };
  },
  onAuthStateChange(cb: AuthCb) {
    authListeners.add(cb);
    return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
  },
};

// ── Storage (photos, QR, expense receipts) ────────────────────────────────
// Files are kept as data: URLs in the visitor's browser.  Large photos are
// shrunk first so they fit in browser storage.

async function fileToDataUrl(file: Blob): Promise<string> {
  const read = (b: Blob) =>
    new Promise<string>((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(b);
    });
  if (!file.type.startsWith('image/') || file.size < 150_000 || typeof document === 'undefined') return read(file);
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } catch {
    return read(file);
  }
}

function bucket(name: string) {
  const key = (p: string) => `${name}/${p}`;
  return {
    async upload(path: string, file: Blob) {
      try {
        db().files[key(path)] = await fileToDataUrl(file);
        persist();
        return { data: { path, id: key(path), fullPath: key(path) }, error: null };
      } catch (e) {
        return { data: null, error: toPgError(e) };
      }
    },
    getPublicUrl(path: string) {
      return { data: { publicUrl: db().files[key(path)] ?? '' } };
    },
    async remove(paths: string[]) {
      for (const p of paths) delete db().files[key(p)];
      persist();
      return { data: paths.map((p) => ({ name: p })), error: null };
    },
  };
}

// ── The client ────────────────────────────────────────────────────────────

export function createDemoClient() {
  return {
    from: (table: string) => new Query(table),
    rpc(name: string, args?: Row) {
      return {
        then<A = Result, B = never>(onOk?: ((v: Result) => A | PromiseLike<A>) | null, onErr?: ((e: any) => B | PromiseLike<B>) | null) {
          let res: Result;
          try {
            res = ok(clone(callRpc(name, args ?? {})));
          } catch (e) {
            res = bad(e);
          }
          return new Promise<Result>((r) => setTimeout(() => r(res), 0)).then(onOk, onErr);
        },
      };
    },
    channel: (topic: string) => new Channel(topic),
    removeChannel(ch: Channel) {
      return ch.unsubscribe();
    },
    removeAllChannels() {
      return Promise.resolve([]);
    },
    auth,
    storage: { from: bucket },
  };
}
