const prisma = require('../../lib/prisma');
const { auditLog } = require('../../lib/audit');

// Bank / Cash / Adjustment split of each instalment, for sales and purchases.
// Every instalment has three rows; only ticked rows count towards the totals.
const MODES = ['BANK', 'CASH', 'ADJUSTMENT'];

const blank = () => Object.fromEntries(MODES.map(m => [m, { checked: false, amount: 0, comment: '' }]));

async function load(field, id) {
  const rows = await prisma.instalmentMode.findMany({ where: { [field]: id } });
  const byN = {};
  const totals = { BANK: 0, CASH: 0, ADJUSTMENT: 0 };
  for (const r of rows) {
    if (!MODES.includes(r.mode)) continue;
    byN[r.installment_no] ||= blank();
    byN[r.installment_no][r.mode] = { checked: r.checked, amount: Number(r.amount), comment: r.comment || '' };
    if (r.checked) totals[r.mode] += Number(r.amount);
  }
  for (const m of MODES) totals[m] = parseFloat(totals[m].toFixed(2));
  return { byN, totals };
}

// kind: 'sale' | 'purchase'; the router passes :sale_id or :purchase_id
function makeModes(kind) {
  const field = `${kind}_id`;

  async function getModes(req, res) {
    res.json(await load(field, Number(req.params[field])));
  }

  async function saveModes(req, res) {
    const id = Number(req.params[field]);
    const n  = Number(req.params.n);
    if (!Number.isInteger(n) || n < 1 || n > 24) return res.status(400).json({ message: 'Instalment number must be 1 to 24' });

    const data = {};
    for (const m of MODES) {
      const v = req.body?.[m] || {};
      const amount = v.amount === '' || v.amount == null ? 0 : Number(v.amount);
      if (!Number.isFinite(amount) || amount < 0) return res.status(400).json({ message: `${m[0] + m.slice(1).toLowerCase()} amount must be a positive number` });
      data[m] = { checked: !!v.checked, amount: parseFloat(amount.toFixed(2)), comment: v.comment ? String(v.comment).trim() : null };
    }

    const owner = kind === 'sale'
      ? await prisma.sale.findUnique({ where: { id }, select: { id: true, sale_code: true } })
      : await prisma.purchase.findUnique({ where: { id }, select: { id: true, purchase_code: true } });
    if (!owner) return res.status(404).json({ message: `${kind === 'sale' ? 'Sale' : 'Purchase'} not found` });

    const before = (await load(field, id)).byN[n] || blank();
    const describe = (v) => MODES.map(m => `${m[0] + m.slice(1).toLowerCase()}: ${v[m].checked ? `₹${Number(v[m].amount).toLocaleString('en-IN')}` : 'off'}`).join(', ');

    await prisma.$transaction(MODES.map(m => prisma.instalmentMode.upsert({
      where:  { [`${field}_installment_no_mode`]: { [field]: id, installment_no: n, mode: m } },
      update: data[m],
      create: { [field]: id, installment_no: n, mode: m, ...data[m] },
    })));

    const was = describe(before), now = describe(data);
    if (was !== now) {
      auditLog({ req, action: 'UPDATE', entity: kind, entityId: id, entityCode: owner.sale_code || owner.purchase_code,
        changes: { [`Instalment ${n} Bank/Cash/Adjustment`]: [was, now] } });
    }
    res.json(await load(field, id));
  }

  return { getModes, saveModes };
}

module.exports = { makeModes, MODES };
