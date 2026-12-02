/* eslint-disable @typescript-eslint/no-explicit-any */
// Sample data for demo mode: a made-up dim sum shop with a full menu, three
// weeks of sales history (so the dashboard, reports and rankings have
// something to show), today's shift, a few tables eating right now, a
// pending restock request, expenses and log entries.
//
// Everything is generated relative to "now" with a fixed random seed, so a
// fresh demo always looks lived-in and consistent.

type Row = Record<string, any>;

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MIN = 60_000;
const KL = 8 * HOUR;

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const iso = (t: number) => new Date(t).toISOString();
const klDay = (t: number) => new Date(t + KL).toISOString().slice(0, 10);

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Shop ──────────────────────────────────────────────────────────────────

const HISTORY_DAYS = 35;
const SST = 6;
const SVC = 10;

const CATEGORIES: Row[] = [
  { id: 1, category: 'dim sum', name: 'Dim Sum', name_zh: '點心', emoji: '🥟', station: 'cashier', position: 10, packaging_fee: false },
  { id: 2, category: 'buns', name: 'Buns', name_zh: '包點', emoji: '🫓', station: 'cashier', position: 20, packaging_fee: false },
  { id: 3, category: 'noodles', name: 'Noodles', name_zh: '麵類', emoji: '🍜', station: 'kitchen', position: 30, packaging_fee: false },
  { id: 4, category: 'fried', name: 'Fried', name_zh: '油炸', emoji: '🍤', station: 'kitchen', position: 40, packaging_fee: false },
  { id: 5, category: 'rice', name: 'Rice', name_zh: '飯 / 粥', emoji: '🍚', station: 'kitchen', position: 50, packaging_fee: false },
  { id: 6, category: 'roasted', name: 'Roasted', name_zh: '燒味', emoji: '🍖', station: 'cashier', position: 60, packaging_fee: false },
  { id: 7, category: 'drinks', name: 'Drinks', name_zh: '飲料', emoji: '🫖', station: 'bar', position: 70, packaging_fee: true },
  { id: 8, category: 'other', name: 'Other', name_zh: '其他', emoji: '🍽️', station: 'cashier', position: 80, packaging_fee: false },
];

const DIM_SUM_MODS = [
  { label: 'No pork', label_zh: '走豬' },
  { label: 'Extra chilli sauce', label_zh: '加辣醬' },
];
const NOODLE_MODS = [
  { label: 'Yellow noodle', label_zh: '黃麵', group: 'Noodle 麵類' },
  { label: 'Kway teow', label_zh: '粿條', group: 'Noodle 麵類' },
  { label: 'Bee hoon', label_zh: '米粉', group: 'Noodle 麵類' },
  { label: 'Less oil', label_zh: '少油' },
  { label: 'No spring onion', label_zh: '走蔥' },
  { label: 'Add egg', label_zh: '加蛋', price: 1.5 },
  { label: 'Add prawns', label_zh: '加蝦', price: 3 },
];
const RICE_MODS = [
  { label: 'Less salt', label_zh: '少鹽' },
  { label: 'Add fried egg', label_zh: '加煎蛋', price: 1.5 },
];
const DRINK_MODS = [
  { label: 'Less sugar', label_zh: '少糖' },
  { label: 'No sugar', label_zh: '走糖' },
  { label: 'Less ice', label_zh: '少冰' },
];

// [name_en, name_zh, price, category, extra]
const MENU: [string, string, number, string, Row?][] = [
  ['Har Gow', '蝦餃', 8.8, 'Dim Sum', { options_available: DIM_SUM_MODS, share_discount: 0.5 }],
  ['Siu Mai', '燒賣', 7.8, 'Dim Sum', { options_available: DIM_SUM_MODS, share_discount: 0.5 }],
  ['Chicken Feet', '鳳爪', 7.8, 'Dim Sum', { options_available: DIM_SUM_MODS }],
  ['Steamed Spare Ribs', '排骨', 8.5, 'Dim Sum', { options_available: DIM_SUM_MODS }],
  ['Lotus Leaf Rice', '糯米雞', 9.5, 'Dim Sum'],
  ['Turnip Cake', '蘿蔔糕', 7.2, 'Dim Sum'],
  ['Shui Jiao (per piece)', '水餃', 1.2, 'Dim Sum', { sold_by_piece: true, options_available: [{ label: 'Add chilli oil', label_zh: '加辣油', price: 0.5 }] }],
  ['Egg Tart', '蛋撻', 2.8, 'Dim Sum', { skip_kitchen_print: true }],
  ['Char Siu Bao', '叉燒包', 6.8, 'Buns'],
  ['Custard Bun', '奶皇包', 6.2, 'Buns'],
  ['Big Pork Bun', '大包', 5.8, 'Buns'],
  ['Lotus Paste Bun', '蓮蓉包', 5.2, 'Buns'],
  ['Char Kway Teow', '炒粿條', 13.5, 'Noodles', { options_available: NOODLE_MODS }],
  ['Wonton Noodles', '雲吞麵', 12.8, 'Noodles', { options_available: NOODLE_MODS }],
  ['Beef Hor Fun', '滑蛋牛河', 15.8, 'Noodles', { options_available: NOODLE_MODS }],
  ['Dry Pan Mee', '乾撈板麵', 11.8, 'Noodles', { options_available: NOODLE_MODS }],
  ['Fried Prawn Dumpling', '炸蝦餃', 8.8, 'Fried', { options_available: [{ label: 'Extra mayo', label_zh: '加沙律醬' }] }],
  ['Spring Roll', '春卷', 6.8, 'Fried'],
  ['Salt & Pepper Squid', '椒鹽蘇東', 16.8, 'Fried'],
  ['Yang Chow Fried Rice', '揚州炒飯', 13.8, 'Rice', { options_available: RICE_MODS, share_discount: 1 }],
  ['Salted Fish Fried Rice', '鹹魚雞粒炒飯', 14.8, 'Rice', { options_available: RICE_MODS }],
  ['Century Egg Congee', '皮蛋瘦肉粥', 9.8, 'Rice', { options_available: [{ label: 'Add you tiao', label_zh: '加油條', price: 1.5 }] }],
  ['Char Siu', '叉燒', 12.8, 'Roasted', {
    portion_sizes: [
      { label: '1 person', label_zh: '1人份', price: 12.8 },
      { label: '2 people', label_zh: '2人份', price: 24 },
      { label: '4 people', label_zh: '4人份', price: 45 },
    ],
  }],
  ['Roast Pork', '燒肉', 13.8, 'Roasted', {
    portion_sizes: [
      { label: '1 person', label_zh: '1人份', price: 13.8 },
      { label: '2 people', label_zh: '2人份', price: 26 },
    ],
  }],
  ['Roast Duck (quarter)', '燒鴨(四分一)', 28.8, 'Roasted'],
  ['Chinese Tea (per pax)', '中國茶', 2.0, 'Drinks'],
  ['Kopi', '咖啡', 3.0, 'Drinks', { price_cold: 3.6, options_available: DRINK_MODS }],
  ['Kopi O', '咖啡烏', 2.6, 'Drinks', { price_cold: 3.2, options_available: DRINK_MODS, variant_parent: 'Kopi' }],
  ['Kopi C', '咖啡C', 3.0, 'Drinks', { price_cold: 3.6, options_available: DRINK_MODS, variant_parent: 'Kopi' }],
  ['Teh', '奶茶', 3.0, 'Drinks', { price_cold: 3.6, options_available: DRINK_MODS }],
  ['Teh O', '茶烏', 2.4, 'Drinks', { price_cold: 3.0, options_available: DRINK_MODS, variant_parent: 'Teh' }],
  ['Soy Milk', '豆漿', 3.2, 'Drinks', { price_cold: 3.5, options_available: DRINK_MODS }],
  ['Chrysanthemum Tea', '菊花茶', 3.5, 'Drinks', { price_cold: 3.8 }],
  ['Mango Pudding', '芒果布丁', 5.8, 'Other'],
  ['Red Bean Soup', '紅豆沙', 4.5, 'Other'],
];

const STAFF = [
  { email: 'amy@demo.pos', name: 'Amy' },
  { email: 'ben@demo.pos', name: 'Ben' },
  { email: 'owner@demo.pos', name: 'Demo Owner' },
];

const RESTOCK_ITEMS: [string, string, string, string | null][] = [
  ['Har Gow', '蝦餃', 'baskets', 'Har Gow'],
  ['Siu Mai', '燒賣', 'baskets', 'Siu Mai'],
  ['Char Siu Bao', '叉燒包', 'trays', 'Char Siu Bao'],
  ['Custard Bun', '奶皇包', 'trays', 'Custard Bun'],
  ['Spring Roll', '春卷', 'packs', 'Spring Roll'],
  ['Egg Tart', '蛋撻', 'trays', 'Egg Tart'],
  ['Wonton (frozen)', '雲吞', 'packs', null],
  ['Chilli sauce', '辣椒醬', 'bottles', null],
];

export function buildSeed(nowMs: number): { tables: Record<string, Row[]>; receiptNo: number } {
  const rand = prng(20261202);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);

  const todayStart = Math.floor((nowMs + KL) / DAY) * DAY - KL;
  const catByName = new Map(CATEGORIES.map((c) => [c.name.toLowerCase(), c]));

  // ── Menu ────────────────────────────────────────────────────────────────
  const menu: Row[] = [];
  const posInCat: Record<string, number> = {};
  MENU.forEach(([name_en, name_zh, price, category, extra], i) => {
    const cat = catByName.get(category.toLowerCase())!;
    posInCat[category] = (posInCat[category] ?? 0) + 10;
    const { variant_parent, ...rest } = extra ?? {};
    menu.push({
      id: i + 1,
      name_en,
      name_zh,
      price,
      price_cold: null,
      image_url: null,
      options_available: [],
      category,
      category_id: cat.id,
      is_available: true,
      temporarily_disabled: false,
      station: cat.station,
      share_discount: 0,
      position: posInCat[category],
      portion_sizes: null,
      sold_by_piece: false,
      skip_kitchen_print: false,
      archived_at: null,
      archived_by: null,
      variant_of: null,
      created_at: iso(todayStart - 40 * DAY),
      ...rest,
      _variant_parent: variant_parent,
    });
  });
  for (const m of menu) {
    if (m._variant_parent) m.variant_of = menu.find((x) => x.name_en === m._variant_parent)!.id;
    delete m._variant_parent;
  }
  // One item paused for today, to show the "sold out" switch.
  menu.find((m) => m.name_en === 'Salt & Pepper Squid')!.temporarily_disabled = true;
  const byName = (n: string) => menu.find((m) => m.name_en === n)!;

  const settings: Row = {
    id: 1,
    shop_name: 'Golden Dumpling House',
    shop_name_zh: '金餃子點心',
    address: '12 Jalan Contoh, 50000 Kuala Lumpur',
    phone: '03-1234 5678',
    tax_id: 'SST-DEMO-0001',
    company_reg_no: '202601000000 (DEMO)',
    wifi_ssid: 'GoldenDumpling-Guest',
    wifi_password: 'dimsum123',
    receipt_thank_you: 'Thank you! 多謝光臨',
    receipt_come_again: 'Please come again',
    payment_qr_url: '',
    sst_pct: SST,
    service_charge_pct: SVC,
    round_to_5_sen: true,
    takeaway_drink_fee: 0.3,
    print_customer_copy: true,
    updated_at: iso(todayStart - 10 * DAY),
  };

  // ── Orders, lines, payments ─────────────────────────────────────────────
  const orders: Row[] = [];
  const items: Row[] = [];
  const payments: Row[] = [];
  const logs: Row[] = [];
  const shifts: Row[] = [];
  const expenses: Row[] = [];
  let orderId = 0;
  let itemId = 0;
  let payId = 0;
  let logId = 0;
  let receiptNo = 1000;
  const orderNo: Record<string, number> = {};

  const sellable = menu.filter((m) => !m.sold_by_piece);
  const drinks = sellable.filter((m) => m.category === 'Drinks');
  const food = sellable.filter((m) => m.category !== 'Drinks');

  function addLog(t: number, r: Row) {
    logs.push({ id: ++logId, order_id: null, table_number: null, details: null, created_at: iso(t), ...r });
  }

  function makeLine(m: Row, qty: number, orderIdNum: number, t: number, takeaway: boolean, status: string): Row {
    let price = m.price;
    const opts: string[] = [];
    if (m.portion_sizes?.length) {
      const size = pick(m.portion_sizes as Row[]);
      price = size.price;
      opts.push(size.label);
    }
    if (m.price_cold != null && rand() < 0.55) {
      price = m.price_cold;
      opts.push('Cold');
    }
    const mods = (m.options_available as Row[]).filter((o) => !o.group);
    if (mods.length && rand() < 0.3) {
      const o = pick(mods);
      if (o.price) {
        price = r2(price + o.price);
        opts.push(`${o.label} (+RM${Number(o.price).toFixed(2)})`);
      } else opts.push(o.label);
    }
    return {
      id: ++itemId,
      order_id: orderIdNum,
      menu_item_id: m.id,
      name_snapshot: m.name_en,
      name_zh_snapshot: m.name_zh,
      qty,
      price_at_time: price,
      options: opts.length ? opts.join(', ') : null,
      note: null,
      kitchen_status: status,
      voided_at: null,
      void_reason: null,
      voided_by: null,
      category: m.category,
      category_id: m.category_id,
      is_custom: false,
      takeaway,
      skip_kitchen_print: m.skip_kitchen_print,
      added_without_kitchen: false,
      created_at: iso(t),
    };
  }

  function totals(o: Row, lines: Row[]) {
    const sub = r2(lines.filter((l) => !l.voided_at).reduce((s, l) => s + l.price_at_time * l.qty, 0));
    const svc = r2((sub * o.service_charge_pct) / 100);
    const tax = r2(((sub + svc) * o.sst_pct) / 100);
    const disc = Math.min(r2(o.discount ?? 0), sub + svc + tax);
    o.subtotal = sub;
    o.service_charge = svc;
    o.tax = tax;
    o.discount = disc;
    o.total = r2(sub + svc + tax - disc);
    o.rounding = 0;
  }

  function newOrder(t: number, type: 'dine_in' | 'takeaway', table: number | null, by: Row): Row {
    const day = klDay(t);
    const k = `${day}:${type}`;
    orderNo[k] = (orderNo[k] ?? 0) + 1;
    return {
      id: ++orderId,
      table_number: type === 'dine_in' ? table : null,
      order_type: type,
      takeaway_no: type === 'takeaway' ? orderNo[k] : null,
      order_no: orderNo[k],
      customer_name: null,
      customer_phone: null,
      status: 'open',
      subtotal: 0, service_charge: 0, tax: 0, rounding: 0, discount: 0, discount_reason: null, total: 0,
      created_at: iso(t),
      paid_at: null,
      payment_method: null,
      voided_at: null, void_reason: null, voided_by: null,
      refunded_at: null, refund_reason: null, refunded_by: null,
      taken_by_email: by.email,
      taken_by_name: by.name,
      sst_pct: SST,
      service_charge_pct: type === 'dine_in' ? SVC : 0,
      discounted_by: null, discounted_at: null,
      receipt_no: null,
      business_date: day,
      merged_into: null,
    };
  }

  function pay(o: Row, t: number) {
    const roll = rand();
    const method = roll < 0.5 ? 'cash' : roll < 0.8 ? 'duitnow_qr' : 'card';
    let amount = o.total;
    let rounding = 0;
    let received = amount;
    let change = 0;
    if (method === 'cash') {
      amount = r2(Math.round(o.total * 20) / 20);
      rounding = r2(amount - o.total);
      o.rounding = rounding;
      o.total = amount;
      const notes = [amount, Math.ceil(amount / 10) * 10, Math.ceil(amount / 50) * 50, Math.ceil(amount / 100) * 100];
      received = r2(pick(notes));
      change = r2(received - amount);
    }
    payments.push({
      id: ++payId, order_id: o.id, method, amount, received, change_given: change, status: 'succeeded',
      rounding, recorded_by: pick(STAFF).email, created_at: iso(t),
    });
    o.status = 'paid';
    o.paid_at = iso(t);
    o.payment_method = method;
    o.receipt_no = ++receiptNo;
  }

  function fillOrder(o: Row, t: number, status: string) {
    const takeaway = o.order_type === 'takeaway';
    const nFood = 1 + Math.floor(rand() * 4);
    const used = new Set<number>();
    const lines: Row[] = [];
    for (let i = 0; i < nFood; i++) {
      const m = pick(food);
      if (used.has(m.id) || m.temporarily_disabled) continue;
      used.add(m.id);
      lines.push(makeLine(m, rand() < 0.7 ? 1 : 2, o.id, t, takeaway, status));
    }
    const nDrinks = Math.floor(rand() * 3);
    for (let i = 0; i < nDrinks; i++) {
      const m = pick(drinks);
      if (used.has(m.id)) continue;
      used.add(m.id);
      lines.push(makeLine(m, rand() < 0.6 ? 1 : 2, o.id, t, takeaway, status));
    }
    if (!lines.length) lines.push(makeLine(byName('Har Gow'), 1, o.id, t, takeaway, status));
    items.push(...lines);
    return lines;
  }

  // Past five weeks.
  for (let d = HISTORY_DAYS; d >= 1; d--) {
    const dayStart = todayStart - d * DAY;
    const dow = new Date(dayStart + KL).getUTCDay();
    const weekend = dow === 0 || dow === 6;
    const openedAt = dayStart + 7.5 * HOUR;
    const closedAt = dayStart + 15.5 * HOUR;
    const shiftId = shifts.length + 1;
    const n = Math.round(between(14, 26) * (weekend ? 1.35 : 1));
    const times = Array.from({ length: n }, () => dayStart + between(8, 14.5) * HOUR).sort((a, b) => a - b);
    for (const t of times) {
      const type = rand() < 0.75 ? 'dine_in' : 'takeaway';
      const by = pick(STAFF.slice(0, 2));
      const o = newOrder(t, type, type === 'dine_in' ? 1 + Math.floor(rand() * 15) : null, by);
      const lines = fillOrder(o, t, 'served');
      if (rand() < 0.04 && lines.length > 1) {
        const l = lines[lines.length - 1];
        l.voided_at = iso(t + 5 * MIN);
        l.void_reason = 'Customer changed mind';
        l.voided_by = by.email;
        addLog(t + 5 * MIN, {
          order_id: o.id, table_number: o.table_number, action: 'remove_item', reason: 'Customer changed mind',
          actor_email: by.email, actor_name: by.name,
          details: { item_id: l.id, item_name: l.name_snapshot, qty: l.qty, price: l.price_at_time },
        });
      }
      if (rand() < 0.06) {
        o.discount = 5;
        o.discount_reason = 'Regular customer';
        o.discounted_by = 'owner@demo.pos';
        o.discounted_at = iso(t + 20 * MIN);
      }
      totals(o, lines);
      if (o.discount > 0) {
        addLog(t + 20 * MIN, {
          order_id: o.id, table_number: o.table_number, action: 'discount', reason: 'Regular customer',
          actor_email: 'owner@demo.pos', actor_name: 'Demo Owner',
          details: { mode: 'amount', value: 5, amount: 5, total: o.total },
        });
      }
      orders.push(o);
      pay(o, Math.min(t + between(20, 55) * MIN, closedAt - 5 * MIN));
    }

    // One refund in the history, to show how refunds look in reports.
    if (d === 6) {
      const o = orders.filter((x) => x.business_date === klDay(dayStart) && x.status === 'paid').at(-1)!;
      o.status = 'refunded';
      o.refunded_at = iso(new Date(o.paid_at).getTime() + 10 * MIN);
      o.refund_reason = 'Wrong order keyed in';
      o.refunded_by = 'owner@demo.pos';
      for (const p of payments.filter((p) => p.order_id === o.id)) {
        payments.push({
          ...p, id: ++payId, amount: -p.amount, received: -p.amount, change_given: 0, status: 'refunded',
          rounding: -p.rounding, created_at: o.refunded_at,
        });
      }
      addLog(new Date(o.refunded_at).getTime(), {
        order_id: o.id, table_number: o.table_number, action: 'refund', reason: 'Wrong order keyed in',
        actor_email: 'owner@demo.pos', actor_name: 'Demo Owner', details: { amount: o.total, receipt_no: o.receipt_no },
      });
    }

    // Expenses for the day.
    const date = klDay(dayStart);
    expenses.push({
      id: expenses.length + 1, kind: 'purchase', business_date: date, amount: r2(between(80, 220)),
      payment_method: 'cash', description: 'Vegetables & meat', supplier: pick(['Pasar Borong Selayang', 'Ah Seng Trading', 'Kedai Runcit Lim']),
      receipt_url: null, staff_name: null, hours: null, normal_wage: null, ot_amount: null, other_amount: null,
      note: null, created_by: 'owner@demo.pos', created_at: iso(dayStart + 9 * HOUR), paid_from_drawer: false, shift_id: null,
    });
    let payOut = 0;
    if (rand() < 0.35) {
      payOut = r2(between(15, 40));
      expenses.push({
        id: expenses.length + 1, kind: 'meal', business_date: date, amount: payOut, payment_method: 'cash',
        description: 'Staff lunch', supplier: null, receipt_url: null, staff_name: null, hours: null, normal_wage: null,
        ot_amount: null, other_amount: null, note: null, created_by: 'amy@demo.pos', created_at: iso(dayStart + 12 * HOUR),
        paid_from_drawer: true, shift_id: shiftId,
      });
    }
    if (dow === 6) {
      for (const s of STAFF.slice(0, 2)) {
        const hours = 48;
        expenses.push({
          id: expenses.length + 1, kind: 'wages', business_date: date, amount: hours * 9, payment_method: 'bank_transfer',
          description: 'Weekly wages', supplier: null, receipt_url: null, staff_name: s.name, hours, normal_wage: hours * 9,
          ot_amount: 0, other_amount: 0, note: null, created_by: 'owner@demo.pos', created_at: iso(dayStart + 15 * HOUR),
          paid_from_drawer: false, shift_id: null,
        });
      }
    }
    // Rent once, early in the history (paid on the 1st in a real shop).
    if (d === HISTORY_DAYS - 3) {
      expenses.push({
        id: expenses.length + 1, kind: 'rent', business_date: date, amount: 3500, payment_method: 'bank_transfer',
        description: 'Shop rent', supplier: 'Landlord', receipt_url: null, staff_name: null, hours: null, normal_wage: null,
        ot_amount: null, other_amount: null, note: null, created_by: 'owner@demo.pos', created_at: iso(dayStart + 10 * HOUR),
        paid_from_drawer: false, shift_id: null,
      });
    }

    // Close the day's shift with the real cash numbers.
    const cashIn = payments
      .filter((p) => p.method === 'cash' && p.created_at >= iso(openedAt) && p.created_at < iso(closedAt))
      .reduce((s, p) => s + p.amount, 0);
    const cashSales = r2(
      payments.filter((p) => p.method === 'cash' && p.amount > 0 && p.created_at >= iso(openedAt) && p.created_at < iso(closedAt)).reduce((s, p) => s + p.amount, 0)
    );
    const cashRefunds = r2(cashSales - cashIn);
    const expected = r2(200 + cashSales - cashRefunds - payOut);
    const variance = pick([0, 0, 0, -0.5, 1]);
    shifts.push({
      id: shiftId, business_date: date, opened_at: iso(openedAt), opened_by: 'Amy', opening_float: 200,
      closed_at: iso(closedAt), closed_by: 'Amy', closing_count: r2(expected + variance), expected_close: expected,
      variance, notes: null, cash_sales: cashSales, cash_refunds: cashRefunds, pay_outs: payOut,
    });
    addLog(openedAt, { action: 'shift_open', reason: 'Shift opened with RM 200.00 float', actor_email: 'amy@demo.pos', actor_name: 'Amy', details: { shift_id: shiftId } });
    addLog(closedAt, {
      action: 'shift_close', reason: `Shift closed. Counted RM ${r2(expected + variance).toFixed(2)}, expected RM ${expected.toFixed(2)}`,
      actor_email: 'amy@demo.pos', actor_name: 'Amy', details: { shift_id: shiftId, variance },
    });
  }

  addLog(todayStart - 3 * DAY + 9 * HOUR, {
    action: 'menu_change', reason: 'Har Gow price RM 8.50 → RM 8.80', actor_email: 'owner@demo.pos', actor_name: 'Demo Owner',
    details: { item_id: byName('Har Gow').id, item_name: 'Har Gow', change: 'edited', changes: { price: { from: 8.5, to: 8.8 } } },
  });

  // ── Today ───────────────────────────────────────────────────────────────
  const openedAt = Math.min(todayStart + 7.5 * HOUR, nowMs - 3 * HOUR);
  const todayShiftId = shifts.length + 1;
  shifts.push({
    id: todayShiftId, business_date: klDay(nowMs), opened_at: iso(openedAt), opened_by: 'Amy', opening_float: 200,
    closed_at: null, closed_by: null, closing_count: null, expected_close: null, variance: null, notes: null,
  });
  addLog(openedAt, { action: 'shift_open', reason: 'Shift opened with RM 200.00 float', actor_email: 'amy@demo.pos', actor_name: 'Amy', details: { shift_id: todayShiftId } });

  // A few bills already paid today.
  const paidWindowEnd = nowMs - 35 * MIN;
  const nToday = Math.max(4, Math.min(20, Math.round(((paidWindowEnd - openedAt) / HOUR) * 2.5)));
  for (let i = 0; i < nToday; i++) {
    const t = openedAt + 20 * MIN + (i * (paidWindowEnd - openedAt - 60 * MIN)) / nToday;
    if (t >= paidWindowEnd) break;
    const type = i % 3 === 2 ? 'takeaway' : 'dine_in';
    const o = newOrder(t, type, type === 'dine_in' ? 2 + ((i * 5) % 13) : null, pick(STAFF.slice(0, 2)));
    const lines = fillOrder(o, t, 'served');
    totals(o, lines);
    orders.push(o);
    pay(o, Math.min(t + 30 * MIN, paidWindowEnd));
  }

  // Tables eating right now.
  function openOrder(minsAgo: number, type: 'dine_in' | 'takeaway', table: number | null, spec: [string, number, string, string?][], extra: Row = {}) {
    const t = nowMs - minsAgo * MIN;
    const o = { ...newOrder(t, type, table, STAFF[0]), ...extra };
    const lines = spec.map(([name, qty, status, opt]) => {
      const m = byName(name);
      const l = makeLine(m, qty, o.id, t, type === 'takeaway', status);
      l.options = opt ?? null;
      l.price_at_time = opt === 'Cold' && m.price_cold != null ? m.price_cold : m.portion_sizes?.[0]?.price ?? m.price;
      if (m.portion_sizes?.length) l.options = m.portion_sizes[0].label;
      return l;
    });
    items.push(...lines);
    totals(o, lines);
    orders.push(o);
  }
  openOrder(26, 'dine_in', 3, [
    ['Har Gow', 2, 'served'],
    ['Siu Mai', 1, 'served'],
    ['Char Kway Teow', 1, 'cooking', 'Kway teow, Less oil'],
    ['Kopi', 2, 'served', 'Cold'],
  ]);
  openOrder(9, 'dine_in', 8, [
    ['Yang Chow Fried Rice', 1, 'pending'],
    ['Lotus Leaf Rice', 1, 'cooking'],
    ['Char Siu', 1, 'pending'],
    ['Teh', 2, 'pending'],
  ]);
  openOrder(4, 'takeaway', null, [
    ['Char Siu Bao', 3, 'pending'],
    ['Custard Bun', 2, 'pending'],
    ['Soy Milk', 1, 'pending', 'Cold'],
  ], { customer_name: 'Mr Lim', customer_phone: '012-345 6789' });

  // ── Restock ─────────────────────────────────────────────────────────────
  const restockItems: Row[] = RESTOCK_ITEMS.map(([en, zh, unit, menuName], i) => ({
    id: i + 1, name_en: en, name_zh: zh, unit, menu_item_id: menuName ? byName(menuName).id : null,
    position: (i + 1) * 10, archived_at: null, archived_by: null, created_at: iso(todayStart - 30 * DAY),
  }));
  const restockRequests: Row[] = [
    {
      id: 1, restock_no: 1, menu_item_id: byName('Siu Mai').id, restock_item_id: 2, item_name_snapshot: 'Siu Mai',
      item_name_zh_snapshot: '燒賣', unit_snapshot: 'baskets', qty_wanted: 3, note: null,
      requested_at: iso(openedAt + 40 * MIN), requested_by: 'Amy', fulfilled_at: iso(openedAt + 70 * MIN), fulfilled_by: 'Ben',
    },
    {
      id: 2, restock_no: 2, menu_item_id: byName('Har Gow').id, restock_item_id: 1, item_name_snapshot: 'Har Gow',
      item_name_zh_snapshot: '蝦餃', unit_snapshot: 'baskets', qty_wanted: 2, note: 'Running low for lunch',
      requested_at: iso(nowMs - 12 * MIN), requested_by: 'Amy', fulfilled_at: null, fulfilled_by: null,
    },
  ];

  // Expense for today.
  expenses.push({
    id: expenses.length + 1, kind: 'purchase', business_date: klDay(nowMs), amount: 126.4, payment_method: 'cash',
    description: 'Vegetables & meat', supplier: 'Pasar Borong Selayang', receipt_url: null, staff_name: null, hours: null,
    normal_wage: null, ot_amount: null, other_amount: null, note: null, created_by: 'owner@demo.pos',
    created_at: iso(openedAt + 30 * MIN), paid_from_drawer: false, shift_id: null,
  });

  logs.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  logs.forEach((l, i) => (l.id = i + 1));

  return {
    tables: {
      shop_settings: [settings],
      category_station_routing: CATEGORIES.map((c) => ({ ...c })),
      menu_items: menu,
      orders,
      order_items: items,
      payments,
      print_jobs: [],
      order_logs: logs,
      shift_opens: shifts,
      expenses,
      restock_items: restockItems,
      restock_requests: restockRequests,
    },
    receiptNo,
  };
}
