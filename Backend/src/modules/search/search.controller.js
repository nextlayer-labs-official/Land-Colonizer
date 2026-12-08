const prisma = require('../../lib/prisma');

const LIMIT = 20; // rows sent per module; the total count of matches is sent separately

// Ctrl+K search: matching sales and purchases, only from the modules the user may view
async function globalSearch(req, res) {
  const q = String(req.query.q || '').trim();
  const can = (code) => req.user.is_system || req.user.permissions?.includes(code);
  const canSales = can('SALE_VIEW'), canPurchases = can('PURCHASE_VIEW');
  if (q.length < 2) {
    return res.json({ sales: canSales ? [] : null, purchases: canPurchases ? [] : null, sales_total: 0, purchases_total: 0 });
  }

  const has = { contains: q };
  const saleWhere = {
    OR: [
      { sale_code: has }, { sl_no: has }, { broker_name: has },
      { customer:  { is: { OR: [{ name: has }, { phone: has }, { customer_code: has }] } } },
      { broker:    { is: { name: has } } },
      { inventory: { is: { OR: [{ inventory_code: has }, { plot_no: has }] } } },
    ],
  };
  const purchaseWhere = {
    OR: [
      { purchase_code: has }, { sl_no: has }, { plot_no: has }, { location: has },
      { seller_details: has }, { purchase_broker_name: has },
    ],
  };

  const [sales, salesTotal, purchases, purchasesTotal] = await Promise.all([
    canSales ? prisma.sale.findMany({
      where: saleWhere,
      select: {
        id: true, sale_code: true, sl_no: true, type: true, archived: true, sale_date: true, actual_price: true,
        customer:  { select: { name: true, phone: true } },
        inventory: { select: { inventory_code: true, plot_no: true, type: true, project: { select: { name: true } } } },
      },
      orderBy: [{ archived: 'asc' }, { created_at: 'desc' }],
      take: LIMIT,
    }) : null,
    canSales ? prisma.sale.count({ where: saleWhere }) : 0,
    canPurchases ? prisma.purchase.findMany({
      where: purchaseWhere,
      select: {
        id: true, purchase_code: true, sl_no: true, plot_no: true, location: true, type: true, archived: true,
        seller_details: true, purchased_area: true, purchased_area_details: true,
      },
      orderBy: [{ archived: 'asc' }, { created_at: 'desc' }],
      take: LIMIT,
    }) : null,
    canPurchases ? prisma.purchase.count({ where: purchaseWhere }) : 0,
  ]);

  res.json({
    // null = the user can't view that module, so the box doesn't show a pill for it
    sales: sales && sales.map(s => ({ ...s, type: s.type || s.inventory?.type || null })),
    purchases,
    sales_total: salesTotal,
    purchases_total: purchasesTotal,
  });
}

module.exports = { globalSearch };
