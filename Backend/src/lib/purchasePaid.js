const prisma = require('./prisma');

// Purchase instalment money actually paid, the same rule sales use:
// an instalment marked paid counts in full, otherwise its part payments count.

// { purchase_id: { n: total of part payments } }
async function purchasePartialMap(purchaseIds) {
  if (!purchaseIds.length) return {};
  const rows = await prisma.purchaseInstallmentPartial.findMany({
    where: { purchase_id: { in: purchaseIds } },
    select: { purchase_id: true, installment_no: true, amount: true },
  });
  const map = {};
  for (const r of rows) {
    map[r.purchase_id] ||= {};
    map[r.purchase_id][r.installment_no] = (map[r.purchase_id][r.installment_no] || 0) + Number(r.amount);
  }
  return map;
}

// inst = PurchaseInstallment row (or null); partials = { n: total }
function purchaseInstPaid(inst, partials = {}) {
  if (!inst) return 0;
  let sum = 0;
  for (let n = 1; n <= 24; n++) {
    const amt = Number(inst[`inst_${n}_amount`] || 0);
    if (!amt) continue;
    if (inst[`inst_${n}_paid`]) sum += amt;
    else if (partials[n] > 0)   sum += partials[n];
  }
  return parseFloat(sum.toFixed(2));
}

module.exports = { purchasePartialMap, purchaseInstPaid };
