const prisma = require('../../lib/prisma');
const { auditLog } = require('../../lib/audit');
const { LINE_COLS, readSplit, checkSplit, describe } = require('../../lib/paymentSplit');

// Part payments of a purchase instalment — mirrors the sale instalment partials.
// Once the parts add up to the instalment amount, the instalment is marked paid.

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

async function summary(purchase_id, n) {
  const inst = await prisma.purchaseInstallment.findUnique({ where: { purchase_id } });
  const partials = await prisma.purchaseInstallmentPartial.findMany({ where: { purchase_id, installment_no: n }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
  const total = parseFloat(partials.reduce((s, p) => s + Number(p.amount), 0).toFixed(2));
  const instAmt = Number(inst?.[`inst_${n}_amount`] || 0);
  return { inst, partials, total, instAmt, balance: Math.max(0, parseFloat((instAmt - total).toFixed(2))) };
}

async function recomputePaid(purchase_id, n) {
  const s = await summary(purchase_id, n);
  const paid = s.instAmt > 0 && s.total >= s.instAmt;
  if (s.inst) await prisma.purchaseInstallment.update({ where: { purchase_id }, data: { [`inst_${n}_paid`]: paid } });
  return { partials: s.partials, total: s.total, balance: s.balance, paid };
}

function parse(body) {
  const amount = Number(body?.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be more than 0' };
  const date = body?.date ? new Date(body.date) : null;
  if (!date || isNaN(date)) return { error: 'Date is required' };
  // Bank / Cash / Adjustment split: required and must add up to the amount (NLL-106)
  const split = readSplit(body, LINE_COLS);
  if (split.error) return { error: split.error };
  const err = checkSplit(amount, split.data, LINE_COLS, { required: true, what: 'the part payment' });
  if (err) return { error: err };
  return { data: {
    amount: parseFloat(amount.toFixed(2)), date,
    // Payment Mode is no longer asked; text typed on older payments is kept
    ...(body.payment_mode !== undefined ? { payment_mode: body.payment_mode ? String(body.payment_mode).trim() : null } : {}),
    details: body.details ? String(body.details).trim() : null,
    ...split.data,
  } };
}

const ids = (req) => ({ purchase_id: Number(req.params.purchase_id), n: Number(req.params.n) });
const badN = (n) => !Number.isInteger(n) || n < 1 || n > 24;
const code = async (id) => (await prisma.purchase.findUnique({ where: { id }, select: { purchase_code: true } }))?.purchase_code;

async function getPartials(req, res) {
  const { purchase_id, n } = ids(req);
  if (badN(n)) return res.status(400).json({ message: 'Instalment number must be 1 to 24' });
  const s = await summary(purchase_id, n);
  res.json({ partials: s.partials, total: s.total, balance: s.balance });
}

async function addPartial(req, res) {
  const { purchase_id, n } = ids(req);
  if (badN(n)) return res.status(400).json({ message: 'Instalment number must be 1 to 24' });
  const { data, error } = parse(req.body);
  if (error) return res.status(400).json({ message: error });
  const inst = await prisma.purchaseInstallment.findUnique({ where: { purchase_id } });
  if (!inst || !Number(inst[`inst_${n}_amount`] || 0)) return res.status(400).json({ message: 'Set the instalment amount first' });

  const created = await prisma.purchaseInstallmentPartial.create({ data: { purchase_id, installment_no: n, ...data } });
  const result = await recomputePaid(purchase_id, n);
  auditLog({ req, action: 'CREATE', entity: 'purchase_installment_partial', entityId: created.id,
    entityCode: `${(await code(purchase_id)) || purchase_id}#inst${n}`,
    changes: { [`Instalment ${n} part payment`]: [null, `${inr(data.amount)} on ${data.date.toLocaleDateString('en-IN')}${data.details ? ` — ${data.details}` : ''} (${describe(data, LINE_COLS)})`] } });
  res.json(result);
}

async function updatePartial(req, res) {
  const { purchase_id, n } = ids(req);
  const id = Number(req.params.id);
  const line = await prisma.purchaseInstallmentPartial.findFirst({ where: { id, purchase_id, installment_no: n } });
  if (!line) return res.status(404).json({ message: 'Part payment not found' });
  const { data, error } = parse(req.body);
  if (error) return res.status(400).json({ message: error });

  await prisma.purchaseInstallmentPartial.update({ where: { id }, data });
  const result = await recomputePaid(purchase_id, n);
  auditLog({ req, action: 'UPDATE', entity: 'purchase_installment_partial', entityId: id,
    entityCode: `${(await code(purchase_id)) || purchase_id}#inst${n}`,
    changes: { [`Instalment ${n} part payment`]: [`${inr(line.amount)} on ${new Date(line.date).toLocaleDateString('en-IN')}`, `${inr(data.amount)} on ${data.date.toLocaleDateString('en-IN')}`] } });
  res.json(result);
}

async function deletePartial(req, res) {
  const { purchase_id, n } = ids(req);
  const id = Number(req.params.id);
  const line = await prisma.purchaseInstallmentPartial.findFirst({ where: { id, purchase_id, installment_no: n } });
  if (!line) return res.status(404).json({ message: 'Part payment not found' });

  await prisma.purchaseInstallmentPartial.delete({ where: { id } });
  const result = await recomputePaid(purchase_id, n);
  auditLog({ req, action: 'DELETE', entity: 'purchase_installment_partial', entityId: id,
    entityCode: `${(await code(purchase_id)) || purchase_id}#inst${n}`,
    changes: { [`Instalment ${n} part payment`]: [`${inr(line.amount)} on ${new Date(line.date).toLocaleDateString('en-IN')}`, null] } });
  res.json(result);
}

module.exports = { getPartials, addPartial, updatePartial, deletePartial };
