const prisma = require('../../lib/prisma');
const { paidSplitOps } = require('./modes.controller');

function computeTotalPaid(inst, partialsByN = {}) {
  let sum = 0;
  for (let n = 1; n <= 24; n++) {
    const amt = Number(inst[`inst_${n}_amount`] || 0);
    if (!amt) continue;
    if (inst[`inst_${n}_paid`]) {
      sum += amt;
    } else if (partialsByN[n]?.total > 0) {
      sum += partialsByN[n].total;
    }
  }
  return parseFloat(sum.toFixed(2));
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

async function getInstallment(req, res) {
  const sale_id = Number(req.params.sale_id);

  let inst = await prisma.installment.findUnique({ where: { sale_id } });
  if (!inst) {
    inst = await prisma.installment.create({ data: { sale_id } });
  }

  const sale = await prisma.sale.findUnique({
    where:  { id: sale_id },
    select: {
      balance_amount:     true,
      booking_amount:     true,
      booking_in_received: true,
      customer: { select: { name: true, phone: true, customer_code: true } },
    },
  });

  const allPartials = await prisma.installmentPartial.findMany({
    where: { sale_id },
    orderBy: { date: 'asc' },
  });

  const partialsByN = {};
  for (let n = 1; n <= 24; n++) {
    const list  = allPartials.filter(p => p.installment_no === n);
    const total = list.reduce((s, p) => s + Number(p.amount), 0);
    const instAmt = Number(inst[`inst_${n}_amount`] || 0);
    partialsByN[n] = { list, total, balance: Math.max(0, instAmt - total) };
  }

  res.json({
    installment: inst,
    total_paid:  computeTotalPaid(inst, partialsByN),
    net_amount:  instNetAmount(sale),
    customer:    sale?.customer || null,
    partials:    partialsByN,
  });
}

function instNetAmount(sale) {
  const balance  = Number(sale?.balance_amount || 0);
  const booking  = Number(sale?.booking_amount || 0);
  const included = sale?.booking_in_received !== false;
  return Math.max(0, balance - (included ? booking : 0));
}

async function updateInstallment(req, res) {
  const sale_id = Number(req.params.sale_id);
  const data    = sanitize(req.body);

  // Instalments ticked "Paid" need their Bank / Cash / Adjustment split (NLL-106)
  const prev = await prisma.installment.findUnique({ where: { sale_id } });
  const { error, ops } = await paidSplitOps('sale', sale_id, prev, data, req.body);
  if (error) return res.status(400).json({ message: error });

  const inst = await prisma.installment.upsert({
    where:  { sale_id },
    update: data,
    create: { sale_id, ...data },
  });
  if (ops.length) await prisma.$transaction(ops);

  const [sale, updPartials] = await Promise.all([
    prisma.sale.findUnique({
      where:  { id: sale_id },
      select: {
        balance_amount:     true,
        booking_amount:     true,
        booking_in_received: true,
        customer: { select: { name: true, phone: true, customer_code: true } },
      },
    }),
    prisma.installmentPartial.findMany({ where: { sale_id }, orderBy: { date: 'asc' } }),
  ]);

  const updPartialsByN = {};
  for (let n = 1; n <= 24; n++) {
    const list  = updPartials.filter(p => p.installment_no === n);
    const total = list.reduce((s, p) => s + Number(p.amount), 0);
    const instAmt = Number(inst[`inst_${n}_amount`] || 0);
    updPartialsByN[n] = { list, total, balance: Math.max(0, instAmt - total) };
  }

  res.json({
    installment: inst,
    total_paid:  computeTotalPaid(inst, updPartialsByN),
    net_amount:  instNetAmount(sale),
    customer:    sale?.customer || null,
    partials:    updPartialsByN,
  });
}

module.exports = { getInstallment, updateInstallment, computeTotalPaid };
