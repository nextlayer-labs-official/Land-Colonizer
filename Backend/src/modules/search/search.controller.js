const prisma = require('../../lib/prisma');
const { KINDS } = require('../charges/charges.controller');

// Ctrl+K search over every field of sales and purchases (and their instalments, payment logs,
// part payments, remarks, bookings, customer, broker and unit). Each result says where it matched.

const LIMIT = 20; // rows sent per module; the total count of matches is sent separately
const INST_N = 24;

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const cap = (s) => String(s || '').charAt(0) + String(s || '').slice(1).toLowerCase();
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

// Instalment schedule (same columns for sales and purchases)
const INST_TEXT = {
  sl_no: 'Instalment SL No', installment_details: 'Instalment Schedule Details',
  ...Object.fromEntries(range(INST_N, i => [`inst_${i}_payment_details`, `${ordinal(i)} Instalment Payment Details`])),
};
const INST_NUM = Object.fromEntries(range(INST_N, i => [`inst_${i}_amount`, `${ordinal(i)} Instalment Amount`]));

const partRel   = (path) => ({ path, many: true, text: { details: 'details', payment_mode: 'mode' }, num: { amount: 'amount' }, extra: ['installment_no'],
  label: (r) => `${ordinal(r.installment_no)} Instalment part payment` });
const modesRel  = (path) => ({ path, many: true, text: { comment: 'comment' }, extra: ['installment_no', 'mode'],
  label: (r) => `${ordinal(r.installment_no)} Instalment ${cap(r.mode)} remark` });
const chargeRel = (kind) => ({ path: ['charges'], many: true, text: { details: 'details', payment_mode: 'mode' }, num: { amount: 'amount' }, extra: ['field'],
  label: (r) => `${KINDS[kind].fields[r.field]?.label || r.field} payment log` });

const SPECS = {
  purchase: {
    text: {
      purchase_code: 'Purchase Code', sl_no: 'SL No', plot_no: 'Plot No', location: 'Location',
      seller_details: 'Seller Details',
      purchase_broker_name: 'Purchase Broker Name', purchase_broker_details: 'Purchase Broker Details',
      sell_broker_name: 'Sell Broker Name', sell_broker_details: 'Sell Broker Details',
      purchased_area_details: 'Area Unit', rate_details: 'Rate Details', total_amount_details: 'Total Amount Details',
      advance_payment_details: 'Advance Payment Details', instalment_details: 'Instalment Details',
      registration_details: 'Registration Details',
      brokerage_details: 'Brokerage Details', extra_expenses_details: 'Extra Expenses Details',
      registration_charges_details: 'Reg. Charges Details', extra_income_details: 'Extra Income Details',
      other_details: 'Other Details', comments: 'Comments', created_by_name: 'Created By',
    },
    num: {
      purchased_area: 'Purchased Area', purchase_price: 'Purchase Price', global_rate: 'Global Rate', rate: 'Rate',
      advance_paid: 'Advance Paid', brokerage: 'Brokerage', extra_expenses: 'Extra Expenses',
      registration_charges: 'Reg. Charges', extra_income: 'Extra Income',
    },
    rels: [
      { path: ['purchaseInstallment'], text: INST_TEXT, num: INST_NUM },
      chargeRel('purchase'),
      partRel(['instalmentPartials']),
      modesRel(['instalmentModes']),
    ],
    // already visible on the result row, so no "matched in" note is needed
    shown: (p, has) => [p.purchase_code, p.location, p.plot_no, p.sl_no, String(p.seller_details || '').split('\n')[0]].some(has),
  },
  sale: {
    text: {
      sale_code: 'Sale Code', sl_no: 'SL No', details: 'Details',
      broker_name: 'Broker Name', broker_details: 'Broker Details',
      front_area_details: 'Front Area Details', back_area_details: 'Back Area Details', total_area_details: 'Total Area Details',
      booking_details: 'Booking Details', advance_payment_details: 'Advance Payment Details', balance_amount_details: 'Balance Details',
      registration_details: 'Registration Details', intkaal_details: 'Intkaal Details', intkaal_number: 'Intkaal Number',
      water_connection_details: 'Water Connection Details', electricity_meter_details: 'Electricity Meter Details',
      payment_due_details: 'Payment Due Details', discount_details: 'Discount Details', brokerage_details: 'Brokerage Details',
      incentive_details: 'Incentive Details', extra_income_details: 'Extra Income Details',
      vasika: 'Vasika', possession_detail: 'Possession Details', other_details: 'Other Details',
      created_by_name: 'Created By', sold_by_name: 'Sold By',
    },
    num: {
      front_area: 'Front Area', back_area: 'Back Area', total_area: 'Total Area', registration_area: 'Registration Area',
      plot_rate: 'Plot Rate', selling_rate: 'Selling Rate', total_value: 'Total Value', actual_price: 'Actual Price',
      booking_amount: 'Booking Amount', advance_payment: 'Advance Payment', balance_amount: 'Balance Amount',
      registration_charges: 'Registration Received', registration_paid: 'Registration Paid',
      intkaal_charges: 'Intkaal Received', intkaal_paid: 'Intkaal Paid',
      water_connection_charges: 'Water Connection Received', water_connection_paid: 'Water Connection Paid',
      electricity_meter_charges: 'Electricity Meter Received', electricity_meter_paid: 'Electricity Meter Paid',
      discount: 'Discount', brokerage: 'Brokerage', incentive: 'Incentive', extra_income: 'Extra Income', net_amount: 'Net Amount',
    },
    rels: [
      { path: ['customer'], text: { name: 'Customer Name', phone: 'Customer Phone', customer_code: 'Customer Code', email: 'Customer Email',
        address: 'Customer Address', pan: 'Customer PAN', aadhaar: 'Customer Aadhaar', other: 'Customer Other Details' } },
      { path: ['broker'], text: { name: 'Broker', phone: 'Broker Phone', broker_code: 'Broker Code', email: 'Broker Email', details: 'Broker Details' } },
      { path: ['inventory'], text: { inventory_code: 'Unit Code', plot_no: 'Plot No', sl_no: 'Unit SL No', location: 'Unit Location',
        facing: 'Facing', front_area_details: 'Unit Front Area Details', back_area_details: 'Unit Back Area Details', area_unit: 'Area Unit' },
        extra: ['type'] },
      { path: ['inventory', 'project'], text: { name: 'Project', location: 'Project Location' } },
      { path: ['installment'], text: INST_TEXT, num: INST_NUM },
      chargeRel('sale'),
      partRel(['installmentPartials']),
      modesRel(['instalmentModes']),
      { path: ['bookings'], many: true, text: { notes: 'notes' }, num: { booking_amount: 'amount', refund_amount: 'refund', income_amount: 'income' },
        label: (r, f) => (f === 'notes' ? 'Booking notes' : { booking_amount: 'Booking Amount', refund_amount: 'Booking Refund', income_amount: 'Booking Income' }[f]) },
    ],
    shown: (s, has) => [s.sale_code, s.customer?.name, s.customer?.phone, s.inventory?.inventory_code, s.inventory?.plot_no, s.inventory?.project?.name].some(has),
  },
};

// "28,50,000" / "2850000" / "1200.5" → number; anything else → null
function asNumber(q) {
  const s = q.replace(/[,₹\s]/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

// MySQL LIKE treats \ % _ as special; escape them so "S\O", "789432\Sbi" or "50%" match literally
const likeSafe = (q) => q.replace(/[\\%_]/g, '\\$&');

function conditions(text, num, q, n) {
  const has = { contains: likeSafe(q) };
  const OR = Object.keys(text || {}).map(f => ({ [f]: has }));
  if (n != null) Object.keys(num || {}).forEach(f => OR.push({ [f]: n }));
  return OR;
}

function buildWhere(spec, q) {
  const n = asNumber(q);
  const OR = conditions(spec.text, spec.num, q, n);
  for (const rel of spec.rels) {
    const inner = conditions(rel.text, rel.num, q, n);
    if (!inner.length) continue;
    let cond = { OR: inner };
    // wrap from the innermost step outwards: inventory → project becomes { inventory: { is: { project: { is: … } } } }
    for (let i = rel.path.length - 1; i >= 0; i--) {
      const last = i === rel.path.length - 1;
      cond = { [rel.path[i]]: last && rel.many ? { some: cond } : { is: cond } };
    }
    OR.push(cond);
  }
  return { OR };
}

// Select every searched column (plus whatever the result row shows)
function buildSelect(spec, base) {
  const select = { ...base };
  for (const f of [...Object.keys(spec.text), ...Object.keys(spec.num)]) select[f] = true;
  for (const rel of spec.rels) {
    let node = select;
    rel.path.forEach((step, i) => {
      if (node[step] === true || !node[step]) node[step] = { select: {} };
      if (i < rel.path.length - 1) node = node[step].select;
      else for (const f of [...Object.keys(rel.text || {}), ...Object.keys(rel.num || {}), ...(rel.extra || [])]) node[step].select[f] = true;
    });
  }
  return select;
}

// The line around the match, so the user sees why a record came up
function snippet(text, q) {
  const s = String(text);
  const i = s.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return null;
  const start = s.lastIndexOf('\n', i) + 1;
  let end = s.indexOf('\n', i); if (end < 0) end = s.length;
  let a = start, b = end;
  if (b - a > 90) { a = Math.max(start, i - 35); b = Math.min(end, i + q.length + 45); }
  return `${a > start ? '…' : ''}${s.slice(a, b).trim()}${b < end ? '…' : ''}`;
}
const sameNum = (v, n) => n != null && v != null && Number(v) === n;
const fmtNum = (n) => Number(n).toLocaleString('en-IN');

function firstHit(row, text, num, q, n, labelOf) {
  for (const [f, label] of Object.entries(text || {})) {
    const s = row[f] && snippet(row[f], q);
    if (s) return { label: labelOf(f, label), text: s };
  }
  for (const [f, label] of Object.entries(num || {})) if (sameNum(row[f], n)) return { label: labelOf(f, label), text: fmtNum(n) };
  return null;
}

// Where the search matched; null when it is already visible on the result row
function findMatch(spec, rec, q) {
  const ql = q.toLowerCase();
  if (spec.shown(rec, v => v != null && String(v).toLowerCase().includes(ql))) return null;
  const n = asNumber(q);
  const hit = firstHit(rec, spec.text, spec.num, q, n, (f, l) => l);
  if (hit) return hit;
  for (const rel of spec.rels) {
    const node = rel.path.reduce((o, k) => o?.[k], rec);
    for (const row of [].concat(node || [])) {
      const h = firstHit(row, rel.text, rel.num, q, n, (f, l) => (rel.label ? rel.label(row, f) : l));
      if (h) return h;
    }
  }
  return null;
}

async function globalSearch(req, res) {
  const q = String(req.query.q || '').trim();
  const can = (code) => req.user.is_system || req.user.permissions?.includes(code);
  const canSales = can('SALE_VIEW'), canPurchases = can('PURCHASE_VIEW');
  if (q.length < 2) {
    return res.json({ sales: canSales ? [] : null, purchases: canPurchases ? [] : null, sales_total: 0, purchases_total: 0 });
  }

  const saleWhere = buildWhere(SPECS.sale, q);
  const purchaseWhere = buildWhere(SPECS.purchase, q);
  const order = [{ archived: 'asc' }, { created_at: 'desc' }];

  const [sales, salesTotal, purchases, purchasesTotal] = await Promise.all([
    canSales ? prisma.sale.findMany({
      where: saleWhere, orderBy: order, take: LIMIT,
      select: buildSelect(SPECS.sale, { id: true, type: true, archived: true, sale_date: true }),
    }) : null,
    canSales ? prisma.sale.count({ where: saleWhere }) : 0,
    canPurchases ? prisma.purchase.findMany({
      where: purchaseWhere, orderBy: order, take: LIMIT,
      select: buildSelect(SPECS.purchase, { id: true, type: true, archived: true }),
    }) : null,
    canPurchases ? prisma.purchase.count({ where: purchaseWhere }) : 0,
  ]);

  res.json({
    // null = the user can't view that module, so the box doesn't show a pill for it
    sales: sales && sales.map(s => ({
      id: s.id, sale_code: s.sale_code, sl_no: s.sl_no, archived: s.archived, sale_date: s.sale_date, actual_price: s.actual_price,
      type: s.type || s.inventory?.type || null,
      customer: s.customer && { name: s.customer.name, phone: s.customer.phone },
      inventory: s.inventory && { inventory_code: s.inventory.inventory_code, plot_no: s.inventory.plot_no, project: s.inventory.project && { name: s.inventory.project.name } },
      match: findMatch(SPECS.sale, s, q),
    })),
    purchases: purchases && purchases.map(p => ({
      id: p.id, purchase_code: p.purchase_code, sl_no: p.sl_no, plot_no: p.plot_no, location: p.location,
      type: p.type, archived: p.archived, seller_details: p.seller_details,
      purchased_area: p.purchased_area, purchased_area_details: p.purchased_area_details,
      match: findMatch(SPECS.purchase, p, q),
    })),
    sales_total: salesTotal,
    purchases_total: purchasesTotal,
  });
}

module.exports = { globalSearch };
