const prisma = require('../../lib/prisma');
const { syncInventoryStatus } = require('../inventory/inventory.controller');
const { computeTotalPaid } = require('../installments/installments.controller');
const { auditLog, diff } = require('../../lib/audit');

const SALE_TYPES        = ['PLOT', 'SHOP', 'LAND', 'FLAT', 'PLOT_WIRE', 'SHOP_WIRE', 'SCO', 'HOUSE'];
const POSSESSION_STATES = ['PENDING', 'SYMBOLIC', 'PHYSICAL'];

const { ADVANCE_COLS, readSplit, checkSplit, splitSum, sent } = require('../../lib/paymentSplit');

// Bank / Cash / Adjustment split of the advance (NLL-106). Only sent fields are written, so a save
// that doesn't send them never wipes a split. Required when the advance is new or changed;
// an untouched advance from before stays as it is.
function advanceSplit(body, amount, prevAmount, isNew) {
  if (!sent(body, ADVANCE_COLS) && !isNew && Math.abs(Number(amount || 0) - Number(prevAmount || 0)) < 0.001) return {};
  const { data, error } = readSplit(body, ADVANCE_COLS);
  if (error) return { error };
  const changed = isNew || Math.abs(Number(amount || 0) - Number(prevAmount || 0)) >= 0.001 || splitSum(data, ADVANCE_COLS) > 0;
  const err = checkSplit(amount, data, ADVANCE_COLS, { required: changed, what: 'the advance amount' });
  return err ? { error: err } : { data };
}

function computeFields(d) {
  const fa = Number(d.front_area  || 0);
  const ba = Number(d.back_area   || 0);
  const pr = Number(d.plot_rate   || 0);
  const sr = Number(d.selling_rate || 0);
  const ap = Number(d.advance_payment || 0);
  const bk = Number(d.booking_amount  || 0);

  const total_area    = fa > 0 && ba > 0 ? parseFloat((fa * (ba / 9)).toFixed(4)) : null;
  const total_value   = total_area && pr > 0 ? parseFloat((total_area * pr).toFixed(2)) : null;
  const actual_price  = total_area && sr > 0 ? parseFloat((total_area * sr).toFixed(2)) : null;
  const balance_amount = actual_price != null ? parseFloat((actual_price - ap).toFixed(2)) : null;
  const rawNet = bk + ap +
    Number(d.registration_charges      || 0) +
    Number(d.intkaal_charges            || 0) +
    Number(d.water_connection_charges   || 0) +
    Number(d.electricity_meter_charges  || 0);
  const net_amount = rawNet > 0 ? parseFloat(rawNet.toFixed(2)) : null;

  return { total_area, total_value, actual_price, balance_amount, net_amount };
}

function sanitize(body) {
  const num = (v) => (v !== undefined && v !== '' && v !== null ? parseFloat(v) : null);
  const str = (v) => (v !== undefined && v !== '' && v !== null ? String(v).trim() : null);
  const int = (v) => (v !== undefined && v !== '' && v !== null ? parseInt(v, 10) : null);
  const dt  = (v) => (v ? new Date(v) : null);

  const d = {
    inventory_id:              int(body.inventory_id),
    customer_id:               int(body.customer_id),
    broker_id:                 int(body.broker_id),
    sale_date:                 dt(body.sale_date),
    type:                      SALE_TYPES.includes(body.type) ? body.type : null,
    sl_no:                     str(body.sl_no),
    details:                   str(body.details),
    broker_name:               str(body.broker_name),
    broker_details:            str(body.broker_details),
    front_area:                num(body.front_area),
    front_area_details:        str(body.front_area_details),
    back_area:                 num(body.back_area),
    back_area_details:         str(body.back_area_details),
    total_area_details:        str(body.total_area_details),
    plot_rate:                 num(body.plot_rate),
    selling_rate:              num(body.selling_rate),
    booking_amount:            num(body.booking_amount),
    booking_details:           str(body.booking_details),
    advance_payment:           num(body.advance_payment),
    advance_payment_details:   str(body.advance_payment_details),
    balance_amount_details:    str(body.balance_amount_details),
    registration_charges:      num(body.registration_charges),
    registration_paid:         num(body.registration_paid),
    registration_details:      str(body.registration_details),
    intkaal_charges:           num(body.intkaal_charges),
    intkaal_paid:              num(body.intkaal_paid),
    intkaal_details:           str(body.intkaal_details),
    water_connection_charges:  num(body.water_connection_charges),
    water_connection_paid:     num(body.water_connection_paid),
    water_connection_details:  str(body.water_connection_details),
    electricity_meter_charges: num(body.electricity_meter_charges),
    electricity_meter_paid:    num(body.electricity_meter_paid),
    electricity_meter_details: str(body.electricity_meter_details),
    payment_due_date:          dt(body.payment_due_date),
    payment_due_details:       str(body.payment_due_details),
    registration_area:         num(body.registration_area),
    discount:                  num(body.discount),
    discount_details:          str(body.discount_details),
    brokerage:                 num(body.brokerage),
    brokerage_details:         str(body.brokerage_details),
    incentive:                 num(body.incentive),
    incentive_details:         str(body.incentive_details),
    extra_income:              num(body.extra_income),
    extra_income_details:      str(body.extra_income_details),
    intkaal_number:            str(body.intkaal_number),
    date_of_registration:      dt(body.date_of_registration),
    vasika:                    str(body.vasika),
    possession:                POSSESSION_STATES.includes(body.possession) ? body.possession : 'PENDING',
    possession_detail:         str(body.possession_detail),
    other_details:             str(body.other_details),
    status:                    body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    sale_confirmed:            body.sale_confirmed === true || body.sale_confirmed === 'true' || false,
    booking_in_received:       body.booking_in_received === false || body.booking_in_received === 'false' ? false : true,
    registration_completed:    body.registration_completed === true || body.registration_completed === 'true' || false,
    attorney_completed:        body.attorney_completed     === true || body.attorney_completed     === 'true' || false,
    full_final_completed:      body.full_final_completed   === true || body.full_final_completed   === 'true' || false,
    sold_by_id:                int(body.sold_by_id),
    sold_by_name:              str(body.sold_by_name),
  };

  return { ...d, ...computeFields(d) };
}

const INCLUDE = {
  inventory: { select: { id: true, inventory_code: true, type: true, plot_no: true, sl_no: true, location: true,
    front_area: true, front_area_details: true, back_area: true, back_area_details: true,
    area: true, area_unit: true, facing: true, rate: true, status: true,
    project: { select: { id: true, project_code: true, name: true } } } },
  customer:  { select: { id: true, customer_code: true, name: true, phone: true, email: true } },
  broker:    { select: { id: true, broker_code: true, name: true, phone: true } },
  installment: true,
  bookings: {
    include: { customer: { select: { id: true, customer_code: true, name: true, phone: true } } },
    orderBy: { created_at: 'asc' },
  },
};

async function getSales(req, res) {
  const { page = 1, limit = 15, search = '', status = '', customer_id = '', project_id = '', type = '', archived = 'false' } = req.query;
  const skip = (Number(page) - 1) * Number(limit);

  const where = {
    AND: [
      { archived: archived === 'true' },
      search ? {
        OR: [
          { sale_code: { contains: search } },
          { customer: { name:          { contains: search } } },
          { customer: { customer_code: { contains: search } } },
          { broker:   { name:          { contains: search } } },
          { inventory: { inventory_code: { contains: search } } },
          { inventory: { plot_no:         { contains: search } } },
        ],
      } : {},
      status      ? { status }                                               : {},
      customer_id ? { customer_id: Number(customer_id) }                    : {},
      project_id  ? { inventory: { project_id: Number(project_id) } }       : {},
      type        ? { type }                                                 : {},
    ],
  };

  const [rows, total] = await Promise.all([
    prisma.sale.findMany({
      where, orderBy: { created_at: 'desc' }, skip, take: Number(limit),
      include: { ...INCLUDE, installmentPartials: { select: { installment_no: true, amount: true } } },
    }),
    prisma.sale.count({ where }),
  ]);

  // Instalment Total Paid as on the sale's Installments tab: fully paid instalments plus partial payments
  const sales = rows.map(({ installmentPartials, ...s }) => {
    const partialsByN = {};
    for (const p of installmentPartials) {
      const t = (partialsByN[p.installment_no]?.total || 0) + Number(p.amount || 0);
      partialsByN[p.installment_no] = { total: t };
    }
    return { ...s, inst_total_paid: s.installment ? computeTotalPaid(s.installment, partialsByN) : 0 };
  });

  res.json({ sales, total, page: Number(page), limit: Number(limit) });
}

async function getSaleById(req, res) {
  const s = await prisma.sale.findUnique({ where: { id: Number(req.params.id) }, include: INCLUDE });
  if (!s) return res.status(404).json({ message: 'Not found' });
  res.json(s);
}

async function createSale(req, res) {
  const data = sanitize(req.body);
  const adv = advanceSplit(req.body, data.advance_payment, 0, true);
  if (adv.error) return res.status(400).json({ message: adv.error });
  Object.assign(data, adv.data);
  if (!data.sold_by_id) {
    data.sold_by_id   = req.user?.id   ?? null;
    data.sold_by_name = req.user?.name ?? null;
  }
  const s = await prisma.sale.create({
    data: { ...data, created_by_id: req.user?.id ?? null, created_by_name: req.user?.name ?? null },
  });
  const settings = await prisma.companySettings.findFirst();
  const prefix   = settings?.sale_prefix || 'SAL';
  const updated  = await prisma.sale.update({
    where:   { id: s.id },
    data:    { sale_code: `${prefix}-${String(s.id).padStart(4, '0')}` },
    include: INCLUDE,
  });
  if (data.inventory_id) syncInventoryStatus(data.inventory_id);
  auditLog({ req, action: 'CREATE', entity: 'sale', entityId: updated.id, entityCode: updated.sale_code });
  res.status(201).json(updated);
}

async function updateSale(req, res) {
  const id   = Number(req.params.id);
  const prev = await prisma.sale.findUnique({ where: { id } });
  const data = sanitize(req.body);
  const adv = advanceSplit(req.body, data.advance_payment, prev?.advance_payment, false);
  if (adv.error) return res.status(400).json({ message: adv.error });
  Object.assign(data, adv.data);
  // Charges recorded as payment lines always come from their lines, not the form
  const lineTotals = await require('../charges/charges.controller').makeCharges('sale').chargeTotals(id);
  if (Object.keys(lineTotals).length) Object.assign(data, lineTotals, { net_amount: computeFields({ ...data, ...lineTotals }).net_amount });
  const s = await prisma.sale.update({ where: { id }, data, include: INCLUDE });
  if (s.inventory_id) syncInventoryStatus(s.inventory_id);
  auditLog({ req, action: 'UPDATE', entity: 'sale', entityId: s.id, entityCode: s.sale_code, changes: diff(prev, s) });
  res.json(s);
}

async function archiveSale(req, res) {
  const id = Number(req.params.id);
  const s  = await prisma.sale.findUnique({ where: { id } });
  await prisma.sale.update({ where: { id }, data: { archived: true } });
  if (s?.inventory_id) syncInventoryStatus(s.inventory_id);
  auditLog({ req, action: 'ARCHIVE', entity: 'sale', entityId: id, entityCode: s?.sale_code });
  res.json({ message: 'Archived' });
}

async function unarchiveSale(req, res) {
  const id = Number(req.params.id);
  const s  = await prisma.sale.findUnique({ where: { id } });
  await prisma.sale.update({ where: { id }, data: { archived: false } });
  if (s?.inventory_id) syncInventoryStatus(s.inventory_id);
  auditLog({ req, action: 'UNARCHIVE', entity: 'sale', entityId: id, entityCode: s?.sale_code });
  res.json({ message: 'Unarchived' });
}

async function deleteSale(req, res) {
  const id = Number(req.params.id);
  const s  = await prisma.sale.findUnique({ where: { id } });
  await prisma.sale.delete({ where: { id } });
  if (s?.inventory_id) syncInventoryStatus(s.inventory_id);
  auditLog({ req, action: 'DELETE', entity: 'sale', entityId: id, entityCode: s?.sale_code });
  res.json({ message: 'Deleted' });
}

async function updateAdvancePayment(req, res) {
  const id  = Number(req.params.id);
  const num = (v) => (v !== undefined && v !== '' && v !== null ? parseFloat(v) : null);

  const advance_payment         = num(req.body.advance_payment);
  const advance_payment_date    = req.body.advance_payment_date ? new Date(req.body.advance_payment_date) : null;
  const advance_payment_details = req.body.advance_payment_details ? String(req.body.advance_payment_details).trim() : null;

  const current = await prisma.sale.findUnique({ where: { id }, select: { actual_price: true, advance_payment: true } });
  const adv = advanceSplit(req.body, advance_payment, current?.advance_payment, false);
  if (adv.error) return res.status(400).json({ message: adv.error });
  const actualPrice = current?.actual_price != null ? parseFloat(current.actual_price) : null;
  const balance_amount = actualPrice != null && advance_payment != null
    ? parseFloat((actualPrice - advance_payment).toFixed(2))
    : null;

  const data = {
    advance_payment,
    advance_payment_date,
    advance_payment_details,
    ...(balance_amount != null ? { balance_amount } : {}),
    ...adv.data,
  };

  const s = await prisma.sale.update({ where: { id }, data });
  res.json(s);
}

module.exports = { getSales, getSaleById, createSale, updateSale, archiveSale, unarchiveSale, deleteSale, updateAdvancePayment, computeFields };
