const prisma = require('./prisma');

// NLL-106 — Bank / Cash / Adjustment split recorded with each payment (advance, booking,
// instalment part payment, instalment marked paid). The parts add up to the payment.
// 0 in all three = not classified (payments entered before this existed).

const MODES = [
  { key: 'bank',       label: 'Bank',       mode: 'BANK' },
  { key: 'cash',       label: 'Cash',       mode: 'CASH' },
  { key: 'adjustment', label: 'Adjustment', mode: 'ADJUSTMENT' },
];
// Column names per place: partials and bookings use bank_amount…, the sale / purchase advance uses advance_bank…
const LINE_COLS    = { bank: 'bank_amount',  cash: 'cash_amount',  adjustment: 'adjustment_amount' };
const ADVANCE_COLS = { bank: 'advance_bank', cash: 'advance_cash', adjustment: 'advance_adjustment' };

const round2 = (n) => parseFloat(Number(n || 0).toFixed(2));
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// Is any split column in the request body?
const sent = (body, cols) => Object.values(cols).some(c => body?.[c] !== undefined);

// Read the split from a request body → { data: { col: number } } or { error }
function readSplit(body, cols) {
  const data = {};
  for (const m of MODES) {
    const raw = body?.[cols[m.key]];
    const v = raw === undefined || raw === null || raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(v) || v < 0) return { error: `${m.label} amount must be 0 or more` };
    data[cols[m.key]] = round2(v);
  }
  return { data };
}

const splitSum = (row, cols) => round2(MODES.reduce((s, m) => s + Number(row?.[cols[m.key]] || 0), 0));

// Check a split against its payment amount.
// required: at least one of Bank / Cash / Adjustment must be used (new or changed payments).
// A split that is filled in must always add up to the amount.
function checkSplit(amount, data, cols, { required, what = 'the payment' } = {}) {
  const amt = round2(amount);
  const sum = splitSum(data, cols);
  if (amt <= 0) return sum > 0 ? `Bank / Cash / Adjustment can't be set without an amount for ${what}` : null;
  if (sum === 0) return required ? `Tick Bank, Cash or Adjustment for ${what}` : null;
  if (Math.abs(sum - amt) > 0.01) return `Bank + Cash + Adjustment (${inr(sum)}) must add up to ${what} (${inr(amt)})`;
  return null;
}

// Short text for the audit log, e.g. "Bank ₹60,000 + Cash ₹40,000"
function describe(row, cols) {
  const parts = MODES.filter(m => Number(row?.[cols[m.key]] || 0) > 0).map(m => `${m.label} ${inr(row[cols[m.key]])}`);
  return parts.length ? parts.join(' + ') : 'not classified';
}

function add(totals, row, cols) {
  for (const m of MODES) totals[m.key] = round2(totals[m.key] + Number(row?.[cols[m.key]] || 0));
}
const zero = () => ({ bank: 0, cash: 0, adjustment: 0 });

// Roll-up of everything received (sale) / paid (purchase), by Bank / Cash / Adjustment.
// Also reports how much of the money received has no split yet (entered before NLL-106).
async function splitTotals(kind, id) {
  const isSale = kind === 'sale';
  const owner = isSale
    ? await prisma.sale.findUnique({ where: { id }, select: {
        advance_payment: true, advance_bank: true, advance_cash: true, advance_adjustment: true,
        booking_amount: true, booking_in_received: true,
        bookings: { where: { status: 'CONFIRMED' }, select: { booking_amount: true, bank_amount: true, cash_amount: true, adjustment_amount: true } },
        installment: true, installmentPartials: true, instalmentModes: true } })
    : await prisma.purchase.findUnique({ where: { id }, select: {
        advance_paid: true, advance_bank: true, advance_cash: true, advance_adjustment: true,
        purchaseInstallment: true, instalmentPartials: true, instalmentModes: true } });
  if (!owner) return null;

  const totals = zero();
  const parts = { advance: zero(), booking: zero(), instalments: zero() };
  let received = 0;

  // Advance
  add(parts.advance, owner, ADVANCE_COLS);
  received += Number((isSale ? owner.advance_payment : owner.advance_paid) || 0);

  // Booking (sale only, when it is counted as received)
  if (isSale && owner.booking_in_received !== false) {
    const b = owner.bookings[0];
    if (b) add(parts.booking, b, LINE_COLS);
    received += Number(owner.booking_amount || 0);
  }

  // Instalments: part payments + instalments marked paid (their split is in instalment_modes)
  const inst = isSale ? owner.installment : owner.purchaseInstallment;
  const partials = isSale ? owner.installmentPartials : owner.instalmentPartials;
  for (const p of partials) add(parts.instalments, p, LINE_COLS);
  for (const r of owner.instalmentModes) {
    const m = MODES.find(x => x.mode === r.mode);
    if (m && r.checked) parts.instalments[m.key] = round2(parts.instalments[m.key] + Number(r.amount || 0));
  }
  if (inst) {
    const partTotal = {};
    for (const p of partials) partTotal[p.installment_no] = (partTotal[p.installment_no] || 0) + Number(p.amount);
    for (let n = 1; n <= 24; n++) {
      const amt = Number(inst[`inst_${n}_amount`] || 0);
      if (!amt) continue;
      // same rule as the instalment "Total Paid": marked paid counts in full, otherwise its part payments
      received += inst[`inst_${n}_paid`] ? amt : (partTotal[n] || 0);
    }
  }

  for (const k of Object.keys(parts)) add(totals, parts[k], { bank: 'bank', cash: 'cash', adjustment: 'adjustment' });
  received = round2(received);
  const classified = round2(totals.bank + totals.cash + totals.adjustment);
  return { totals, parts, received, classified, unclassified: round2(Math.max(0, received - classified)) };
}

module.exports = { MODES, LINE_COLS, ADVANCE_COLS, readSplit, checkSplit, splitSum, describe, sent, splitTotals, round2 };
