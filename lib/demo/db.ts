/* eslint-disable @typescript-eslint/no-explicit-any */
// In-browser database for demo mode (see lib/demo/config.ts).
//
// Holds every table the app uses as plain arrays of rows, saved to the
// visitor's localStorage so a refresh keeps their orders.  Closing the demo
// (every tab of it) wipes it, so the next visit starts signed out on fresh
// sample data (see startVisit below).  Writes go through
// insertRow / updateRows / deleteRows, which also play the part of the
// Postgres triggers the real database has (daily order numbers, menu audit
// log, shift close sums, ...) and tell the realtime listeners what changed.

import { buildSeed } from './seed';

export type Row = Record<string, any>;
export type Tables = Record<string, Row[]>;

export type DemoState = {
  version: number;
  seededDay: string;              // KL date the sample data was built for
  tables: Tables;
  seq: Record<string, number>;    // last id handed out per table
  receiptNo: number;              // receipt_counter.last_no
  requestKeys: Record<string, any>;
  files: Record<string, string>;  // "bucket/path" → data: URL
};

export type DemoSession = {
  user: { id: string; email: string; user_metadata: { name?: string } };
};

const STATE_KEY = 'foohow-demo-db';
const SESSION_KEY = 'foohow-demo-session';
const STATE_VERSION = 1;

export const KL_OFFSET_MS = 8 * 3600 * 1000; // Malaysia, no daylight saving

export function klDate(t: number | string | Date = Date.now()): string {
  const ms = typeof t === 'number' ? t : new Date(t).getTime();
  return new Date(ms + KL_OFFSET_MS).toISOString().slice(0, 10);
}

const isBrowser = () => typeof window !== 'undefined' && typeof localStorage !== 'undefined';

let state: DemoState | null = null;

// ── One visit = while at least one demo tab stays open ────────────────────
//
// The client asked that pressing X (closing the page) resets the demo and
// sends the next visit back to the sign-in page, while a refresh keeps
// everything.  sessionStorage tells a refresh (same tab) from a new visit;
// a heartbeat in localStorage tells whether another demo tab is still open
// (e.g. the kitchen screen in a second tab), in which case a new tab joins
// that visit instead of wiping it.  A tab that closes removes the heartbeat
// and the remaining tabs put it straight back.

const ALIVE_KEY = 'pos-demo-alive';
const TAB_KEY = 'pos-demo-tab';
const HEARTBEAT_MS = 20_000;
const STALE_MS = 75_000; // background tabs may only tick once a minute

let visitStarted = false;

function beat() {
  try {
    localStorage.setItem(ALIVE_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

function startVisit() {
  if (visitStarted || !isBrowser()) return;
  visitStarted = true;
  try {
    const sameTab = sessionStorage.getItem(TAB_KEY) === '1';
    const last = Number(localStorage.getItem(ALIVE_KEY) || 0);
    const otherTabOpen = last > 0 && Date.now() - last < STALE_MS;
    if (!sameTab && !otherTabOpen) {
      localStorage.removeItem(STATE_KEY);
      localStorage.removeItem(SESSION_KEY);
    }
    sessionStorage.setItem(TAB_KEY, '1');
  } catch {
    /* storage blocked: every load is simply a fresh demo */
  }
  beat();
  window.setInterval(beat, HEARTBEAT_MS);
  window.addEventListener('storage', (ev) => {
    if (ev.key === ALIVE_KEY && ev.newValue === null) beat();
  });
  window.addEventListener('pagehide', () => {
    try {
      localStorage.removeItem(ALIVE_KEY);
    } catch {
      /* ignore */
    }
  });
  window.addEventListener('pageshow', (ev) => {
    if ((ev as PageTransitionEvent).persisted) beat(); // back/forward cache
  });
}

function freshState(): DemoState {
  const seed = buildSeed(Date.now());
  const seq: Record<string, number> = {};
  for (const [t, rows] of Object.entries(seed.tables)) {
    seq[t] = rows.reduce((m, r) => (typeof r.id === 'number' && r.id > m ? r.id : m), 0);
  }
  return {
    version: STATE_VERSION,
    seededDay: klDate(),
    tables: seed.tables,
    seq,
    receiptNo: seed.receiptNo,
    requestKeys: {},
    files: {},
  };
}

function readSaved(): DemoState | null {
  if (!isBrowser()) return null;
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as DemoState;
    if (s.version !== STATE_VERSION) return null;
    // Sample data is built around "today": a copy from an earlier day would
    // show an empty dashboard, so start the visitor on a fresh day.
    if (s.seededDay !== klDate()) return null;
    return s;
  } catch {
    return null;
  }
}

export function db(): DemoState {
  if (state) return state;
  startVisit();
  wireCrossTab();
  state = readSaved() ?? freshState();
  if (isBrowser()) persist();
  return state;
}

let persistWarned = false;
export function persist() {
  if (!isBrowser() || !state) return;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch (e) {
    if (!persistWarned) {
      persistWarned = true;
      console.warn('Demo: could not save to this browser (storage full?). Changes last until refresh.', e);
    }
  }
}

export function resetDemo() {
  if (!isBrowser()) return;
  try {
    localStorage.removeItem(STATE_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
  state = null;
}

// ── Session (demo sign-in) ────────────────────────────────────────────────

export function getSession(): DemoSession | null {
  if (!isBrowser()) return null;
  startVisit();
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as DemoSession) : null;
  } catch {
    return null;
  }
}

export function setSession(s: DemoSession | null) {
  if (!isBrowser()) return;
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export function actorEmail(): string | null {
  return getSession()?.user.email ?? null;
}
export function actorName(): string | null {
  const u = getSession()?.user;
  if (!u) return null;
  return u.user_metadata?.name || u.email.split('@')[0] || u.email;
}

// ── Change events (realtime) ──────────────────────────────────────────────

export type ChangeEvent = { table: string; eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Row; old: Row };
type Listener = (e: ChangeEvent) => void;
const listeners = new Set<Listener>();

export function onChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(e: ChangeEvent) {
  // Async, like real realtime: the writer's own await finishes first.
  setTimeout(() => listeners.forEach((fn) => fn(e)), 0);
}

// Another tab (e.g. the Kitchen screen next to the POS) wrote: reload and
// tell every listener so its screen refetches.
let crossTabWired = false;
function wireCrossTab() {
  if (crossTabWired || !isBrowser()) return;
  crossTabWired = true;
  window.addEventListener('storage', (ev) => {
    if (ev.key !== STATE_KEY) return;
    if (ev.newValue == null) {
      state = null;
      window.location.reload();
      return;
    }
    try {
      state = JSON.parse(ev.newValue) as DemoState;
    } catch {
      return;
    }
    for (const table of Object.keys(state.tables)) {
      emit({ table, eventType: 'UPDATE', new: {}, old: {} });
    }
  });
}

// ── Errors ────────────────────────────────────────────────────────────────

export class DbError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

// ── Row helpers ───────────────────────────────────────────────────────────

export function rows(table: string): Row[] {
  const s = db();
  if (!s.tables[table]) s.tables[table] = [];
  return s.tables[table];
}

export function nextId(table: string): number {
  const s = db();
  s.seq[table] = (s.seq[table] ?? 0) + 1;
  return s.seq[table];
}

const clone = <T,>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));
export { clone };

const nowIso = () => new Date().toISOString();

// Column defaults + BEFORE INSERT triggers.
function beforeInsert(table: string, r: Row): Row {
  const now = nowIso();
  if (r.id == null && table !== 'shop_settings') r.id = nextId(table);
  switch (table) {
    case 'orders': {
      r.created_at ??= now;
      r.order_type ??= 'dine_in';
      r.status ??= 'open';
      for (const k of ['subtotal', 'service_charge', 'tax', 'rounding', 'discount', 'total']) r[k] ??= 0;
      r.business_date ??= klDate(r.created_at);
      if (r.order_no == null) {
        if (r.order_type === 'takeaway' && r.takeaway_no != null) {
          r.order_no = r.takeaway_no;
        } else {
          const day = klDate(r.created_at);
          const max = rows('orders')
            .filter((o) => o.order_type === r.order_type && o.order_no != null && klDate(o.created_at) === day)
            .reduce((m, o) => Math.max(m, o.order_no), 0);
          r.order_no = max + 1;
          if (r.order_type === 'takeaway' && r.takeaway_no == null) r.takeaway_no = r.order_no;
        }
      }
      break;
    }
    case 'order_items':
      r.created_at ??= now;
      r.kitchen_status ??= 'pending';
      r.voided_at ??= null;
      r.category_id ??= categoryId(r.category ?? menuItem(r.menu_item_id)?.category);
      break;
    case 'payments':
      r.created_at ??= now;
      r.status ??= 'succeeded';
      break;
    case 'print_jobs':
      r.created_at ??= now;
      r.printed_at ??= null;
      break;
    case 'order_logs':
      r.created_at ??= now;
      break;
    case 'restock_requests':
      r.requested_at ??= now;
      r.fulfilled_at ??= null;
      if (r.restock_no == null) {
        const day = klDate(r.requested_at);
        r.restock_no =
          rows('restock_requests')
            .filter((x) => x.restock_no != null && klDate(x.requested_at) === day)
            .reduce((m, x) => Math.max(m, x.restock_no), 0) + 1;
      }
      break;
    case 'restock_items':
      r.created_at ??= now;
      r.archived_at ??= null;
      r.position ??= (rows('restock_items').reduce((m, x) => Math.max(m, x.position ?? 0), 0) || 0) + 10;
      break;
    case 'shift_opens':
      if (rows('shift_opens').some((s) => s.closed_at == null)) {
        throw new DbError('A shift is already open. Close it before opening a new one.', '23505');
      }
      r.opened_at ??= now;
      r.closed_at ??= null;
      break;
    case 'expenses':
      r.created_at ??= now;
      r.created_by ??= actorEmail();
      r.paid_from_drawer ??= false;
      expenseDrawer(r, null);
      break;
    case 'menu_items':
      r.created_at ??= now;
      r.options_available ??= [];
      r.is_available ??= true;
      r.temporarily_disabled ??= false;
      r.archived_at ??= null;
      r.position ??= 0;
      r.category_id = categoryId(r.category);
      if (r.category_id != null) r.station = categoryRow(r.category_id)?.station ?? r.station;
      r.station ??= 'cashier';
      break;
  }
  return r;
}

// BEFORE UPDATE triggers.  Throwing aborts the update.
function beforeUpdate(table: string, oldRow: Row, r: Row) {
  switch (table) {
    case 'shift_opens':
      if (oldRow.closed_at == null && r.closed_at != null) {
        r.closed_at = nowIso();
        const c = shiftCash(r.id, r.closed_at);
        r.cash_sales = c.cash_sales;
        r.cash_refunds = c.cash_refunds;
        r.pay_outs = c.pay_outs;
        r.expected_close = round2(Number(r.opening_float) + c.cash_sales - c.cash_refunds - c.pay_outs);
        r.variance = r.closing_count == null ? null : round2(Number(r.closing_count) - r.expected_close);
      }
      break;
    case 'expenses':
      expenseDrawer(r, oldRow);
      break;
    case 'menu_items':
      if (r.category !== oldRow.category) {
        r.category_id = categoryId(r.category);
        if (r.category_id != null) r.station = categoryRow(r.category_id)?.station ?? r.station;
      }
      break;
    case 'shop_settings':
      r.updated_at = nowIso();
      break;
    case 'orders':
      if (r.status !== oldRow.status && r.status === 'void') {
        if (rows('payments').some((p) => p.order_id === oldRow.id && p.status === 'succeeded')) {
          throw new DbError('This order already has a payment recorded. Refund it instead of removing it.');
        }
      }
      break;
  }
}

// AFTER triggers (audit log lines the real database writes).
function afterWrite(table: string, op: 'INSERT' | 'UPDATE' | 'DELETE', n: Row | null, o: Row | null) {
  if (table === 'menu_items') {
    const name = (n ?? o)!.name_en;
    let reason: string | null = null;
    let change = 'edited';
    if (op === 'INSERT') {
      reason = `Added ${name} at RM ${Number(n!.price).toFixed(2)}`;
      change = 'added';
    } else if (op === 'DELETE') {
      reason = `Deleted ${name} (never sold)`;
      change = 'deleted';
    } else if (n && o) {
      if ((n.archived_at == null) !== (o.archived_at == null)) {
        reason = n.archived_at ? `Archived ${name}` : `Restored ${name}`;
      } else if (Number(n.price) !== Number(o.price)) {
        reason = `${name} price RM ${Number(o.price).toFixed(2)} → RM ${Number(n.price).toFixed(2)}`;
      } else {
        const keys = ['price_cold', 'portion_sizes', 'options_available', 'share_discount', 'skip_kitchen_print'].filter(
          (k) => JSON.stringify(n[k] ?? null) !== JSON.stringify(o[k] ?? null)
        );
        if (keys.length) reason = `${name} ${keys.map((k) => k.replace(/_/g, ' ')).join(', ')} changed`;
      }
    }
    if (reason) {
      insertRow('order_logs', {
        order_id: null,
        table_number: null,
        action: 'menu_change',
        reason,
        actor_email: actorEmail(),
        actor_name: actorName(),
        details: { item_id: (n ?? o)!.id, item_name: name, change },
      });
    }
  } else if (table === 'shop_settings' && op === 'UPDATE' && n && o) {
    const keys = ['sst_pct', 'service_charge_pct', 'round_to_5_sen', 'takeaway_drink_fee'].filter(
      (k) => JSON.stringify(n[k] ?? null) !== JSON.stringify(o[k] ?? null)
    );
    if (keys.length) {
      insertRow('order_logs', {
        order_id: null,
        table_number: null,
        action: 'settings_change',
        reason: keys.map((k) => `${k.replace(/_/g, ' ')} ${o[k] ?? '—'} → ${n[k] ?? '—'}`).join(', '),
        actor_email: actorEmail(),
        actor_name: actorName(),
        details: Object.fromEntries(keys.map((k) => [k, { from: o[k], to: n[k] }])),
      });
    }
  } else if (table === 'shift_opens') {
    if (op === 'INSERT' && n) {
      insertRow('order_logs', {
        order_id: null, table_number: null, action: 'shift_open',
        reason: `Shift opened with RM ${Number(n.opening_float).toFixed(2)} float`,
        actor_email: actorEmail(), actor_name: actorName(),
        details: { shift_id: n.id, opening_float: n.opening_float },
      });
    } else if (op === 'UPDATE' && n && o && o.closed_at == null && n.closed_at != null) {
      insertRow('order_logs', {
        order_id: null, table_number: null, action: 'shift_close',
        reason: `Shift closed. Counted RM ${Number(n.closing_count ?? 0).toFixed(2)}, expected RM ${Number(n.expected_close ?? 0).toFixed(2)}`,
        actor_email: actorEmail(), actor_name: actorName(),
        details: { shift_id: n.id, closing_count: n.closing_count, expected: n.expected_close, variance: n.variance },
      });
    }
  } else if (table === 'expenses' && op === 'INSERT' && n) {
    insertRow('order_logs', {
      order_id: null, table_number: null, action: n.paid_from_drawer ? 'pay_out' : 'expense',
      reason: `${n.kind} RM ${Number(n.amount).toFixed(2)}${n.description ? ' · ' + n.description : ''}`,
      actor_email: actorEmail(), actor_name: actorName(),
      details: { expense_id: n.id, amount: n.amount, kind: n.kind },
    });
  } else if (table === 'print_jobs' && op === 'INSERT' && n) {
    simulatePrinter(n.id);
  }
}

// The shop laptop's printer service marks each job printed.  In the demo
// there is no printer, so pretend it printed a moment later.
function simulatePrinter(id: number) {
  if (!isBrowser()) return;
  setTimeout(() => {
    const job = rows('print_jobs').find((j) => j.id === id);
    if (!job || job.printed_at) return;
    const patch: Row = { printed_at: nowIso() };
    if (job.kind === 'test') patch.payload = { ...(job.payload ?? {}), result: { ok: true, ip: 'demo printer (simulated)' } };
    updateRows('print_jobs', (j) => j.id === id, patch);
  }, 900);
}

export function insertRow(table: string, input: Row): Row {
  const r = beforeInsert(table, clone(input));
  rows(table).push(r);
  persist();
  emit({ table, eventType: 'INSERT', new: clone(r), old: {} });
  afterWrite(table, 'INSERT', r, null);
  return r;
}

export function updateRows(table: string, match: (r: Row) => boolean, patch: Row): Row[] {
  const list = rows(table);
  const changed: Row[] = [];
  // Validate every row first so a failing trigger changes nothing.
  const plans: { idx: number; old: Row; next: Row }[] = [];
  list.forEach((r, idx) => {
    if (!match(r)) return;
    const next = { ...r, ...clone(patch) };
    beforeUpdate(table, r, next);
    plans.push({ idx, old: r, next });
  });
  for (const p of plans) {
    list[p.idx] = p.next;
    changed.push(p.next);
  }
  if (plans.length) persist();
  for (const p of plans) {
    emit({ table, eventType: 'UPDATE', new: clone(p.next), old: clone(p.old) });
    afterWrite(table, 'UPDATE', p.next, p.old);
  }
  return changed;
}

export function deleteRows(table: string, match: (r: Row) => boolean): Row[] {
  const list = rows(table);
  const gone = list.filter(match);
  if (table === 'menu_items') {
    for (const m of gone) {
      if (
        rows('order_items').some((i) => i.menu_item_id === m.id) ||
        rows('restock_requests').some((i) => i.menu_item_id === m.id)
      ) {
        throw new DbError(`"${m.name_en}" has sales or restock history, so it can't be deleted. Archive it instead.`);
      }
    }
  }
  if (!gone.length) return [];
  db().tables[table] = list.filter((r) => !match(r));
  persist();
  for (const r of gone) {
    emit({ table, eventType: 'DELETE', new: {}, old: clone(r) });
    afterWrite(table, 'DELETE', null, r);
  }
  return gone;
}

// ── Shared lookups used by triggers and RPCs ──────────────────────────────

export const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function menuItem(id: number | null | undefined): Row | undefined {
  if (id == null) return undefined;
  return rows('menu_items').find((m) => m.id === Number(id));
}

export function categoryRow(id: number | null | undefined): Row | undefined {
  if (id == null) return undefined;
  return rows('category_station_routing').find((c) => c.id === id);
}

export function categoryId(name: string | null | undefined): number | null {
  const k = (name ?? '').trim().toLowerCase();
  if (!k) return null;
  return rows('category_station_routing').find((c) => String(c.category).trim().toLowerCase() === k)?.id ?? null;
}

export function settings(): Row {
  return rows('shop_settings').find((s) => s.id === 1) ?? {};
}

export function shiftCash(shiftId: number, until: string) {
  const shift = rows('shift_opens').find((s) => s.id === shiftId);
  if (!shift) return { cash_sales: 0, cash_refunds: 0, pay_outs: 0 };
  const inWindow = (p: Row) => p.method === 'cash' && p.created_at >= shift.opened_at && p.created_at < until;
  const pays = rows('payments').filter(inWindow);
  return {
    cash_sales: round2(pays.filter((p) => p.amount > 0).reduce((s, p) => s + Number(p.amount), 0)),
    cash_refunds: round2(-pays.filter((p) => p.amount < 0).reduce((s, p) => s + Number(p.amount), 0)),
    pay_outs: round2(
      rows('expenses')
        .filter((e) => e.shift_id === shiftId && e.paid_from_drawer)
        .reduce((s, e) => s + Number(e.amount), 0)
    ),
  };
}

function expenseDrawer(r: Row, oldRow: Row | null) {
  if (!r.paid_from_drawer) {
    r.shift_id = null;
    return;
  }
  r.payment_method = 'cash';
  if (oldRow && oldRow.paid_from_drawer && oldRow.shift_id != null) {
    r.shift_id = oldRow.shift_id;
    return;
  }
  const open = rows('shift_opens')
    .filter((s) => s.closed_at == null)
    .sort((a, b) => (a.opened_at < b.opened_at ? 1 : -1))[0];
  if (!open) {
    throw new DbError('No shift is open. Open a shift on the Cashier screen before paying out from the drawer.');
  }
  if (r.business_date !== klDate()) {
    throw new DbError('A pay out from the drawer must be dated today.');
  }
  r.shift_id = open.id;
}
