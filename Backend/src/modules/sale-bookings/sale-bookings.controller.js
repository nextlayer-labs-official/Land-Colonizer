const prisma = require('../../lib/prisma');
const { LINE_COLS, ADVANCE_COLS, readSplit, checkSplit, sent } = require('../../lib/paymentSplit');

// Bank / Cash / Adjustment split (NLL-106): required whenever an amount is entered, must add up to it
function splitFor(body, cols, amount, what) {
  const { data, error } = readSplit(body, cols);
  if (error) return { error };
  const err = checkSplit(amount, data, cols, { required: true, what });
  return err ? { error: err } : { data };
}

const CUSTOMER_SELECT = { id: true, customer_code: true, name: true, phone: true };

async function getBookings(req, res) {
  const sale_id = Number(req.params.sale_id);
  const bookings = await prisma.saleBooking.findMany({
    where: { sale_id },
    include: { customer: { select: CUSTOMER_SELECT } },
    orderBy: { created_at: 'asc' },
  });
  res.json(bookings);
}

async function createBooking(req, res) {
  const sale_id = Number(req.params.sale_id);
  const { customer_id, booking_amount, booking_date, notes } = req.body;
  const amount = booking_amount != null && booking_amount !== '' ? parseFloat(booking_amount) : 0;
  const split = splitFor(req.body, LINE_COLS, amount, 'the booking amount');
  if (split.error) return res.status(400).json({ message: split.error });
  const booking = await prisma.saleBooking.create({
    data: {
      ...split.data,
      sale_id,
      customer_id:    customer_id ? Number(customer_id) : null,
      booking_amount: booking_amount != null && booking_amount !== '' ? parseFloat(booking_amount) : null,
      booking_date:   booking_date ? new Date(booking_date) : null,
      notes:          notes || null,
      status: 'PENDING',
    },
    include: { customer: { select: CUSTOMER_SELECT } },
  });
  res.status(201).json(booking);
}

async function updateBooking(req, res) {
  const id      = Number(req.params.id);
  const sale_id = Number(req.params.sale_id);
  const { customer_id, booking_amount, booking_date, notes, refund_amount, income_amount, status } = req.body;
  const num = (v) => (v != null && v !== '' ? parseFloat(v) : null);
  const ALLOWED_STATUS = ['PENDING', 'REFUNDED'];
  const data = {
    ...(customer_id    !== undefined ? { customer_id: customer_id ? Number(customer_id) : null } : {}),
    ...(booking_amount !== undefined ? { booking_amount: num(booking_amount) } : {}),
    ...(booking_date   !== undefined ? { booking_date: booking_date ? new Date(booking_date) : null } : {}),
    ...(notes          !== undefined ? { notes: notes || null } : {}),
    ...(refund_amount  !== undefined ? { refund_amount: num(refund_amount) } : {}),
    ...(income_amount  !== undefined ? { income_amount: num(income_amount) } : {}),
    ...(status && ALLOWED_STATUS.includes(status) ? { status } : {}),
  };

  const existing = await prisma.saleBooking.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ message: 'Booking not found' });
  // Split needed when it is sent, or when the amount changes (an untouched old booking can stay as it is)
  const newAmt = booking_amount !== undefined ? (num(booking_amount) || 0) : Number(existing.booking_amount || 0);
  const amtChanged = booking_amount !== undefined && Math.abs(newAmt - Number(existing.booking_amount || 0)) > 0.001;
  if (sent(req.body, LINE_COLS) || amtChanged) {
    const split = splitFor(req.body, LINE_COLS, newAmt, 'the booking amount');
    if (split.error) return res.status(400).json({ message: split.error });
    Object.assign(data, split.data);
  }
  const booking  = await prisma.saleBooking.update({
    where: { id },
    data,
    include: { customer: { select: CUSTOMER_SELECT } },
  });

  // Keep sale's booking_amount in sync when a confirmed booking's amount changes
  if (existing?.status === 'CONFIRMED' && booking_amount !== undefined && sale_id) {
    const newAmt = num(booking_amount);
    if (newAmt !== null) {
      await prisma.sale.update({ where: { id: sale_id }, data: { booking_amount: newAmt } });
    }
  }

  res.json(booking);
}

async function deleteBooking(req, res) {
  const id = Number(req.params.id);
  await prisma.saleBooking.delete({ where: { id } });
  res.json({ message: 'Deleted' });
}

async function confirmBooking(req, res) {
  const sale_id         = Number(req.params.sale_id);
  const id              = Number(req.params.id);
  const advance_payment      = req.body.advance_payment != null && req.body.advance_payment !== ''
    ? parseFloat(req.body.advance_payment)
    : null;
  const booking_in_received  = req.body.booking_in_received === false || req.body.booking_in_received === 'false' ? false : true;
  const advance_payment_date    = req.body.advance_payment_date ? new Date(req.body.advance_payment_date) : null;
  const advance_payment_details = req.body.advance_payment_details ? String(req.body.advance_payment_details).trim() : null;

  const booking = await prisma.saleBooking.findUnique({ where: { id } });
  if (!booking || booking.sale_id !== sale_id)
    return res.status(404).json({ message: 'Booking not found' });
  const advSplit = splitFor(req.body, ADVANCE_COLS, advance_payment || 0, 'the advance amount');
  if (advSplit.error) return res.status(400).json({ message: advSplit.error });

  const currentSale    = await prisma.sale.findUnique({ where: { id: sale_id }, select: { actual_price: true } });
  const actualPrice    = currentSale?.actual_price != null ? parseFloat(currentSale.actual_price) : null;
  const computedBalance = actualPrice != null ? parseFloat((actualPrice - (advance_payment || 0)).toFixed(2)) : null;

  const saleUpdate = {
    sale_confirmed:      true,
    booking_in_received,
    ...(booking.customer_id       ? { customer_id:    booking.customer_id }    : {}),
    ...(booking.booking_amount    ? { booking_amount: booking.booking_amount } : {}),
    ...(advance_payment    != null ? { advance_payment }                        : {}),
    ...(computedBalance    != null ? { balance_amount: computedBalance }        : {}),
    ...(advance_payment_date      ? { advance_payment_date }                    : {}),
    ...(advance_payment_details   ? { advance_payment_details }                 : {}),
    ...advSplit.data,
  };

  // Find other pending bookings so we can default them to refund=0 (full income)
  const otherPending = await prisma.saleBooking.findMany({
    where: { sale_id, id: { not: id }, status: 'PENDING' },
    select: { id: true, booking_amount: true },
  });

  await prisma.$transaction([
    prisma.saleBooking.update({ where: { id }, data: { status: 'CONFIRMED' } }),
    prisma.sale.update({ where: { id: sale_id }, data: saleUpdate }),
    ...otherPending.map(b => prisma.saleBooking.update({
      where: { id: b.id },
      data: {
        refund_amount: 0,
        income_amount: b.booking_amount != null ? parseFloat(String(b.booking_amount)) : 0,
      },
    })),
  ]);

  // Return full updated sale
  const sale = await prisma.sale.findUnique({
    where: { id: sale_id },
    include: {
      inventory: { select: { id: true, inventory_code: true, type: true, plot_no: true, sl_no: true, location: true,
        front_area: true, front_area_details: true, back_area: true, back_area_details: true,
        area: true, area_unit: true, rate: true, status: true } },
      customer:  { select: { id: true, customer_code: true, name: true, phone: true, email: true } },
      broker:    { select: { id: true, broker_code: true, name: true, phone: true } },
      installment: true,
      bookings: { include: { customer: { select: CUSTOMER_SELECT } }, orderBy: { created_at: 'asc' } },
    },
  });
  res.json(sale);
}

module.exports = { getBookings, createBooking, updateBooking, deleteBooking, confirmBooking };
