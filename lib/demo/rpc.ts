/* eslint-disable @typescript-eslint/no-explicit-any */
// Demo-mode copies of the database functions in migrations/*.sql.
//
// Each one follows the latest SQL version of the same name, so the screens
// get the same answers (and the same error messages) they get from the real
// database.  If a new RPC is added to the app, add its demo twin here; an
// unknown name returns a clear "not available in the demo" error.

import {
  DbError,
  actorEmail,
  actorName,
  categoryRow,
  db,
  deleteRows,
  insertRow,
  klDate,
  menuItem,
  persist,
  round2,
  rows,
  settings,
  shiftCash,
  updateRows,
  type Row,
} from './db';
import { DEMO_STAFF_EMAIL } from './config';

const fail = (m: string): never => {
  throw new DbError(m);
};
const nowIso = () => new Date().toISOString();
const trimOrNull = (v: unknown) => {
  const s = String(v ?? '').trim();
  return s ? s : null;
};

function requireSignIn(fn: string) {
  if (!actorEmail()) fail(`${fn}: please sign in again`);
}
function isAdmin() {
  const e = actorEmail();
  return !!e && e.toLowerCase() !== DEMO_STAFF_EMAIL;
}

function order(id: number): Row | undefined {
  return rows('orders').find((o) => o.id === Number(id));
}
function paidSum(orderId: number) {
  return rows('payments')
    .filter((p) => p.order_id === orderId && p.status === 'succeeded')
    .reduce((s, p) => s + Number(p.amount), 0);
}
function patchOrder(id: number, patch: Row): Row {
  return updateRows('orders', (o) => o.id === id, patch)[0];
}

// fuhao_recompute_order
function recompute(orderId: number): Row {
  const o = order(orderId) ?? fail(`Order ${orderId} not found`);
  const s = settings();
  const svcPct = o.service_charge_pct ?? (o.order_type === 'dine_in' ? Number(s.service_charge_pct ?? 0) : 0);
  const sstPct = o.sst_pct ?? Number(s.sst_pct ?? 0);
  const sub = round2(
    rows('order_items')
      .filter((i) => i.order_id === orderId && !i.voided_at)
      .reduce((t, i) => t + Number(i.price_at_time) * Number(i.qty), 0)
  );
  const svc = round2((sub * svcPct) / 100);
  const tax = round2(((sub + svc) * sstPct) / 100);
  const disc = Math.max(0, Math.min(round2(Number(o.discount ?? 0)), sub + svc + tax));
  const gross = Math.max(0, round2(sub + svc + tax - disc));
  const rounding = round2(
    rows('payments')
      .filter((p) => p.order_id === orderId && p.status === 'succeeded')
      .reduce((t, p) => t + Number(p.rounding ?? 0), 0)
  );
  return patchOrder(orderId, {
    subtotal: sub,
    service_charge: svc,
    tax,
    discount: disc,
    discount_reason: disc > 0 ? o.discount_reason : null,
    rounding,
    total: round2(gross + rounding),
    sst_pct: sstPct,
    service_charge_pct: svcPct,
  });
}

function stationFor(categoryId: number | null | undefined, category?: string | null): string {
  const byId = categoryRow(categoryId ?? null)?.station;
  if (byId) return byId;
  const k = (category ?? '').trim().toLowerCase();
  return rows('category_station_routing').find((c) => c.category === k)?.station ?? 'cashier';
}

function log(r: Row) {
  insertRow('order_logs', { actor_email: actorEmail(), actor_name: actorName(), ...r });
}

function withRequestKey(ref: unknown, kind: string, run: () => any) {
  if (ref == null) return run();
  const keys = db().requestKeys;
  const k = String(ref);
  if (k in keys) {
    if (keys[k]) return { ...keys[k], duplicate: true };
    fail(`${kind}: this is still being saved. Please wait a moment.`);
  }
  keys[k] = null;
  try {
    const res = run();
    keys[k] = res;
    persist();
    return res;
  } catch (e) {
    delete keys[k];
    throw e;
  }
}

const orderCode = (o: Row) => (o.order_no != null ? 'D-' + String(o.order_no).padStart(3, '0') : '#' + o.id);

type Fn = (a: Row) => any;

const RPCS: Record<string, Fn> = {
  send_order(a) {
    requireSignIn('send_order');
    return withRequestKey(a.p_client_ref, 'send_order', () => {
      const type = trimOrNull(a.p_order_type) ?? 'dine_in';
      const items = a.p_items;
      if (!Array.isArray(items) || items.length === 0) fail('send_order: p_items must be a non-empty JSON array');
      if (!['dine_in', 'takeaway', 'phone'].includes(type)) fail(`send_order: unknown order type "${type}"`);
      const s = settings();
      const actorE = actorEmail() ?? a.p_taken_by_email ?? null;
      const actorN = a.p_taken_by_name ?? actorName();
      let orderId: number | null = null;
      let takeawayNo: number | null = null;
      let table: number | null = null;

      if (type === 'dine_in') {
        if (a.p_table_number == null || a.p_table_number < 1) fail('send_order: a dine-in order needs a table number');
        table = Number(a.p_table_number);
        const existing = rows('orders')
          .filter(
            (o) => o.table_number === table && o.order_type === 'dine_in' && o.paid_at == null && ['open', 'closed'].includes(o.status)
          )
          .sort((x, y) => (x.created_at < y.created_at ? 1 : -1))[0];
        orderId = existing?.id ?? null;
      } else if (a.p_order_id != null) {
        const ex = rows('orders').find(
          (o) => o.id === Number(a.p_order_id) && o.order_type === type && o.paid_at == null && ['open', 'closed'].includes(o.status)
        );
        if (!ex) fail(`send_order: order #${a.p_order_id} is already paid or removed. Start a new order.`);
        orderId = ex!.id;
        takeawayNo = ex!.takeaway_no ?? null;
      }

      const existing = orderId != null;
      const svcPct = type === 'dine_in' ? Number(s.service_charge_pct ?? 0) : 0;
      if (orderId != null) {
        const o = order(orderId)!;
        patchOrder(orderId, {
          status: 'open',
          customer_name: trimOrNull(a.p_customer_name) ?? o.customer_name ?? null,
          customer_phone: trimOrNull(a.p_customer_phone) ?? o.customer_phone ?? null,
          taken_by_email: actorE ?? o.taken_by_email,
          taken_by_name: actorN ?? o.taken_by_name,
          sst_pct: Number(s.sst_pct ?? 0),
          service_charge_pct: svcPct,
        });
      } else {
        if (type === 'takeaway') {
          const today = klDate();
          takeawayNo =
            rows('orders')
              .filter((o) => o.takeaway_no != null && klDate(o.created_at) === today)
              .reduce((m, o) => Math.max(m, o.takeaway_no), 0) + 1;
        }
        const o = insertRow('orders', {
          table_number: table,
          order_type: type,
          takeaway_no: takeawayNo,
          customer_name: trimOrNull(a.p_customer_name),
          customer_phone: trimOrNull(a.p_customer_phone),
          discount: Math.max(0, round2(Number(a.p_discount ?? 0))),
          status: 'open',
          taken_by_email: actorE,
          taken_by_name: actorN,
          sst_pct: Number(s.sst_pct ?? 0),
          service_charge_pct: svcPct,
          paid_at: null,
          voided_at: null,
          refunded_at: null,
        });
        orderId = o.id;
      }

      const allIds: number[] = [];
      const stationMap: Record<string, number[]> = {};
      const addOnly: Row[] = [];
      let anySent = false;
      for (const it of items as Row[]) {
        let menuId = it.menu_item_id == null || it.menu_item_id === '' ? null : Number(it.menu_item_id);
        let category = trimOrNull(it.category);
        const isCustom = Boolean(it.is_custom);
        const takeaway = type !== 'dine_in' || Boolean(it.takeaway);
        const price = round2(Number(it.price_at_time));
        const qty = Number(it.qty);
        if (!qty || qty < 1) fail(`send_order: "${it.name_snapshot}" needs a quantity of at least 1`);
        if (!Number.isFinite(price) || price < 0) fail(`send_order: "${it.name_snapshot}" has no valid price`);
        if (isCustom) {
          if (!trimOrNull(it.name_snapshot)) fail('send_order: custom item needs a name');
          if (price <= 0) fail(`send_order: custom item "${it.name_snapshot}" needs a price above RM 0`);
          menuId = null;
        }
        if (category == null && menuId != null) category = menuItem(menuId)?.category ?? null;
        const add = Boolean(it.add_only);
        const skip = add || (menuId != null ? Boolean(menuItem(menuId)?.skip_kitchen_print) : false);
        const line = insertRow('order_items', {
          order_id: orderId,
          menu_item_id: menuId,
          name_snapshot: it.name_snapshot,
          name_zh_snapshot: trimOrNull(it.name_zh_snapshot),
          price_at_time: price,
          options: trimOrNull(it.options),
          note: trimOrNull(it.note),
          qty,
          category,
          is_custom: isCustom,
          takeaway,
          skip_kitchen_print: skip,
          added_without_kitchen: add,
          void_reason: null,
          voided_by: null,
        });
        const station = stationFor(line.category_id, category);
        if (isCustom) {
          log({
            order_id: orderId, table_number: table, action: 'custom_item',
            reason: trimOrNull(it.note) ?? 'Custom item',
            details: { item_id: line.id, item_name: it.name_snapshot, qty, price, category, station, order_type: type, takeaway_no: takeawayNo },
          });
        }
        if (add) {
          addOnly.push({ item_id: line.id, item_name: [it.name_snapshot, trimOrNull(it.name_zh_snapshot)].filter(Boolean).join(' '), qty, price });
        } else {
          anySent = true;
        }
        allIds.push(line.id);
        if (!skip) (stationMap[station] ??= []).push(line.id);
      }

      const o = recompute(orderId!);
      if (allIds.length && anySent) {
        insertRow('print_jobs', { order_id: orderId, station: 'cashier', kind: 'order_summary', payload: { item_ids: allIds } });
      }
      if (addOnly.length) {
        log({
          order_id: orderId, table_number: table, action: 'add_no_kitchen',
          reason: addOnly.map((e) => `${e.qty}× ${e.item_name}`).join(', '),
          details: { items: addOnly, order_type: type, takeaway_no: takeawayNo },
        });
      }
      for (const [st, ids] of Object.entries(stationMap)) {
        insertRow('print_jobs', { order_id: orderId, station: st, kind: 'kitchen', payload: { item_ids: ids } });
      }
      return { order_id: orderId, existing, order_type: type, takeaway_no: o.takeaway_no ?? null, order_no: o.order_no ?? null, total: o.total };
    });
  },

  record_payment(a) {
    requireSignIn('record_payment');
    return withRequestKey(a.p_client_ref, 'record_payment', () => {
      const method = String(a.p_method ?? '').trim().toLowerCase();
      if (!['cash', 'card', 'duitnow_qr', 'ewallet', 'bank_transfer', 'other'].includes(method)) {
        fail(`record_payment: unknown payment method "${a.p_method}"`);
      }
      let o = order(a.p_order_id) ?? fail(`record_payment: order ${a.p_order_id} not found`);
      if (o.paid_at) fail(`record_payment: order ${o.id} is already paid`);
      if (['void', 'refunded'].includes(o.status)) fail(`record_payment: order ${o.id} is ${o.status} and cannot take payment`);
      let paid = paidSum(o.id);
      const remaining = round2(o.total - paid);
      if (remaining <= 0) fail(`record_payment: order ${o.id} has nothing left to pay`);
      let portion = round2(Number(a.p_amount ?? 0));
      if (portion <= 0) fail('record_payment: amount must be above RM 0');
      portion = Math.min(portion, remaining);
      const round5 = settings().round_to_5_sen ?? true;
      let charge = portion;
      let rounding = 0;
      if (method === 'cash' && round5) {
        charge = round2(Math.round(portion * 20) / 20);
        rounding = round2(charge - portion);
      }
      let received = charge;
      let change = 0;
      if (method === 'cash') {
        received = round2(Number(a.p_received ?? charge));
        if (received + 0.001 < charge) {
          fail(`record_payment: cash received RM ${received.toFixed(2)} is less than RM ${charge.toFixed(2)} due`);
        }
        change = round2(received - charge);
      }
      insertRow('payments', {
        order_id: o.id, method, amount: charge, received, change_given: change,
        status: 'succeeded', rounding, recorded_by: actorEmail(),
      });
      if (rounding !== 0) {
        o = patchOrder(o.id, { rounding: round2(Number(o.rounding ?? 0) + rounding), total: round2(Number(o.total) + rounding) });
      }
      paid = round2(paid + charge);
      if (paid + 0.001 >= o.total) {
        const s = db();
        s.receiptNo += 1;
        const receiptNo = s.receiptNo;
        patchOrder(o.id, { paid_at: nowIso(), payment_method: method, status: 'paid', receipt_no: receiptNo });
        const print = a.p_print_receipt ?? true;
        if (print) insertRow('print_jobs', { order_id: o.id, kind: 'receipt', station: 'cashier', payload: { reprint: false } });
        return { paid: true, remaining: 0, amount: charge, rounding, change, receipt_no: receiptNo, receipt_queued: Boolean(print) };
      }
      return { paid: false, remaining: round2(o.total - paid), amount: charge, rounding, change };
    });
  },

  apply_discount(a) {
    requireSignIn('apply_discount');
    const o = order(a.p_order_id) ?? fail(`apply_discount: order ${a.p_order_id} not found`);
    if (o.paid_at || ['void', 'refunded'].includes(o.status)) fail(`apply_discount: order ${o.id} is already settled`);
    if (paidSum(o.id) > 0) fail('apply_discount: part of this bill is already paid. Change the discount before taking payment.');
    const gross = round2(Number(o.subtotal ?? 0) + Number(o.service_charge ?? 0) + Number(o.tax ?? 0));
    let d = a.p_mode === 'pct' ? round2((gross * Number(a.p_value ?? 0)) / 100) : round2(Number(a.p_value ?? 0));
    d = Math.max(0, Math.min(d, gross));
    const reason = trimOrNull(a.p_reason);
    if (d > 0 && !reason) fail('apply_discount: a reason is required for a discount');
    patchOrder(o.id, { discount: d, discount_reason: d > 0 ? reason : null, discounted_by: actorEmail(), discounted_at: nowIso() });
    const n = recompute(o.id);
    log({
      order_id: o.id, table_number: n.table_number, action: 'discount', reason: reason ?? 'Discount removed',
      details: { mode: a.p_mode, value: a.p_value, amount: d, total: n.total },
    });
    return { discount: n.discount, total: n.total, rounding: n.rounding };
  },

  refund_order(a) {
    requireSignIn('refund_order');
    const reason = trimOrNull(a.p_reason) ?? fail('refund_order: a reason is required');
    const by = actorEmail() ?? a.p_by;
    const cur = order(a.p_order_id);
    if (!cur || cur.status === 'refunded' || cur.paid_at == null) {
      fail(`refund_order: order ${a.p_order_id} is already refunded or was never paid`);
    }
    const o = patchOrder(cur!.id, { status: 'refunded', refunded_at: nowIso(), refund_reason: reason, refunded_by: by });
    const byMethod = new Map<string, { amount: number; rounding: number }>();
    // Nets off earlier partial refunds (status 'refunded' rows), so a full
    // refund after a partial one gives back only what is left.
    const held = rows('payments').filter((p) => p.order_id === o.id && ['succeeded', 'refunded'].includes(p.status));
    const left = round2(held.reduce((t, p) => t + Number(p.amount), 0));
    for (const p of held) {
      const m = byMethod.get(p.method) ?? { amount: 0, rounding: 0 };
      m.amount += Number(p.amount);
      m.rounding += Number(p.rounding ?? 0);
      byMethod.set(p.method, m);
    }
    for (const [method, m] of byMethod) {
      if (round2(m.amount) === 0) continue;
      insertRow('payments', {
        order_id: o.id, method, amount: -round2(m.amount), received: -round2(m.amount), change_given: 0,
        status: 'refunded', rounding: -round2(m.rounding), recorded_by: by,
      });
    }
    insertRow('print_jobs', { order_id: o.id, kind: 'refund', station: 'cashier', payload: { reason, by, amount: left } });
    log({ order_id: o.id, table_number: o.table_number, action: 'refund', reason, actor_email: by, details: { amount: left, receipt_no: o.receipt_no } });
    return { order_id: o.id, amount: left, method: o.payment_method };
  },

  // migrations/partial_refund.sql
  refund_partial(a) {
    if (!actorEmail()) fail('Please sign in again.');
    const reason = trimOrNull(a.p_reason) ?? fail('A reason is required.');
    const by = actorEmail();
    const amount = round2(Number(a.p_amount ?? 0));
    const items: any[] = Array.isArray(a.p_items) ? a.p_items : [];
    if (amount < 0) fail("The refund amount can't be negative.");
    if (items.length === 0 && amount === 0) fail('Pick the items to refund or type an amount.');
    const cur = order(a.p_order_id) ?? fail('Order not found.');
    if (cur.paid_at == null || cur.status !== 'paid') fail(`Only a paid order can be refunded (this one is ${cur.status}).`);
    const pays = rows('payments').filter((p) => p.order_id === cur.id);

    let method = trimOrNull(a.p_method);
    if (!method && pays.some((p) => p.method === cur.payment_method)) method = cur.payment_method;
    if (!method) {
      const sums = new Map<string, number>();
      for (const p of pays) sums.set(p.method, (sums.get(p.method) ?? 0) + Number(p.amount));
      method = [...sums].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
    }
    const paid = round2(pays.filter((p) => p.method === method).reduce((t, p) => t + Number(p.amount), 0));
    if (paid <= 0) fail(`Nothing was paid by ${method} on this order.`);

    // Check every line first so a bad entry changes nothing.
    const plan = items.map((e) => {
      const qty = Number(e.qty);
      const line = rows('order_items').find((i) => i.id === Number(e.item_id) && i.order_id === cur.id && !i.voided_at);
      if (!line) fail(`Item ${e.item_id} is not on this order (or already refunded).`);
      if (!Number.isInteger(qty) || qty < 1 || qty > line!.qty) fail(`Refund quantity for ${line!.name_snapshot} must be 1 to ${line!.qty}.`);
      return { line: line!, qty };
    });
    const total0 = Number(cur.total);
    const discount0 = Number(cur.discount ?? 0);
    const snapshot = { order: { ...cur }, items: plan.map((p) => ({ ...p.line })) };

    const voidPatch = { voided_at: nowIso(), void_reason: `Refunded: ${reason}`, voided_by: by };
    const itemsLog: Row[] = [];
    const inserted: number[] = [];
    for (const { line, qty } of plan) {
      if (qty === line.qty) {
        updateRows('order_items', (i) => i.id === line.id, voidPatch);
      } else {
        updateRows('order_items', (i) => i.id === line.id, { qty: line.qty - qty });
        const { id: _id, ...rest } = line;
        void _id;
        inserted.push(insertRow('order_items', { ...rest, qty, ...voidPatch }).id);
      }
      itemsLog.push({ item_id: line.id, item_name: line.name_snapshot, qty, price: line.price_at_time });
    }
    if (amount > 0) {
      const label = `Refund RM ${amount.toFixed(2)}: ${reason}`;
      patchOrder(cur.id, {
        discount: round2(discount0 + amount),
        discount_reason: [trimOrNull(cur.discount_reason), label].filter(Boolean).join(' + '),
        discounted_by: cur.discounted_by ?? by,
        discounted_at: cur.discounted_at ?? nowIso(),
      });
    }
    const n = recompute(cur.id);
    const refund = round2(total0 - Number(n.total));
    const undo = (msg: string): never => {
      // The SQL runs in one transaction; put the bill back as it was.
      patchOrder(cur.id, snapshot.order);
      for (const it of snapshot.items) updateRows('order_items', (i) => i.id === it.id, it);
      if (inserted.length) deleteRows('order_items', (i) => inserted.includes(i.id));
      recompute(cur.id);
      return fail(msg);
    };
    if (refund <= 0) undo("This refund doesn't change the bill.");
    if (refund > paid) undo(`Can't refund RM ${refund.toFixed(2)} by ${method} — only RM ${paid.toFixed(2)} was paid that way.`);

    insertRow('payments', {
      order_id: cur.id, method, amount: -refund, received: -refund, change_given: 0,
      status: 'refunded', rounding: 0, recorded_by: by,
    });
    if (Number(n.total) <= 0) {
      patchOrder(cur.id, { status: 'refunded', refunded_at: nowIso(), refund_reason: reason, refunded_by: by });
    }
    insertRow('print_jobs', { order_id: cur.id, kind: 'refund', station: 'cashier', payload: { reason, by, amount: refund, partial: true } });
    log({
      order_id: cur.id, table_number: cur.table_number, action: 'refund', reason, actor_email: by,
      details: {
        amount: refund, partial: true, method, receipt_no: cur.receipt_no, items: itemsLog,
        typed_amount: amount, old_total: total0, new_total: n.total,
      },
    });
    return { order_id: cur.id, amount: refund, method, total: n.total };
  },

  void_order_item(a) {
    requireSignIn('void_order_item');
    const reason = trimOrNull(a.p_reason) ?? fail('A reason is required to remove an item');
    const item = rows('order_items').find((i) => i.id === Number(a.p_item_id)) ?? fail(`Item ${a.p_item_id} not found`);
    const o = order(item.order_id)!;
    if (o.paid_at || ['void', 'refunded'].includes(o.status)) fail('This order is already settled. Refund it instead.');
    if (paidSum(o.id) > 0) fail("Part of this bill is already paid, so items can't be removed now.");
    if (item.voided_at) fail('This item was already removed');
    const [v] = updateRows('order_items', (i) => i.id === item.id, {
      voided_at: nowIso(), void_reason: reason, voided_by: actorEmail() ?? 'staff',
    });
    const n = recompute(o.id);
    if (!v.skip_kitchen_print) {
      insertRow('print_jobs', {
        order_id: o.id, kind: 'void', station: stationFor(v.category_id, v.category ?? menuItem(v.menu_item_id)?.category),
        payload: { item_id: v.id, reason },
      });
    }
    log({
      order_id: o.id, table_number: n.table_number, action: 'remove_item', reason,
      details: { item_id: v.id, item_name: trimOrNull(a.p_item_label) ?? v.name_snapshot, qty: v.qty, price: v.price_at_time },
    });
    return { order_id: o.id, total: n.total };
  },

  move_order_to_table(a) {
    requireSignIn('move_order_to_table');
    const reason = trimOrNull(a.p_reason) ?? fail('A reason is required to change the table.');
    const to = Number(a.p_to_table);
    if (!to || to < 1) fail('Enter a valid table number.');
    const o = order(a.p_order_id) ?? fail('Order not found.');
    if (o.order_type !== 'dine_in') fail('Only dine-in orders have a table.');
    if (o.paid_at || !['open', 'closed'].includes(o.status)) fail('This order is already paid or removed.');
    if (o.table_number === to) fail("That is already this order's table.");
    const target = rows('orders')
      .filter((x) => x.table_number === to && x.order_type === 'dine_in' && x.paid_at == null && ['open', 'closed'].includes(x.status) && x.id !== o.id)
      .sort((x, y) => (x.created_at < y.created_at ? -1 : 1))[0];
    if (target) return mergeOrders(o.id, target.id, reason, o.table_number, to);
    patchOrder(o.id, { table_number: to });
    log({ order_id: o.id, table_number: to, action: 'change_table', reason, details: { from_table: o.table_number, to_table: to } });
    return { merged: false, order_id: o.id };
  },

  merge_orders(a) {
    requireSignIn('merge_orders');
    const f = order(a.p_from);
    const i = order(a.p_into);
    if ((f?.table_number ?? null) !== (i?.table_number ?? null)) fail('These orders are on different tables. Use Change table instead.');
    return mergeOrders(Number(a.p_from), Number(a.p_into), a.p_reason, f?.table_number ?? null, i?.table_number ?? null);
  },

  // migrations/hide_drawer_from_staff.sql: staff never see drawer money.
  current_shift() {
    if (!actorEmail()) fail('Please sign in again');
    const s = rows('shift_opens')
      .filter((x) => x.closed_at == null)
      .sort((x, y) => (x.opened_at < y.opened_at ? 1 : -1))[0];
    if (!s) return null;
    if (isAdmin()) return { ...s };
    return { id: s.id, business_date: s.business_date, opened_at: s.opened_at, opened_by: s.opened_by, closed_at: null };
  },

  open_shift(a) {
    if (!actorEmail()) fail('Please sign in again');
    const f = a.p_float == null ? NaN : Number(a.p_float);
    if (!(f >= 0)) fail('Enter a valid float amount');
    if (f > 100000) fail('That float is too large');
    return insertRow('shift_opens', { business_date: klDate(), opening_float: round2(f), opened_by: actorEmail() ?? 'staff' }).id;
  },

  // migrations/admin_only_close_payout.sql
  close_shift(a) {
    if (!actorEmail()) fail('Please sign in again');
    if (!isAdmin()) fail('Only an admin can close the shift');
    const c = a.p_count == null ? NaN : Number(a.p_count);
    if (!(c >= 0)) fail('Enter a valid amount');
    if (c > 100000) fail('That amount is too large');
    const [s] = updateRows('shift_opens', (x) => x.id === Number(a.p_shift_id) && x.closed_at == null, {
      closed_at: nowIso(), closed_by: actorEmail() ?? 'staff', closing_count: round2(c), notes: trimOrNull(a.p_notes),
    });
    if (!s) fail('This shift was already closed on another device.');
    return { ...s };
  },

  shift_cash_summary(a) {
    if (!actorEmail()) fail('Please sign in again');
    if (!isAdmin()) fail('Only an admin can see the drawer total');
    const s = rows('shift_opens').find((x) => x.id === Number(a.p_shift_id)) ?? fail('Shift not found');
    const c = shiftCash(s.id, s.closed_at ?? nowIso());
    const list = rows('expenses')
      .filter((e) => e.shift_id === s.id && e.paid_from_drawer)
      .sort((x, y) => (x.created_at < y.created_at ? -1 : 1))
      .map((e) => ({
        id: e.id, amount: e.amount, kind: e.kind,
        description: trimOrNull(e.description) ?? trimOrNull(e.supplier) ?? trimOrNull(e.staff_name),
        note: e.note, created_by: e.created_by, created_at: e.created_at,
      }));
    return {
      shift_id: s.id, opening_float: s.opening_float, cash_sales: c.cash_sales, cash_refunds: c.cash_refunds,
      pay_outs: c.pay_outs, pay_out_list: list,
      expected: round2(Number(s.opening_float) + c.cash_sales - c.cash_refunds - c.pay_outs),
      closed: s.closed_at != null,
    };
  },

  record_pay_out(a) {
    if (!actorEmail()) fail('Please sign in again');
    if (!isAdmin()) fail('Only an admin can pay out from the drawer');
    const amt = Number(a.p_amount);
    if (!amt || amt <= 0) fail('Enter an amount greater than 0');
    if (amt > 5000) fail('A pay out over RM 5000 is not allowed from the drawer');
    if (!['wages', 'meal', 'purchase', 'other', 'rent', 'utility'].includes(a.p_kind)) fail('Pick a category');
    if (!trimOrNull(a.p_description) && !trimOrNull(a.p_supplier) && !trimOrNull(a.p_staff_name)) fail('Say what the money is for');
    if (a.p_client_ref != null) {
      const ex = rows('expenses').find((e) => e.client_ref === a.p_client_ref);
      if (ex) return ex.id;
    }
    const wages = a.p_kind === 'wages';
    return insertRow('expenses', {
      kind: a.p_kind, business_date: klDate(), amount: round2(amt), payment_method: 'cash',
      description: trimOrNull(a.p_description), supplier: trimOrNull(a.p_supplier), staff_name: trimOrNull(a.p_staff_name),
      note: trimOrNull(a.p_note), receipt_url: a.p_receipt_url ?? null, created_by: actorEmail(),
      paid_from_drawer: true, client_ref: a.p_client_ref ?? null,
      hours: wages ? a.p_hours ?? null : null, normal_wage: wages ? a.p_normal_wage ?? null : null,
      ot_amount: wages ? a.p_ot_amount ?? null : null, other_amount: wages ? a.p_other_amount ?? null : null,
    }).id;
  },

  correct_shift_float(a) {
    if (!isAdmin()) fail('Only an admin can correct the opening float');
    const f = Number(a.p_float);
    if (a.p_float == null || !Number.isFinite(f) || f < 0) fail('Enter a valid float amount');
    const reason = trimOrNull(a.p_reason) ?? fail('Give a reason for the correction');
    const s = rows('shift_opens').find((x) => x.id === Number(a.p_shift_id)) ?? fail('Shift not found');
    const patch: Row = { opening_float: round2(f) };
    if (s.closed_at && s.expected_close != null) {
      patch.expected_close = round2(Number(s.expected_close) + (f - Number(s.opening_float)));
      patch.variance = s.closing_count == null ? null : round2(Number(s.closing_count) - patch.expected_close);
    }
    updateRows('shift_opens', (x) => x.id === s.id, patch);
    log({
      order_id: null, table_number: null, action: 'float_correction', reason,
      details: { shift_id: s.id, from: s.opening_float, to: round2(f) },
    });
    return null;
  },

  reorder_menu_items(a) {
    if (!isAdmin()) fail('Only admins can change the menu order');
    (a.p_ids as number[]).forEach((id, i) => updateRows('menu_items', (m) => m.id === Number(id), { position: (i + 1) * 10 }));
    return null;
  },

  reorder_restock_items(a) {
    if (!isAdmin()) fail('Only admins can change the restock list order');
    (a.p_ids as number[]).forEach((id, i) => updateRows('restock_items', (m) => m.id === Number(id), { position: (i + 1) * 10 }));
    return null;
  },

  save_menu_category(a) {
    if (!isAdmin()) fail('Only admins can change categories');
    const name = String(a.p_name ?? '').trim();
    const newKey = name.toLowerCase();
    const oldKey = String(a.p_old_key ?? '').trim().toLowerCase();
    if (!name) fail('Category name is required');
    if (!['kitchen', 'cashier', 'bar'].includes(a.p_station)) fail(`Unknown printer: ${a.p_station}`);
    const cats = () => rows('category_station_routing');
    let id: number;
    if (!oldKey) {
      if (cats().some((c) => c.category === newKey)) fail(`A category called "${name}" already exists`);
      id = insertRow('category_station_routing', {
        category: newKey, station: a.p_station, name, name_zh: trimOrNull(a.p_name_zh),
        emoji: trimOrNull(a.p_emoji), position: a.p_position ?? 0, packaging_fee: false,
      }).id;
    } else {
      const cur = cats().find((c) => c.category === oldKey) ?? fail('Category not found');
      if (newKey !== oldKey && cats().some((c) => c.category === newKey)) fail(`A category called "${name}" already exists`);
      id = cur.id;
      updateRows('category_station_routing', (c) => c.id === id, {
        category: newKey, station: a.p_station, name, name_zh: trimOrNull(a.p_name_zh),
        emoji: trimOrNull(a.p_emoji), position: a.p_position ?? cur.position,
      });
    }
    const keys = [newKey, oldKey].filter(Boolean);
    updateRows(
      'menu_items',
      (m) => m.category_id !== id && keys.includes(String(m.category ?? '').trim().toLowerCase()),
      { category_id: id }
    );
    updateRows('menu_items', (m) => m.category_id === id && (m.category !== name || m.station !== a.p_station), {
      category: name,
      station: a.p_station,
    });
    return { key: newKey, id };
  },

  set_category_packaging_fee(a) {
    if (!isAdmin()) fail('Only admins can change categories');
    const k = String(a.p_key ?? '').trim().toLowerCase();
    const n = updateRows('category_station_routing', (c) => c.category === k, { packaging_fee: Boolean(a.p_on) });
    if (!n.length) fail('Category not found');
    return null;
  },

  delete_menu_category(a) {
    if (!isAdmin()) fail('Only admins can change categories');
    const k = String(a.p_key ?? '').trim().toLowerCase();
    const cat = rows('category_station_routing').find((c) => c.category === k);
    const items = rows('menu_items').filter(
      (m) => (cat && m.category_id === cat.id) || String(m.category ?? '').trim().toLowerCase() === k
    );
    if (items.length) {
      const arch = items.filter((m) => m.archived_at).length;
      fail(
        `This category still has ${items.length} menu item(s)${arch ? ` (${arch} archived)` : ''}. Move them to another category first.`
      );
    }
    if (cat) deleteRows('category_station_routing', (c) => c.id === cat.id);
    return null;
  },
};

function mergeOrders(fromId: number, intoId: number, reasonIn: unknown, fromTable: number | null, toTable: number | null) {
  if (!fromId || !intoId || fromId === intoId) fail('Pick two different orders to combine.');
  const f = order(fromId);
  const i = order(intoId);
  if (!f || !i) fail('Order not found.');
  if (f!.order_type !== 'dine_in' || i!.order_type !== 'dine_in') fail('Only dine-in table orders can be combined.');
  const live = (o: Row) => o.paid_at == null && ['open', 'closed'].includes(o.status);
  if (!live(f!) || !live(i!)) fail('One of these orders is already paid or removed. Refresh and try again.');
  if (paidSum(fromId) > 0 || paidSum(intoId) > 0) {
    fail('One of these orders already has a payment recorded (split bill). Finish or refund that payment first.');
  }
  const fromCode = orderCode(f!);
  const intoCode = orderCode(i!);
  const moved = updateRows('order_items', (x) => x.order_id === fromId, { order_id: intoId }).length;
  updateRows('print_jobs', (j) => j.order_id === fromId && j.printed_at == null, { order_id: intoId });
  const fd = Number(f!.discount ?? 0);
  const id = Number(i!.discount ?? 0);
  patchOrder(intoId, {
    discount: round2(fd + id),
    discount_reason:
      fd > 0 && id > 0 ? [i!.discount_reason, f!.discount_reason].filter(Boolean).join(' + ') : fd > 0 ? f!.discount_reason : i!.discount_reason,
    status: f!.status === 'open' || i!.status === 'open' ? 'open' : i!.status,
  });
  patchOrder(fromId, {
    status: 'void', voided_at: nowIso(), void_reason: 'Combined into ' + intoCode, voided_by: actorEmail(),
    merged_into: intoId, discount: 0,
  });
  recompute(fromId);
  const n = recompute(intoId);
  const reason = trimOrNull(reasonIn);
  log({
    order_id: fromId, table_number: toTable ?? n.table_number, action: 'change_table',
    reason: reason ?? 'Combined with ' + intoCode,
    details: {
      from_table: fromTable ?? f!.table_number, to_table: toTable ?? n.table_number, merged: true,
      from_order_id: fromId, from_code: fromCode, into_order_id: intoId, into_code: intoCode,
      lines_moved: moved, from_total: f!.total, new_total: n.total,
    },
  });
  return { merged: true, order_id: intoId, from_id: fromId, from_code: fromCode, into_code: intoCode, total: n.total };
}

export function callRpc(name: string, args: Row): any {
  const fn = RPCS[name];
  if (!fn) throw new DbError(`"${name}" is not available in the demo.`);
  return fn(args ?? {});
}
