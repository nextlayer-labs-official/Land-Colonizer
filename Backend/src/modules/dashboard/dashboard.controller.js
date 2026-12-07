const prisma = require('../../lib/prisma');
const { computeTotalPaid } = require('../installments/installments.controller');
const { purchasePartialMap, purchaseInstPaid } = require('../../lib/purchasePaid');
const { inventoryByType } = require('./inventoryByType');

async function getDashboard(req, res) {
  const userId = req.user.id;

  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      role: {
        select: {
          name: true,
          is_system: true,
          rolePermissions: {
            where: { allowed: true },
            select: { permission: { select: { code: true } } },
          },
        },
      },
    },
  });

  const isSystem = currentUser.role.is_system;
  const codes    = new Set(currentUser.role.rolePermissions.map((rp) => rp.permission.code));
  const can      = (code) => isSystem || codes.has(code);

  const result = {
    user: {
      name:      currentUser.name,
      role:      currentUser.role.name,
      is_system: isSystem,
    },
  };

  if (isSystem || can('USER_VIEW')) {
    const [users, roles] = await Promise.all([
      prisma.user.count({ where: { status: 'ACTIVE' } }),
      prisma.role.count(),
    ]);
    result.orgStats = { users, roles };
  }

  // Real estate stats
  const [
    purchaseCount, purchaseAgg, customerCount,
    saleCount, saleAgg,
    inventoryByStatus,
    recentSales,
  ] = await Promise.all([
    prisma.purchase.count(),
    prisma.purchase.aggregate({
      _sum: { purchase_price: true, advance_paid: true, registration_charges: true, brokerage: true, extra_expenses: true, extra_income: true },
    }),
    prisma.customer.count({ where: { status: 'ACTIVE' } }),
    prisma.sale.count({ where: { status: 'ACTIVE', archived: false } }),
    prisma.sale.aggregate({
      where: { status: 'ACTIVE', archived: false },
      _sum: { actual_price: true, net_amount: true },
    }),
    prisma.inventory.groupBy({ by: ['status'], _count: { id: true } }),
    prisma.sale.findMany({
      take: 6,
      orderBy: { created_at: 'desc' },
      where: { status: 'ACTIVE', archived: false },
      select: {
        id: true, sale_code: true, actual_price: true, created_at: true,
        customer:  { select: { name: true } },
        inventory: { select: { inventory_code: true, plot_no: true, sl_no: true } },
      },
    }),
  ]);

  // Received and balance per sale, worked out the same way as on the sale record and the sales list:
  // Received = Booking (when counted as received) + Advance + instalments' Total Paid (incl. partial payments)
  // Balance  = Actual Price − Received, never below 0
  const moneySales = await prisma.sale.findMany({
    where: { status: 'ACTIVE', archived: false },
    select: {
      id: true, actual_price: true, booking_amount: true, booking_in_received: true, advance_payment: true,
      installment: true,
      installmentPartials: { select: { installment_no: true, amount: true } },
    },
  });
  const money = new Map();
  for (const s of moneySales) {
    const partialsByN = {};
    for (const p of s.installmentPartials) {
      partialsByN[p.installment_no] = { total: (partialsByN[p.installment_no]?.total || 0) + Number(p.amount || 0) };
    }
    const received = (s.booking_in_received ? Number(s.booking_amount || 0) : 0)
      + Number(s.advance_payment || 0)
      + (s.installment ? computeTotalPaid(s.installment, partialsByN) : 0);
    money.set(s.id, { received, actual: Number(s.actual_price || 0), balance: Math.max(0, Number(s.actual_price || 0) - received) });
  }
  const sumOf = (k) => [...money.values()].reduce((t, m) => t + m[k], 0);

  const purchaseTotalValue = Number(purchaseAgg._sum.purchase_price || 0);
  // Given amount = advances + purchase instalments (paid ones in full, others by their part payments)
  const purchaseInsts = await prisma.purchaseInstallment.findMany();
  const purPartials   = await purchasePartialMap(purchaseInsts.map(i => i.purchase_id));
  const purchaseInstTotal = purchaseInsts.reduce((t, i) => t + purchaseInstPaid(i, purPartials[i.purchase_id]), 0);
  const purchaseTotalPaid  = Number(purchaseAgg._sum.advance_paid   || 0) + purchaseInstTotal;

  const invSt = (s) => inventoryByStatus.find(g => g.status === s)?._count?.id || 0;
  const invTotal = inventoryByStatus.reduce((s, g) => s + g._count.id, 0);

  const totalActual  = Number(saleAgg._sum.actual_price   || 0);
  const totalReceived = sumOf('received');
  const totalBalance  = sumOf('balance');
  const totalNet     = Number(saleAgg._sum.net_amount     || 0);

  result.reStats = {
    inventory: {
      total:      invTotal,
      available:  invSt('AVAILABLE'),
      reserved:   invSt('RESERVED'),
      sold:       invSt('SOLD'),
      registered: invSt('REGISTERED'),
    },
    customers: { total: customerCount },
    sales: {
      count:          saleCount,
      total_actual:   parseFloat(totalActual.toFixed(2)),
      total_received: parseFloat(totalReceived.toFixed(2)),
      total_balance:  parseFloat(totalBalance.toFixed(2)),
      // money received above the actual price on some sales; these sales have 0 balance, so
      // Balance − Excess = Total − Received
      total_excess:   parseFloat([...money.values()].reduce((t, m) => t + Math.max(0, m.received - Number(m.actual || 0)), 0).toFixed(2)),
      total_net:      parseFloat(totalNet.toFixed(2)),
    },
    purchases: { count: purchaseCount, total_value: parseFloat(purchaseTotalValue.toFixed(2)), total_paid: parseFloat(purchaseTotalPaid.toFixed(2)) },
  };

  result.recentSales = recentSales.map(s => ({
    id:        s.id,
    sale_code: s.sale_code,
    customer:  s.customer?.name || '—',
    plot:      s.inventory?.inventory_code || s.inventory?.plot_no || s.inventory?.sl_no || '—',
    value:     Number(s.actual_price || 0),
    received:  parseFloat((money.get(s.id)?.received || 0).toFixed(2)),
    date:      s.created_at,
  }));

  // Unit count / area / value per inventory type, by status (NLL-105)
  result.inventoryByType = await inventoryByType();

  res.json(result);
}

module.exports = { getDashboard };
