const prisma = require('../../lib/prisma');

// Dashboard tables (NLL-105): unit count, total area and value per inventory type,
// for All / Available / Sold / Reserved / Full and Final / Registered / Attorney / Registered and Attorney.

const TYPES = [
  ['PLOT', 'Plot'], ['PLOT_WIRE', 'Plot Wire'], ['SHOP', 'Shop'], ['SHOP_WIRE', 'Shop Wire'],
  ['LAND', 'Land'], ['FLAT', 'Flat'], ['HOUSE', 'House'], ['SCO', 'S.C.O'],
];

// value: 'total' = Total Value (area × plot rate of the sale; the unit's own rate when unsold)
//        'actual' = Actual Price of the sale
const GROUPS = [
  { key: 'all',          label: 'All Inventory',                    value: 'total',  match: () => true },
  { key: 'available',    label: 'Available Inventory',              value: 'total',  match: (u) => u.status === 'AVAILABLE' },
  // Sold = every unit sold with money received, registered ones included (Available + Reserved + Sold = All)
  { key: 'sold',         label: 'Sold Inventory',                   value: 'actual', match: (u) => u.status === 'SOLD' || u.status === 'REGISTERED' },
  { key: 'reserved',     label: 'Reserved Inventory',               value: 'total',  match: (u) => u.status === 'RESERVED' },
  { key: 'full_final',   label: 'Full and Final Inventory',         value: 'actual', match: (u, s) => !!s?.full_final_completed },
  { key: 'registered',   label: 'Registered Inventory',             value: 'actual', match: (u, s) => !!s?.registration_completed },
  { key: 'attorney',     label: 'Attorney Inventory',               value: 'actual', match: (u, s) => !!s?.attorney_completed },
  // Registered and Attorney together: units that are Registered OR Attorney (a unit with both counts once)
  { key: 'reg_attorney', label: 'Registered and Attorney Inventory', value: 'actual', match: (u, s) => !!(s?.registration_completed || s?.attorney_completed) },
];

const r2 = (n) => parseFloat(Number(n || 0).toFixed(2));

async function inventoryByType() {
  const units = await prisma.inventory.findMany({
    select: {
      id: true, type: true, status: true, area: true, front_area: true, back_area: true, rate: true,
      sales: {
        select: { status: true, total_value: true, actual_price: true, total_area: true, plot_rate: true,
          registration_completed: true, attorney_completed: true, full_final_completed: true },
        orderBy: { created_at: 'desc' },
      },
    },
  });

  const blank = () => Object.fromEntries(TYPES.map(([t]) => [t, { count: 0, area: 0, value: 0 }]));
  const groups = GROUPS.map(g => ({ key: g.key, label: g.label, value_label: g.value === 'actual' ? 'Actual Price' : 'Total Value', rows: blank() }));

  for (const u of units) {
    // the unit's current sale = its latest active sale (same rule as the inventory status)
    const sale = (u.sales || []).find(s => s.status !== 'INACTIVE') || null;
    const area = Number(u.area || 0) || (Number(u.front_area || 0) * Number(u.back_area || 0)) / 9;
    const ownValue = area * Number(u.rate || 0);
    const totalValue = sale
      ? (Number(sale.total_value || 0) || Number(sale.total_area || 0) * Number(sale.plot_rate || 0) || ownValue)
      : ownValue;
    const actual = Number(sale?.actual_price || 0);

    GROUPS.forEach((g, i) => {
      if (!g.match(u, sale)) return;
      const row = groups[i].rows[u.type];
      if (!row) return;
      row.count += 1;
      row.area  += area;
      row.value += g.value === 'actual' ? actual : totalValue;
    });
  }

  for (const g of groups) {
    const total = { count: 0, area: 0, value: 0 };
    g.rows = TYPES.map(([type, label]) => {
      const r = g.rows[type];
      total.count += r.count; total.area += r.area; total.value += r.value;
      return { type, label, count: r.count, area: r2(r.area), value: r2(r.value) };
    });
    g.total = { count: total.count, area: r2(total.area), value: r2(total.value) };
  }
  return groups;
}

module.exports = { inventoryByType, TYPES, GROUPS };
