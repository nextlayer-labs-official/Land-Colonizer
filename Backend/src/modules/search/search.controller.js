const prisma = require('../../lib/prisma');

const LIMIT = 8;

// Ctrl+K search: a few matching sales and purchases, only from the modules the user may view
async function globalSearch(req, res) {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ sales: [], purchases: [] });

  const can = (code) => req.user.is_system || req.user.permissions?.includes(code);
  const has = { contains: q };

  const [sales, purchases] = await Promise.all([
    can('SALE_VIEW') ? prisma.sale.findMany({
      where: {
        OR: [
          { sale_code: has }, { sl_no: has }, { broker_name: has },
          { customer:  { is: { OR: [{ name: has }, { phone: has }, { customer_code: has }] } } },
          { broker:    { is: { name: has } } },
          { inventory: { is: { OR: [{ inventory_code: has }, { plot_no: has }] } } },
        ],
      },
      select: {
        id: true, sale_code: true, sl_no: true, type: true, archived: true, sale_date: true, actual_price: true,
        customer:  { select: { name: true, phone: true } },
        inventory: { select: { inventory_code: true, plot_no: true, type: true, project: { select: { name: true } } } },
      },
      orderBy: [{ archived: 'asc' }, { created_at: 'desc' }],
      take: LIMIT,
    }) : null,
    can('PURCHASE_VIEW') ? prisma.purchase.findMany({
      where: {
        OR: [
          { purchase_code: has }, { sl_no: has }, { plot_no: has }, { location: has },
          { seller_details: has }, { purchase_broker_name: has },
        ],
      },
      select: {
        id: true, purchase_code: true, sl_no: true, plot_no: true, location: true, type: true, archived: true,
        seller_details: true, purchased_area: true, purchased_area_details: true,
      },
      orderBy: [{ archived: 'asc' }, { created_at: 'desc' }],
      take: LIMIT,
    }) : null,
  ]);

  res.json({
    // null = the user can't view that module, so the box doesn't show a section for it
    sales: sales && sales.map(s => ({ ...s, type: s.type || s.inventory?.type || null })),
    purchases,
  });
}

module.exports = { globalSearch };
