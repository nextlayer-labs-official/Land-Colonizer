const prisma = require('../../lib/prisma');
const { auditLog } = require('../../lib/audit');

// Additional costs recorded as dated payment lines, for sales and purchases.
// Each owner column below is kept equal to the sum of its lines, so every report,
// dashboard and export that reads the column keeps working unchanged.
const KINDS = {
  sale: {
    owner: 'sale', lines: 'saleCharge', fk: 'sale_id', code: 'sale_code', name: 'Sale',
    dateOf: (o) => o.sale_date || o.created_at,
    fields: {
      registration_charges:      { label: 'Registration · Received',      details: 'registration_details' },
      registration_paid:         { label: 'Registration · Paid' },
      intkaal_charges:           { label: 'Intkaal · Received',           details: 'intkaal_details' },
      intkaal_paid:              { label: 'Intkaal · Paid' },
      water_connection_charges:  { label: 'Water Connection · Received',  details: 'water_connection_details' },
      water_connection_paid:     { label: 'Water Connection · Paid' },
      electricity_meter_charges: { label: 'Electricity Meter · Received', details: 'electricity_meter_details' },
      electricity_meter_paid:    { label: 'Electricity Meter · Paid' },
      discount:                  { label: 'Discount',     details: 'discount_details' },
      brokerage:                 { label: 'Brokerage',    details: 'brokerage_details' },
      incentive:                 { label: 'Incentive',    details: 'incentive_details' },
      extra_income:              { label: 'Extra Income', details: 'extra_income_details' },
    },
    // net_amount is stored on the sale and includes the additional costs
    extra: (o, cols) => ({ net_amount: require('../sales/sales.controller').computeFields({ ...o, ...cols }).net_amount }),
  },
  purchase: {
    owner: 'purchase', lines: 'purchaseCharge', fk: 'purchase_id', code: 'purchase_code', name: 'Purchase',
    dateOf: (o) => o.created_at,
    fields: {
      brokerage:            { label: 'Brokerage',            details: 'brokerage_details' },
      extra_expenses:       { label: 'Extra Expenses',       details: 'extra_expenses_details' },
      registration_charges: { label: 'Registration Charges', details: 'registration_charges_details' },
      extra_income:         { label: 'Extra Income',         details: 'extra_income_details' },
    },
    extra: () => ({}), // total_cost is worked out whenever a purchase is read
  },
};

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const round2 = (n) => parseFloat(Number(n).toFixed(2));

function parseLine(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.amount !== undefined) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be more than 0' };
    out.amount = round2(amount);
  }
  if (!partial || body.date !== undefined) {
    const d = body.date ? new Date(body.date) : null;
    if (!d || isNaN(d)) return { error: 'Date is required' };
    out.date = d;
  }
  if (!partial || body.payment_mode !== undefined) out.payment_mode = body.payment_mode ? String(body.payment_mode).trim() : null;
  if (!partial || body.details !== undefined)      out.details      = body.details ? String(body.details).trim() : null;
  return { data: out };
}

function makeCharges(kind) {
  const K = KINDS[kind];
  const FIELDS = K.fields;
  const KEYS = Object.keys(FIELDS);
  const owner = () => prisma[K.owner];
  const lines = () => prisma[K.lines];

  // { field: total } for every field that has at least one line
  async function chargeTotals(id) {
    const groups = await lines().groupBy({ by: ['field'], where: { [K.fk]: id }, _sum: { amount: true } });
    const out = {};
    for (const g of groups) if (FIELDS[g.field]) out[g.field] = round2(g._sum.amount || 0);
    return out;
  }

  // Write the line totals back to the owner's columns
  async function sync(id) {
    const totals = await chargeTotals(id);
    const o = await owner().findUnique({ where: { id } });
    const data = {};
    for (const f of KEYS) data[f] = totals[f] != null ? totals[f] : (o[f] == null ? null : Number(o[f]));
    return owner().update({ where: { id }, data: { ...data, ...K.extra(o, data) } });
  }

  // Amounts entered before the payment log existed become one "Opening amount" line, once.
  async function seedOpening(o) {
    const have = new Set((await lines().findMany({ where: { [K.fk]: o.id }, select: { field: true }, distinct: ['field'] })).map(r => r.field));
    const rows = [];
    for (const f of KEYS) {
      const amt = o[f] == null ? 0 : Number(o[f]);
      if (!amt || have.has(f)) continue;
      const note = FIELDS[f].details ? o[FIELDS[f].details] : null;
      rows.push({
        [K.fk]: o.id, field: f, amount: round2(amt), date: K.dateOf(o),
        details: `Opening amount (entered before payment log)${note ? ` — ${note}` : ''}`,
        created_by_name: 'System',
      });
    }
    if (rows.length) await lines().createMany({ data: rows });
  }

  async function view(id, o) {
    const rows = await lines().findMany({ where: { [K.fk]: id }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
    const entries = {}, totals = {};
    for (const f of KEYS) { entries[f] = []; totals[f] = 0; }
    for (const r of rows) {
      if (!FIELDS[r.field]) continue;
      entries[r.field].push({ id: r.id, amount: Number(r.amount), date: r.date, payment_mode: r.payment_mode, details: r.details, created_by_name: r.created_by_name });
      totals[r.field] = round2(totals[r.field] + Number(r.amount));
    }
    const cur = o || await owner().findUnique({ where: { id } });
    const cols = {};
    for (const f of KEYS) cols[f] = cur?.[f] ?? null;
    if (kind === 'sale') cols.net_amount = cur?.net_amount ?? null;
    return { entries, totals, [kind]: cols };
  }

  const idOf = (req) => Number(req.params[K.fk]);
  const audit = (req, id, o, changes) => auditLog({ req, action: 'UPDATE', entity: kind, entityId: id, entityCode: o?.[K.code], changes });

  async function getCharges(req, res) {
    const id = idOf(req);
    const o = await owner().findUnique({ where: { id } });
    if (!o) return res.status(404).json({ message: `${K.name} not found` });
    await seedOpening(o);
    res.json(await view(id, o));
  }

  async function addCharge(req, res) {
    const id = idOf(req);
    const field = req.body?.field;
    if (!FIELDS[field]) return res.status(400).json({ message: 'Unknown charge field' });
    const { data, error } = parseLine(req.body || {});
    if (error) return res.status(400).json({ message: error });
    const o = await owner().findUnique({ where: { id } });
    if (!o) return res.status(404).json({ message: `${K.name} not found` });
    await seedOpening(o); // keep an older typed amount before adding to it

    await lines().create({ data: { [K.fk]: id, field, ...data, created_by_name: req.user?.name || null } });
    const updated = await sync(id);
    audit(req, id, o, { [`${FIELDS[field].label} (added ${inr(data.amount)}${data.details ? ` — ${data.details}` : ''})`]: [Number(o[field] || 0), Number(updated[field] || 0)] });
    res.status(201).json(await view(id, updated));
  }

  async function updateCharge(req, res) {
    const id = idOf(req);
    const lineId = Number(req.params.charge_id);
    const line = await lines().findFirst({ where: { id: lineId, [K.fk]: id } });
    if (!line) return res.status(404).json({ message: 'Entry not found' });
    const { data, error } = parseLine(req.body || {}, { partial: true });
    if (error) return res.status(400).json({ message: error });

    const o = await owner().findUnique({ where: { id } });
    await lines().update({ where: { id: lineId }, data });
    const updated = await sync(id);
    const L = FIELDS[line.field].label;
    const changes = {};
    if (data.amount !== undefined && data.amount !== Number(line.amount)) changes[`${L} entry amount`] = [Number(line.amount), data.amount];
    if (data.date && +data.date !== +line.date) changes[`${L} entry date`] = [line.date, data.date];
    if (data.details !== undefined && (data.details || null) !== (line.details || null)) changes[`${L} entry details`] = [line.details, data.details];
    if (data.payment_mode !== undefined && (data.payment_mode || null) !== (line.payment_mode || null)) changes[`${L} entry mode`] = [line.payment_mode, data.payment_mode];
    if (Object.keys(changes).length) {
      changes[L] = [Number(o[line.field] || 0), Number(updated[line.field] || 0)];
      audit(req, id, o, changes);
    }
    res.json(await view(id, updated));
  }

  async function deleteCharge(req, res) {
    const id = idOf(req);
    const lineId = Number(req.params.charge_id);
    const line = await lines().findFirst({ where: { id: lineId, [K.fk]: id } });
    if (!line) return res.status(404).json({ message: 'Entry not found' });
    const o = await owner().findUnique({ where: { id } });
    await lines().delete({ where: { id: lineId } });
    // the field goes back to empty when its last line is removed
    if (!(await lines().count({ where: { [K.fk]: id, field: line.field } }))) await owner().update({ where: { id }, data: { [line.field]: null } });
    const updated = await sync(id);
    audit(req, id, o, { [`${FIELDS[line.field].label} (removed ${inr(line.amount)} of ${new Date(line.date).toLocaleDateString('en-IN')})`]: [Number(o[line.field] || 0), Number(updated[line.field] || 0)] });
    res.json(await view(id, updated));
  }

  return { FIELDS, chargeTotals, getCharges, addCharge, updateCharge, deleteCharge };
}

// Router for /<owner>/:id/charges (mounted with the owner's id param)
function chargesRouter(kind, viewPerm, editPerm) {
  const { Router } = require('express');
  const authorize = require('../../middleware/authorize');
  const c = makeCharges(kind);
  const r = Router({ mergeParams: true });
  r.get('/',              authorize(viewPerm), c.getCharges);
  r.post('/',             authorize(editPerm), c.addCharge);
  r.patch('/:charge_id',  authorize(editPerm), c.updateCharge);
  r.delete('/:charge_id', authorize(editPerm), c.deleteCharge);
  return r;
}

module.exports = { makeCharges, chargesRouter, KINDS };
