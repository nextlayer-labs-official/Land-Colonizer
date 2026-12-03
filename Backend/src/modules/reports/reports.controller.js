const prisma = require('../../lib/prisma');
const { purchasePartialMap, purchaseInstPaid } = require('../../lib/purchasePaid');

const num = (v) => (v !== undefined && v !== '' && v !== null ? parseFloat(v) : null);

// ── Sales Report ─────────────────────────────────────────────────────────────
const salesReport = async (req, res) => {
  const { date_from, date_to, project_id, broker_id, customer_id, status, possession, sold_by_id, facing } = req.query;

  const where = { archived: false };
  if (date_from || date_to) {
    where.sale_date = {};
    if (date_from) where.sale_date.gte = new Date(date_from);
    if (date_to)   where.sale_date.lte = new Date(date_to + 'T23:59:59.999');
  }
  const invWhere = {};
  if (project_id) invWhere.project_id = parseInt(project_id);
  if (facing)     invWhere.facing     = { contains: facing };
  if (Object.keys(invWhere).length > 0) where.inventory = invWhere;
  if (broker_id)   where.broker_id    = parseInt(broker_id);
  if (customer_id) where.customer_id  = parseInt(customer_id);
  if (sold_by_id)  where.sold_by_id   = parseInt(sold_by_id);
  if (possession)  where.possession   = possession;

  // Status filter maps to display-tier logic
  if (status === 'full_final')  where.full_final_completed = true;
  else if (status === 'attorney') { where.attorney_completed = true; where.full_final_completed = false; }
  else if (status === 'registered') {
    where.full_final_completed = false;
    where.attorney_completed   = false;
    where.registration_completed = true;
  }
  else if (status === 'reserved')  where.inventory = { ...(where.inventory || {}), status: 'RESERVED' };
  else if (status === 'sold')      where.inventory = { ...(where.inventory || {}), status: 'SOLD' };
  else if (status === 'active')   { where.status = 'ACTIVE';   where.full_final_completed = false; where.attorney_completed = false; where.registration_completed = false; }
  else if (status === 'inactive') { where.status = 'INACTIVE'; }

  const sales = await prisma.sale.findMany({
    where,
    select: {
      id: true, sale_code: true, type: true, status: true, sale_confirmed: true,
      registration_completed: true, attorney_completed: true, full_final_completed: true,
      total_area: true, total_area_details: true, plot_rate: true, total_value: true, selling_rate: true,
      actual_price: true, advance_payment: true, booking_amount: true, booking_in_received: true,
      date_of_registration: true, intkaal_number: true, vasika: true, possession: true,
      sold_by_name: true, sale_date: true, created_at: true,
      customer:     { select: { id: true, name: true } },
      broker:       { select: { id: true, name: true } },
      inventory:    { select: { id: true, inventory_code: true, facing: true, project: { select: { id: true, name: true } } } },
      installment:  { select: Object.fromEntries([...Array(24)].flatMap((_, i) => [[`inst_${i+1}_amount`, true], [`inst_${i+1}_paid`, true]])) },
    },
    orderBy: { created_at: 'desc' },
  });

  const saleIds = sales.map(s => s.id);
  const partialsList = saleIds.length ? await prisma.installmentPartial.findMany({
    where: { sale_id: { in: saleIds } },
    select: { sale_id: true, installment_no: true, amount: true },
  }) : [];
  const partialMap = {};
  for (const p of partialsList) {
    if (!partialMap[p.sale_id]) partialMap[p.sale_id] = {};
    partialMap[p.sale_id][p.installment_no] = (partialMap[p.sale_id][p.installment_no] || 0) + Number(p.amount);
  }

  const rows = sales.map(s => {
    const actual   = Number(s.actual_price    || 0);
    const advance  = Number(s.advance_payment || 0);
    const booking  = s.booking_in_received ? Number(s.booking_amount || 0) : 0;
    let instPaid = 0;
    if (s.installment) {
      const sp = partialMap[s.id] || {};
      for (let n = 1; n <= 24; n++) {
        const amt = Number(s.installment[`inst_${n}_amount`] || 0);
        if (!amt) continue;
        if (s.installment[`inst_${n}_paid`]) instPaid += amt;
        else if (sp[n])                      instPaid += sp[n];
      }
    }
    const balance = actual > 0 ? Math.max(0, parseFloat((actual - advance - booking - instPaid).toFixed(2))) : null;
    return {
      ...s,
      balance_amount: balance,
      project:        s.inventory?.project || null,
      inventory_unit: s.inventory?.inventory_code || null,
      facing:         s.inventory?.facing || null,
    };
  });

  const summary = {
    count:         rows.length,
    total_area:    parseFloat(rows.reduce((s, r) => s + Number(r.total_area || 0), 0).toFixed(4)),
    total_value:   rows.reduce((s, r) => s + Number(r.total_value    || 0), 0),
    actual_price:  rows.reduce((s, r) => s + Number(r.actual_price   || 0), 0),
    total_balance: rows.reduce((s, r) => s + Number(r.balance_amount || 0), 0),
  };

  res.json({ sales: rows, summary });
};

// ── Inventory Report ─────────────────────────────────────────────────────────
const inventoryReport = async (req, res) => {
  const { project_id, status, area_type, facing } = req.query;

  const where = {};
  if (project_id) where.project_id = parseInt(project_id);
  if (status)     where.status     = status;
  if (area_type)  where.type       = area_type;
  if (facing)     where.facing     = { contains: facing };

  const units = await prisma.inventory.findMany({
    where,
    include: {
      project: { select: { id: true, name: true } },
    },
    orderBy: [{ project_id: 'asc' }, { inventory_code: 'asc' }],
  });

  const rows = units.map(u => {
    const area = Number(u.area || 0);
    const rate = Number(u.rate || 0);
    const total_value = area > 0 && rate > 0 ? parseFloat((area * rate).toFixed(2)) : null;
    return { ...u, total_area: area || null, rate_per_sqyd: rate || null, total_value, unit_code: u.inventory_code, area_type: u.type };
  });

  const summary = {
    count:       rows.length,
    total_area:  rows.reduce((s, r) => s + Number(r.total_area  || 0), 0),
    total_value: rows.reduce((s, r) => s + Number(r.total_value || 0), 0),
    available:   rows.filter(u => u.status === 'AVAILABLE').length,
    sold:        rows.filter(u => u.status === 'SOLD').length,
    reserved:    rows.filter(u => u.status === 'RESERVED').length,
    registered:  rows.filter(u => u.status === 'REGISTERED').length,
  };

  res.json({ units: rows, summary });
};

// ── Purchase Report ──────────────────────────────────────────────────────────
const purchaseReport = async (req, res) => {
  const { date_from, date_to, category, type, status } = req.query;

  const where = {};
  if (date_from || date_to) {
    where.created_at = {};
    if (date_from) where.created_at.gte = new Date(date_from);
    if (date_to)   where.created_at.lte = new Date(date_to + 'T23:59:59.999');
  }
  if (category) where.purchase_category = category;
  if (type)     where.type              = type;
  if (status)   where.status            = status;

  const purchases = await prisma.purchase.findMany({
    where,
    select: {
      id: true, purchase_code: true, purchase_category: true, type: true, status: true,
      sl_no: true, location: true, purchased_area: true, purchased_area_details: true,
      purchase_price: true, global_rate: true, rate: true, advance_paid: true,
      brokerage: true, extra_expenses: true, registration_charges: true, extra_income: true,
      registration_date: true, registration_completed: true, remaining_paid: true,
      purchaseInstallment: { select: Object.fromEntries([...Array(24)].flatMap((_, i) => [[`inst_${i+1}_amount`, true], [`inst_${i+1}_paid`, true]])) },
    },
    orderBy: { created_at: 'desc' },
  });

  const purPartials = await purchasePartialMap(purchases.map(p => p.id));
  const rows = purchases.map(p => {
    const area       = Number(p.purchased_area || 0);
    const pp         = Number(p.purchase_price || 0);
    const gr         = Number(p.global_rate    || 0);
    const rate       = (pp > 0 && gr > 0) ? pp / gr : Number(p.rate || 0);
    const total_amount = parseFloat((rate * area).toFixed(2));
    const advance    = Number(p.advance_paid || 0);
    const brokerage  = Number(p.brokerage || 0);
    const extra_exp  = Number(p.extra_expenses || 0);
    const reg_charges = Number(p.registration_charges || 0);
    const extra_income = Number(p.extra_income || 0);
    const instPaid = purchaseInstPaid(p.purchaseInstallment, purPartials[p.id]);
    const balance_to_pay = total_amount > 0 ? Math.max(0, parseFloat((total_amount - advance - instPaid).toFixed(2))) : null;
    const total_cost     = parseFloat((advance + brokerage + extra_exp + reg_charges - extra_income + instPaid).toFixed(2));
    const effBal  = total_amount > 0 ? Math.max(0, total_amount - advance - instPaid) : 0;
    const effPct  = total_amount > 0 ? Math.min(100, ((total_amount - effBal) / total_amount) * 100) : (advance > 0 ? 100 : 0);
    const stage   = (p.registration_completed && effPct >= 100) ? 'Completed'
                  : p.registration_completed                     ? 'Registered'
                  : effPct > 0                                   ? 'In Progress'
                  :                                                'Draft';
    return {
      ...p,
      purchased_area: area || null,
      total_amount:   total_amount || null,
      total_cost:     total_cost || null,
      balance_to_pay: balance_to_pay > 0 ? balance_to_pay : null,
      stage,
    };
  });

  const summary = {
    count:               rows.length,
    total_area:          rows.reduce((s, r) => s + Number(r.purchased_area || 0), 0),
    total_amount:        rows.reduce((s, r) => s + Number(r.total_amount   || 0), 0),
    total_advance_paid:  rows.reduce((s, r) => s + Number(r.advance_paid   || 0), 0),
    total_balance:       rows.reduce((s, r) => s + Number(r.balance_to_pay || 0), 0),
    total_cost:          rows.reduce((s, r) => s + Number(r.total_cost     || 0), 0),
  };

  res.json({ purchases: rows, summary });
};

// ── Broker Report ────────────────────────────────────────────────────────────
const brokerReport = async (req, res) => {
  const { date_from, date_to, broker_id, project_id, purchase_id } = req.query;

  let range = null;
  if (date_from || date_to) {
    range = {};
    if (date_from) range.gte = new Date(date_from);
    if (date_to)   range.lte = new Date(date_to + 'T23:59:59.999');
  }

  const brokerWhere = broker_id ? { id: parseInt(broker_id) } : {};
  const brokerList = await prisma.broker.findMany({
    where: brokerWhere,
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  const norm = (s) => (s || '').trim().toLowerCase();
  const ids   = brokerList.map(b => b.id);
  const names = [...new Set(brokerList.map(b => (b.name || '').trim()).filter(Boolean))];
  const idByName = new Map();
  for (const b of brokerList) if (!idByName.has(norm(b.name))) idByName.set(norm(b.name), b.id);

  // Sales may have only a typed broker_name (no broker_id), so match on either
  const salesWhere = {
    archived: false,
    OR: [
      { broker_id: { in: ids } },
      { broker_id: null, broker_name: { not: null } },
    ],
  };
  if (range) salesWhere.AND = [{ OR: [{ sale_date: range }, { sale_date: null, created_at: range }] }];
  if (project_id) salesWhere.inventory = { project_id: parseInt(project_id) };

  const salesList = ids.length === 0 ? [] : await prisma.sale.findMany({
    where: salesWhere,
    select: {
      id: true, sale_code: true, actual_price: true, brokerage: true, status: true, created_at: true, sale_date: true,
      total_area: true, total_area_details: true, broker_id: true, broker_name: true, type: true,
      customer:  { select: { name: true } },
      inventory: {
        select: {
          plot_no: true, sl_no: true, front_area: true, back_area: true, area: true, area_unit: true, type: true,
          project: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { id: 'asc' },
  });

  const salesByBrokerId = {};
  for (const s of salesList) {
    const bid = s.broker_id ?? idByName.get(norm(s.broker_name));
    if (bid == null) continue;
    (salesByBrokerId[bid] ||= []).push(s);
  }
  const brokers = brokerList.map(b => ({ ...b, sales: salesByBrokerId[b.id] || [] }));

  // Purchases store broker as plain name strings — fetch and group by broker name
  const purchasesByBroker = {};
  if (names.length > 0) {
    const purchaseFilter = {
      archived: false,
      OR: [
        { purchase_broker_name: { in: names } },
        { sell_broker_name:     { in: names } },
      ],
    };
    if (range) purchaseFilter.created_at = range;
    if (purchase_id) purchaseFilter.id = parseInt(purchase_id);

    const purchases = await prisma.purchase.findMany({
      where: purchaseFilter,
      select: {
        id: true, purchase_code: true, plot_no: true, location: true, type: true, status: true,
        purchased_area: true, purchased_area_details: true, brokerage: true,
        purchase_price: true, global_rate: true, rate: true,
        purchase_broker_name: true, sell_broker_name: true, created_at: true,
      },
    });

    for (const p of purchases) {
      const enriched = { ...p };
      const matched = new Set([p.purchase_broker_name, p.sell_broker_name].map(norm).filter(Boolean));
      for (const n of matched) {
        if (!purchasesByBroker[n]) purchasesByBroker[n] = [];
        purchasesByBroker[n].push(enriched);
      }
    }
  }

  const rows = brokers.map(b => {
    const purchases         = purchasesByBroker[norm(b.name)] || [];
    const sales_brokerage   = b.sales.reduce((s, r) => s + Number(r.brokerage    || 0), 0);
    const purchase_brokerage= purchases.reduce((s, p) => s + Number(p.brokerage  || 0), 0);
    return {
      id:                 b.id,
      name:               b.name,
      sales_count:        b.sales.length,
      purchases_count:    purchases.length,
      sales_brokerage:    parseFloat(sales_brokerage.toFixed(2)),
      purchase_brokerage: parseFloat(purchase_brokerage.toFixed(2)),
      total_brokerage:    parseFloat((sales_brokerage + purchase_brokerage).toFixed(2)),
      sales:              b.sales.map(s => ({
        ...s,
        project:    s.inventory?.project || null,
        plot_no:    s.inventory?.plot_no || s.inventory?.sl_no || null,
        total_area: s.total_area || s.inventory?.area || null,
        area_unit:  s.inventory?.area_unit || '',
        type:       s.type || s.inventory?.type || null, // older sales may have no type saved; use the unit's
      })),
      purchases,
    };
  });

  const summary = {
    broker_count:      rows.length,
    total_sales:       rows.reduce((s, r) => s + r.sales_count,    0),
    total_purchases:   rows.reduce((s, r) => s + r.purchases_count, 0),
    total_brokerage:   rows.reduce((s, r) => s + r.total_brokerage, 0),
    total_sales_area:  parseFloat(rows.reduce((s, b) => s + b.sales.reduce((ss, sale) => ss + Number(sale.total_area || 0), 0), 0).toFixed(4)),
  };

  res.json({ brokers: rows, summary });
};

// ── Instalments Report ───────────────────────────────────────────────────────
const instalmentsReport = async (req, res) => {
  const { project_id, due_date_from, due_date_to } = req.query;
  const dateFrom = due_date_from ? new Date(due_date_from) : null;
  const dateTo   = due_date_to   ? new Date(due_date_to + 'T23:59:59') : null;

  function inDateRange(date) {
    if (!dateFrom && !dateTo) return true;
    if (!date) return false;
    const d = new Date(date);
    if (dateFrom && d < dateFrom) return false;
    if (dateTo   && d > dateTo)   return false;
    return true;
  }

  function pendingOf(inst, salePartials = {}) {
    const paid = [], pending = [];
    for (let n = 1; n <= 24; n++) {
      const amount = Number(inst[`inst_${n}_amount`] || 0);
      if (amount <= 0) continue;
      const date = inst[`inst_${n}_date`] || null;
      if (inst[`inst_${n}_paid`]) {
        paid.push({ no: n, amount, date });
      } else {
        const partialAmt = salePartials[n] || 0;
        if (partialAmt > 0) {
          paid.push({ no: n, amount: partialAmt, date, partial: true });
          const rem = parseFloat((amount - partialAmt).toFixed(2));
          if (rem > 0 && inDateRange(date)) pending.push({ no: n, amount: rem, date, partial: true });
        } else {
          if (inDateRange(date)) pending.push({ no: n, amount, date });
        }
      }
    }
    return { paid, pending };
  }

  const purchaseWhere = project_id ? { inventory: { some: { project: { id: Number(project_id) } } } } : {};
  const saleWhere     = { installment: { isNot: null }, ...(project_id ? { inventory: { project: { id: Number(project_id) } } } : {}) };

  const [purchases, sales] = await Promise.all([
    prisma.purchase.findMany({
      where: purchaseWhere,
      include: {
        purchaseInstallment: true,
        inventory: { take: 1, include: { project: { select: { id: true, name: true } } } },
      },
      orderBy: { created_at: 'asc' },
    }),
    prisma.sale.findMany({
      where: saleWhere,
      include: {
        installment: true,
        customer:  { select: { id: true, name: true, phone: true, customer_code: true } },
        inventory: { select: { plot_no: true, sl_no: true, front_area: true, back_area: true, area: true, area_unit: true, project: { select: { id: true, name: true } } } },
      },
      orderBy: { created_at: 'asc' },
    }),
  ]);

  const saleIds2 = sales.map(s => s.id);
  const salePartialsList = saleIds2.length ? await prisma.installmentPartial.findMany({
    where: { sale_id: { in: saleIds2 } },
    select: { sale_id: true, installment_no: true, amount: true },
  }) : [];
  const salePartialMap = {};
  for (const p of salePartialsList) {
    if (!salePartialMap[p.sale_id]) salePartialMap[p.sale_id] = {};
    salePartialMap[p.sale_id][p.installment_no] = (salePartialMap[p.sale_id][p.installment_no] || 0) + Number(p.amount);
  }

  const purchasePartialsMap = await purchasePartialMap(purchases.map(p => p.id));
  const purchaseRows = purchases
    .filter(p => p.purchaseInstallment)
    .map(p => {
      const { paid, pending } = pendingOf(p.purchaseInstallment, purchasePartialsMap[p.id] || {});
      return {
        id:            p.id,
        purchase_code: p.purchase_code || `PUR-${String(p.id).padStart(4, '0')}`,
        seller:        p.seller_details ? p.seller_details.substring(0, 60) : null,
        plot_no:       p.inventory?.[0]?.plot_no || p.inventory?.[0]?.sl_no || null,
        project:       p.inventory?.[0]?.project || null,
        paid_amount:   paid.reduce((s, r) => s + r.amount, 0),
        pending_amount:pending.reduce((s, r) => s + r.amount, 0),
        paid_instalments: paid,
        pending_instalments: pending,
      };
    })
    .filter(r => r.pending_amount > 0);

  const saleRows = sales
    .filter(s => s.installment)
    .map(s => {
      const { paid, pending } = pendingOf(s.installment, salePartialMap[s.id] || {});
      return {
        id:            s.id,
        sale_code:     s.sale_code || `SAL-${String(s.id).padStart(4, '0')}`,
        customer:      s.customer || null,
        plot_no:       s.inventory?.plot_no || s.inventory?.sl_no || null,
        front_area:    s.inventory?.front_area ? Number(s.inventory.front_area) : null,
        back_area:     s.inventory?.back_area  ? Number(s.inventory.back_area)  : null,
        total_area:    s.inventory ? (Number(s.inventory.area || 0) || parseFloat(((Number(s.inventory.front_area || 0)) * (Number(s.inventory.back_area || 0)) / 9).toFixed(2))) : null,
        area_unit:     s.inventory?.area_unit || null,
        project:       s.inventory?.project || null,
        actual_price:  Number(s.actual_price || 0),
        advance:       Number(s.advance_payment || 0),
        paid_amount:   paid.reduce((s, r) => s + r.amount, 0),
        pending_amount:pending.reduce((s, r) => s + r.amount, 0),
        paid_instalments: paid,
        pending_instalments: pending,
      };
    })
    .filter(r => r.pending_amount > 0);

  res.json({
    purchase_pending: purchaseRows,
    purchase_summary: {
      count:         purchaseRows.length,
      total_paid:    purchaseRows.reduce((s, r) => s + r.paid_amount, 0),
      total_pending: purchaseRows.reduce((s, r) => s + r.pending_amount, 0),
    },
    sale_pending: saleRows,
    sale_summary: {
      count:         saleRows.length,
      total_area:    parseFloat(saleRows.reduce((s, r) => s + Number(r.total_area || 0), 0).toFixed(4)),
      total_paid:    saleRows.reduce((s, r) => s + r.paid_amount, 0),
      total_pending: saleRows.reduce((s, r) => s + r.pending_amount, 0),
    },
  });
};

// ── Availability Report ──────────────────────────────────────────────────────
const availabilityReport = async (req, res) => {
  const { purchase_id, project_id, status, created_by_id, facing } = req.query;

  const where = {};
  if (purchase_id)   where.purchase_id   = parseInt(purchase_id);
  if (project_id)    where.project_id    = parseInt(project_id);
  if (created_by_id) where.created_by_id = parseInt(created_by_id);
  if (facing)        where.facing        = { contains: facing };
  if (status === 'FULL_FINAL') {
    where.sales = { some: { status: 'ACTIVE', full_final_completed: true } };
  } else if (status === 'ATTORNEY') {
    where.sales = { some: { status: 'ACTIVE', attorney_completed: true, full_final_completed: false } };
  } else if (status === 'REGISTERED' || status === 'SOLD') {
    // Exclude items whose sale has promoted their display_status to ATTORNEY or FULL_FINAL
    where.status = status;
    where.sales  = { none: { status: 'ACTIVE', OR: [{ attorney_completed: true }, { full_final_completed: true }] } };
  } else if (status) {
    where.status = status;
  }

  const units = await prisma.inventory.findMany({
    where,
    select: {
      id: true,
      sl_no: true,
      plot_no: true,
      type: true,
      area: true,
      front_area: true,
      back_area: true,
      area_unit: true,
      facing: true,
      status: true,
      created_by_id: true,
      created_by_name: true,
      purchase: { select: { id: true, purchase_code: true, plot_no: true, location: true } },
      project:  { select: { id: true, name: true } },
      sales: {
        where:   { status: 'ACTIVE' },
        orderBy: { created_at: 'desc' },
        take: 1,
        select:  { sold_by_name: true, full_final_completed: true, attorney_completed: true, customer: { select: { name: true } } },
      },
    },
    orderBy: [{ purchase_id: 'asc' }, { created_at: 'asc' }],
  });

  const rows = units.map(u => {
    const total_area = Number(u.area || 0) || (Number(u.front_area || 0) + Number(u.back_area || 0));
    const sale = u.sales?.[0] || null;
    const sold_by_name = sale?.sold_by_name || null;
    const customer_name = sale?.customer?.name || null;
    let display_status = u.status;
    if (sale?.full_final_completed) display_status = 'FULL_FINAL';
    else if (sale?.attorney_completed) display_status = 'ATTORNEY';
    return { ...u, total_area: total_area || null, sold_by_name, customer_name, display_status };
  });

  const summary = {
    count:      rows.length,
    available:  rows.filter(u => u.status === 'AVAILABLE').length,
    sold:       rows.filter(u => u.status === 'SOLD').length,
    reserved:   rows.filter(u => u.status === 'RESERVED').length,
    registered: rows.filter(u => u.status === 'REGISTERED').length,
  };

  res.json({ units: rows, summary });
};

// ── Balance Due Report ───────────────────────────────────────────────────────
const balanceDueReport = async (req, res) => {
  const { project_id, due_date_from, due_date_to } = req.query;
  const where = { status: 'ACTIVE' };
  if (project_id) where.inventory = { project: { id: Number(project_id) } };
  // Filter by the sale's own payment_due_date field at DB level
  if (due_date_from || due_date_to) {
    where.payment_due_date = {};
    if (due_date_from) where.payment_due_date.gte = new Date(due_date_from);
    if (due_date_to)   where.payment_due_date.lte = new Date(due_date_to + 'T23:59:59');
  }

  const sales = await prisma.sale.findMany({
    where,
    include: {
      installment: true,
      customer:  { select: { id: true, name: true, phone: true } },
      inventory: { select: { plot_no: true, sl_no: true, area: true, front_area: true, back_area: true, area_unit: true, project: { select: { id: true, name: true } } } },
    },
    orderBy: { created_at: 'asc' },
  });

  const bdSaleIds = sales.map(s => s.id);
  const bdPartials = bdSaleIds.length ? await prisma.installmentPartial.findMany({
    where: { sale_id: { in: bdSaleIds } },
    select: { sale_id: true, installment_no: true, amount: true },
  }) : [];
  const bdPartialMap = {};
  for (const p of bdPartials) {
    if (!bdPartialMap[p.sale_id]) bdPartialMap[p.sale_id] = {};
    bdPartialMap[p.sale_id][p.installment_no] = (bdPartialMap[p.sale_id][p.installment_no] || 0) + Number(p.amount);
  }

  const rows = sales.map(s => {
    let received = 0;
    if (s.booking_in_received && s.booking_amount) received += Number(s.booking_amount);
    if (s.advance_payment) received += Number(s.advance_payment);

    let pending = 0;
    const sp = bdPartialMap[s.id] || {};

    if (s.installment) {
      for (let n = 1; n <= 24; n++) {
        const amount = Number(s.installment[`inst_${n}_amount`] || 0);
        if (!amount) continue;
        if (s.installment[`inst_${n}_paid`]) {
          received += amount;
        } else if (sp[n]) {
          received += sp[n];
          pending  += parseFloat((amount - sp[n]).toFixed(2));
        } else {
          pending += amount;
        }
      }
    }

    const actualPrice = Number(s.actual_price || 0);
    const balance = actualPrice - received;

    return {
      id:            s.id,
      sale_code:     s.sale_code || `SAL-${String(s.id).padStart(4, '0')}`,
      customer:      s.customer || null,
      plot_no:       s.inventory?.plot_no || s.inventory?.sl_no || null,
      total_area:    s.inventory ? (Number(s.inventory.area || 0) || parseFloat(((Number(s.inventory.front_area || 0)) * (Number(s.inventory.back_area || 0)) / 9).toFixed(2)) || null) : null,
      area_unit:     s.inventory?.area_unit || null,
      project:       s.inventory?.project || null,
      actual_price:  actualPrice,
      received,
      pending,
      balance,
      next_due_date: s.payment_due_date || null,
    };
  }).filter(r => r.balance > 0);

  res.json({
    rows,
    summary: {
      count:          rows.length,
      total_area:     parseFloat(rows.reduce((s, r) => s + Number(r.total_area || 0), 0).toFixed(4)),
      total_received: rows.reduce((s, r) => s + r.received, 0),
      total_pending:  rows.reduce((s, r) => s + r.pending, 0),
      total_balance:  rows.reduce((s, r) => s + r.balance, 0),
    },
  });
};

// ── Additional Costs Report ──────────────────────────────────────────────────
const additionalCostsReport = async (req, res) => {
  const { project_id } = req.query;

  const where = { archived: false };
  if (project_id) where.inventory = { project_id: parseInt(project_id) };

  const sales = await prisma.sale.findMany({
    where,
    select: {
      id: true, sale_code: true,
      registration_charges: true, registration_paid: true, registration_details: true,
      intkaal_charges: true, intkaal_paid: true, intkaal_details: true,
      water_connection_charges: true, water_connection_paid: true, water_connection_details: true,
      electricity_meter_charges: true, electricity_meter_paid: true, electricity_meter_details: true,
      customer:  { select: { id: true, name: true } },
      inventory: { select: { plot_no: true, sl_no: true, project: { select: { id: true, name: true } } } },
    },
    orderBy: { created_at: 'desc' },
  });

  const rows = sales
    .map(s => {
      const reg_charged  = Number(s.registration_charges       || 0);
      const reg_paid     = Number(s.registration_paid          || 0);
      const int_charged  = Number(s.intkaal_charges            || 0);
      const int_paid     = Number(s.intkaal_paid               || 0);
      const wat_charged  = Number(s.water_connection_charges   || 0);
      const wat_paid     = Number(s.water_connection_paid      || 0);
      const elec_charged = Number(s.electricity_meter_charges  || 0);
      const elec_paid    = Number(s.electricity_meter_paid     || 0);

      const total_charged = reg_charged + int_charged + wat_charged + elec_charged;
      const total_paid    = reg_paid    + int_paid    + wat_paid    + elec_paid;

      return {
        id:        s.id,
        sale_code: s.sale_code || `SAL-${String(s.id).padStart(4, '0')}`,
        customer:  s.customer  || null,
        project:   s.inventory?.project || null,
        plot_no:   s.inventory?.plot_no || s.inventory?.sl_no || null,
        registration:  { charged: reg_charged,  paid: reg_paid,  pl: parseFloat((reg_charged  - reg_paid).toFixed(2)),  details: s.registration_details       || null },
        intkaal:       { charged: int_charged,  paid: int_paid,  pl: parseFloat((int_charged  - int_paid).toFixed(2)),  details: s.intkaal_details             || null },
        water:         { charged: wat_charged,  paid: wat_paid,  pl: parseFloat((wat_charged  - wat_paid).toFixed(2)),  details: s.water_connection_details    || null },
        electricity:   { charged: elec_charged, paid: elec_paid, pl: parseFloat((elec_charged - elec_paid).toFixed(2)), details: s.electricity_meter_details   || null },
        total_charged,
        total_paid,
        profit_loss: parseFloat((total_charged - total_paid).toFixed(2)),
      };
    })
    .filter(r => r.total_charged > 0 || r.total_paid > 0);

  const sum = (key) => rows.reduce((s, r) => s + r[key], 0);
  const typeSum = (type, key) => rows.reduce((s, r) => s + r[type][key], 0);

  res.json({
    rows,
    summary: {
      count:       rows.length,
      total_charged: parseFloat(sum('total_charged').toFixed(2)),
      total_paid:    parseFloat(sum('total_paid').toFixed(2)),
      profit_loss:   parseFloat(sum('profit_loss').toFixed(2)),
      by_type: {
        registration:  { charged: parseFloat(typeSum('registration', 'charged').toFixed(2)), paid: parseFloat(typeSum('registration', 'paid').toFixed(2)), pl: parseFloat(typeSum('registration', 'pl').toFixed(2)) },
        intkaal:       { charged: parseFloat(typeSum('intkaal',      'charged').toFixed(2)), paid: parseFloat(typeSum('intkaal',      'paid').toFixed(2)), pl: parseFloat(typeSum('intkaal',      'pl').toFixed(2)) },
        water:         { charged: parseFloat(typeSum('water',        'charged').toFixed(2)), paid: parseFloat(typeSum('water',        'paid').toFixed(2)), pl: parseFloat(typeSum('water',        'pl').toFixed(2)) },
        electricity:   { charged: parseFloat(typeSum('electricity',  'charged').toFixed(2)), paid: parseFloat(typeSum('electricity',  'paid').toFixed(2)), pl: parseFloat(typeSum('electricity',  'pl').toFixed(2)) },
      },
    },
  });
};

// ── Customer Booking Income Report ────────────────────────────────────────────
const bookingIncomeReport = async (req, res) => {
  const { project_id, date_from, date_to } = req.query;

  const where = { status: 'REFUNDED' };
  if (date_from || date_to) {
    where.booking_date = {};
    if (date_from) where.booking_date.gte = new Date(date_from);
    if (date_to)   where.booking_date.lte = new Date(date_to + 'T23:59:59.999');
  }
  if (project_id) where.sale = { inventory: { project_id: parseInt(project_id) } };

  const bookings = await prisma.saleBooking.findMany({
    where,
    select: {
      id: true, booking_amount: true, booking_date: true,
      refund_amount: true, income_amount: true, status: true, notes: true,
      sale: {
        select: {
          id: true, sale_code: true,
          inventory: { select: { plot_no: true, sl_no: true, project: { select: { id: true, name: true } } } },
        },
      },
      customer: { select: { id: true, name: true } },
    },
    orderBy: { created_at: 'desc' },
  });

  const rows = bookings.map(b => {
    const booking_amount = Number(b.booking_amount || 0);
    const refund_amount  = Number(b.refund_amount  || 0);
    const income_amount  = b.income_amount != null ? Number(b.income_amount) : parseFloat((booking_amount - refund_amount).toFixed(2));
    return {
      id:             b.id,
      sale_id:        b.sale?.id,
      sale_code:      b.sale?.sale_code || `SAL-${String(b.sale?.id || 0).padStart(5, '0')}`,
      plot_no:        b.sale?.inventory?.plot_no || b.sale?.inventory?.sl_no || null,
      project:        b.sale?.inventory?.project || null,
      customer:       b.customer || null,
      booking_date:   b.booking_date,
      booking_amount,
      refund_amount,
      income_amount,
      status:         b.status,
      notes:          b.notes || null,
    };
  });

  res.json({
    rows,
    summary: {
      count:          rows.length,
      total_booking:  parseFloat(rows.reduce((s, r) => s + r.booking_amount, 0).toFixed(2)),
      total_refunded: parseFloat(rows.reduce((s, r) => s + r.refund_amount,  0).toFixed(2)),
      total_income:   parseFloat(rows.reduce((s, r) => s + r.income_amount,  0).toFixed(2)),
    },
  });
};

// ── Other Financials Report ───────────────────────────────────────────────────
const otherFinancialsReport = async (req, res) => {
  const { project_id, plot_no } = req.query;

  // ── Sales section ──
  const saleWhere = { archived: false };
  if (project_id) saleWhere.inventory = { project_id: parseInt(project_id) };

  const salesRaw = await prisma.sale.findMany({
    where: saleWhere,
    select: {
      id: true, sale_code: true,
      discount: true, brokerage: true, incentive: true, extra_income: true,
      customer:  { select: { id: true, name: true } },
      inventory: { select: { plot_no: true, sl_no: true, project: { select: { id: true, name: true } } } },
    },
    orderBy: { created_at: 'desc' },
  });

  const saleRows = salesRaw
    .map(s => ({
      id:           s.id,
      sale_code:    s.sale_code || `SAL-${String(s.id).padStart(5, '0')}`,
      customer:     s.customer  || null,
      project:      s.inventory?.project || null,
      plot_no:      s.inventory?.plot_no || s.inventory?.sl_no || null,
      discount:     Number(s.discount     || 0),
      brokerage:    Number(s.brokerage    || 0),
      incentive:    Number(s.incentive    || 0),
      extra_income: Number(s.extra_income || 0),
    }))
    .filter(r => r.discount > 0 || r.brokerage > 0 || r.incentive > 0 || r.extra_income > 0);

  // ── Purchases section ──
  const purWhere = {};
  if (plot_no) purWhere.plot_no = { contains: plot_no };

  const purchasesRaw = await prisma.purchase.findMany({
    where: purWhere,
    select: {
      id: true, purchase_code: true, plot_no: true, location: true,
      brokerage: true, extra_expenses: true, registration_charges: true, extra_income: true,
    },
    orderBy: { created_at: 'desc' },
  });

  const purchaseRows = purchasesRaw
    .map(p => ({
      id:                   p.id,
      purchase_code:        p.purchase_code || `PUR-${String(p.id).padStart(5, '0')}`,
      plot_no:              p.plot_no   || null,
      location:             p.location  || null,
      brokerage:            Number(p.brokerage             || 0),
      extra_expenses:       Number(p.extra_expenses        || 0),
      registration_charges: Number(p.registration_charges  || 0),
      extra_income:         Number(p.extra_income          || 0),
    }))
    .filter(r => r.brokerage > 0 || r.extra_expenses > 0 || r.registration_charges > 0 || r.extra_income > 0);

  const saleSum  = (key) => parseFloat(saleRows.reduce((s, r)     => s + r[key], 0).toFixed(2));
  const purSum   = (key) => parseFloat(purchaseRows.reduce((s, r) => s + r[key], 0).toFixed(2));

  res.json({
    sales: {
      rows: saleRows,
      summary: {
        count:              saleRows.length,
        total_discount:     saleSum('discount'),
        total_brokerage:    saleSum('brokerage'),
        total_incentive:    saleSum('incentive'),
        total_extra_income: saleSum('extra_income'),
      },
    },
    purchases: {
      rows: purchaseRows,
      summary: {
        count:                    purchaseRows.length,
        total_brokerage:          purSum('brokerage'),
        total_extra_expenses:     purSum('extra_expenses'),
        total_registration_charges: purSum('registration_charges'),
        total_extra_income:       purSum('extra_income'),
      },
    },
  });
};

module.exports = { salesReport, inventoryReport, purchaseReport, brokerReport, instalmentsReport, availabilityReport, balanceDueReport, additionalCostsReport, bookingIncomeReport, otherFinancialsReport };
