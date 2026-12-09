const prisma = require('../../lib/prisma');
const { auditLog } = require('../../lib/audit');
const { splitTotals } = require('../../lib/paymentSplit');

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

  // byN = Bank / Cash / Adjustment rows per instalment (instalments marked paid, and amounts entered
  // in the old "Received through" box). totals = everything received: advance + booking + part
  // payments + those rows (NLL-106).
  async function getModes(req, res) {
    const id = Number(req.params[field]);
    const { byN } = await load(field, id);
    const all = await splitTotals(kind, id);
    if (!all) return res.status(404).json({ message: `${kind === 'sale' ? 'Sale' : 'Purchase'} not found` });
    res.json({
      byN,
      totals: { BANK: all.totals.bank, CASH: all.totals.cash, ADJUSTMENT: all.totals.adjustment },
      parts: all.parts, received: all.received, classified: all.classified, unclassified: all.unclassified,
    });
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
    return getModes(req, res);
  }

  return { getModes, saveModes };
}

const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// NLL-106: an instalment ticked "Paid" in the schedule's Edit mode (no part payments) records its
// Bank / Cash / Adjustment split here. body.paid_splits = { n: { bank, cash, adjustment } }.
// Returns { error } or { ops } (Prisma writes to run after the instalment is saved).
async function paidSplitOps(kind, id, prev, next, body) {
  const field = `${kind}_id`;
  const splits = body?.paid_splits && typeof body.paid_splits === 'object' ? body.paid_splits : {};
  const partialModel = kind === 'sale' ? prisma.installmentPartial : prisma.purchaseInstallmentPartial;
  const [partRows, modeRows] = await Promise.all([
    partialModel.findMany({ where: { [field]: id }, select: { installment_no: true } }),
    prisma.instalmentMode.findMany({ where: { [field]: id } }),
  ]);
  const hasParts = new Set(partRows.map(r => r.installment_no));
  const savedSum = (n) => modeRows.filter(r => r.installment_no === n && r.checked).reduce((s, r) => s + Number(r.amount), 0);
  const ops = [];

  for (let n = 1; n <= 24; n++) {
    if (hasParts.has(n)) continue; // paid through part payments: each part payment carries its own split
    const amt = Number(next[`inst_${n}_amount`] || 0);
    const nowPaid = !!next[`inst_${n}_paid`], wasPaid = !!prev?.[`inst_${n}_paid`];
    const s = splits[n] || splits[String(n)];

    if (nowPaid) {
      if (s) {
        const vals = {};
        for (const m of MODES) {
          const v = s[m.toLowerCase()] === '' || s[m.toLowerCase()] == null ? 0 : Number(s[m.toLowerCase()]);
          if (!Number.isFinite(v) || v < 0) return { error: `${ordinal(n)} instalment: amounts must be 0 or more` };
          vals[m] = parseFloat(v.toFixed(2));
        }
        const sum = parseFloat((vals.BANK + vals.CASH + vals.ADJUSTMENT).toFixed(2));
        if (sum === 0) return { error: `Tick Bank, Cash or Adjustment for the ${ordinal(n)} instalment` };
        if (Math.abs(sum - amt) > 0.01) return { error: `${ordinal(n)} instalment: Bank + Cash + Adjustment (₹${sum.toLocaleString('en-IN')}) must add up to ₹${amt.toLocaleString('en-IN')}` };
        for (const m of MODES) {
          ops.push(prisma.instalmentMode.upsert({
            where:  { [`${field}_installment_no_mode`]: { [field]: id, installment_no: n, mode: m } },
            update: { checked: vals[m] > 0, amount: vals[m] },
            create: { [field]: id, installment_no: n, mode: m, checked: vals[m] > 0, amount: vals[m] },
          }));
        }
      } else if (!wasPaid) {
        return { error: `Tick Bank, Cash or Adjustment for the ${ordinal(n)} instalment` };
      } else if (savedSum(n) > 0 && Math.abs(savedSum(n) - amt) > 0.01) {
        return { error: `${ordinal(n)} instalment amount changed: update its Bank / Cash / Adjustment to add up to ₹${amt.toLocaleString('en-IN')}` };
      }
    } else if (wasPaid && modeRows.some(r => r.installment_no === n && r.checked)) {
      // Paid tick removed: that money is no longer received, so its split no longer counts
      ops.push(prisma.instalmentMode.updateMany({ where: { [field]: id, installment_no: n }, data: { checked: false, amount: 0 } }));
    }
  }
  return { ops };
}

module.exports = { makeModes, MODES, paidSplitOps };
