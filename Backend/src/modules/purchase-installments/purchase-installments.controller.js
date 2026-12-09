const prisma = require('../../lib/prisma');
const { purchaseInstPaid } = require('../../lib/purchasePaid');
const { paidSplitOps } = require('../installments/modes.controller');

// { n: { list, total, balance } } for every instalment, like the sale instalments
async function partialsFor(purchase_id, inst) {
  const all = await prisma.purchaseInstallmentPartial.findMany({ where: { purchase_id }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
  const byN = {};
  for (let n = 1; n <= 24; n++) {
    const list  = all.filter(p => p.installment_no === n);
    const total = parseFloat(list.reduce((s, p) => s + Number(p.amount), 0).toFixed(2));
    const instAmt = Number(inst?.[`inst_${n}_amount`] || 0);
    byN[n] = { list, total, balance: Math.max(0, parseFloat((instAmt - total).toFixed(2))) };
  }
  return byN;
}

async function respond(res, purchase_id, inst) {
  const [purchase, partials] = await Promise.all([
    prisma.purchase.findUnique({ where: { id: purchase_id }, select: { purchased_area: true, rate: true, advance_paid: true } }),
    partialsFor(purchase_id, inst),
  ]);
  const totals = Object.fromEntries(Object.entries(partials).map(([n, v]) => [n, v.total]));
  res.json({
    installment:    inst,
    total_paid:     purchaseInstPaid(inst, totals),
    balance_amount: getBalanceToPay(purchase),
    partials,
  });
}

function sanitize(body) {
  const num  = (v) => (v !== undefined && v !== '' && v !== null ? parseFloat(v) : null);
  const dt   = (v) => (v ? new Date(v) : null);
  const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';
  const str  = (v) => (v !== undefined && v !== '' && v !== null ? String(v).trim() : null);

  const data = {
    sl_no:               str(body.sl_no),
    installment_details: str(body.installment_details),
  };
  for (let n = 1; n <= 24; n++) {
    data[`inst_${n}_amount`]          = num(body[`inst_${n}_amount`]);
    data[`inst_${n}_date`]            = dt(body[`inst_${n}_date`]);
    data[`inst_${n}_paid`]            = bool(body[`inst_${n}_paid`]);
    data[`inst_${n}_payment_details`] = str(body[`inst_${n}_payment_details`]);
  }
  return data;
}

function getBalanceToPay(purchase) {
  const area = Number(purchase?.purchased_area || 0);
  const rate = Number(purchase?.rate || 0);
  const adv  = Number(purchase?.advance_paid || 0);
  return parseFloat((rate * area - adv).toFixed(2));
}

async function getInstallment(req, res) {
  const purchase_id = Number(req.params.purchase_id);

  let inst = await prisma.purchaseInstallment.findUnique({ where: { purchase_id } });
  if (!inst) {
    inst = await prisma.purchaseInstallment.create({ data: { purchase_id } });
  }

  await respond(res, purchase_id, inst);
}

async function updateInstallment(req, res) {
  const purchase_id = Number(req.params.purchase_id);
  const data        = sanitize(req.body);

  // Instalments ticked "Paid" need their Bank / Cash / Adjustment split (NLL-106)
  const prev = await prisma.purchaseInstallment.findUnique({ where: { purchase_id } });
  const { error, ops } = await paidSplitOps('purchase', purchase_id, prev, data, req.body);
  if (error) return res.status(400).json({ message: error });

  const inst = await prisma.purchaseInstallment.upsert({
    where:  { purchase_id },
    update: data,
    create: { purchase_id, ...data },
  });
  if (ops.length) await prisma.$transaction(ops);

  await respond(res, purchase_id, inst);
}

module.exports = { getInstallment, updateInstallment };
