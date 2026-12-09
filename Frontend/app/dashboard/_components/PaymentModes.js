'use client';

// NLL-106 — Bank / Cash / Adjustment, chosen when the money is entered (booking, advance,
// instalment part payment, instalment ticked Paid) and rolled up into totals on the sale /
// purchase page. Shared by the sale and purchase pages.

export const MODES = [
  { key: 'BANK',       split: 'bank',       label: 'Bank' },
  { key: 'CASH',       split: 'cash',       label: 'Cash' },
  { key: 'ADJUSTMENT', split: 'adjustment', label: 'Adjustment' },
];
// Column names on the server: part payments and bookings, and the sale / purchase advance
export const LINE_COLS    = { bank: 'bank_amount',  cash: 'cash_amount',  adjustment: 'adjustment_amount' };
export const ADVANCE_COLS = { bank: 'advance_bank', cash: 'advance_cash', adjustment: 'advance_adjustment' };

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// ── Split state used by the pickers: { on: { bank, cash, adjustment }, amt: { bank, cash, adjustment } } ──
export const emptySplit = () => ({ on: { bank: false, cash: false, adjustment: false }, amt: { bank: '', cash: '', adjustment: '' } });

// From a saved row, e.g. splitFromRow(partial, LINE_COLS) or splitFromRow(sale, ADVANCE_COLS)
export function splitFromRow(row, cols) {
  const s = emptySplit();
  for (const m of MODES) {
    const v = Number(row?.[cols[m.split]] || 0);
    if (v > 0) { s.on[m.split] = true; s.amt[m.split] = String(v); }
  }
  return s;
}
// From the per-instalment rows of /modes (byN[n])
export function splitFromModes(value) {
  const s = emptySplit();
  for (const m of MODES) {
    const r = value?.[m.key];
    if (r?.checked && Number(r.amount) > 0) { s.on[m.split] = true; s.amt[m.split] = String(Number(r.amount)); }
  }
  return s;
}

const ticked = (split) => MODES.filter(m => split?.on?.[m.split]);

// Amounts per mode. With one box ticked the whole amount goes there.
export function splitValues(split, amount) {
  const t = ticked(split), out = { bank: 0, cash: 0, adjustment: 0 };
  if (t.length === 1) out[t[0].split] = r2(amount);
  else for (const m of t) out[m.split] = r2(split.amt[m.split]);
  return out;
}
export const splitPayload = (split, amount, cols) => {
  const v = splitValues(split, amount);
  return { [cols.bank]: v.bank, [cols.cash]: v.cash, [cols.adjustment]: v.adjustment };
};
export const hasSplit = (split) => ticked(split).length > 0;

// Message to show, or null when the split is fine. Nothing to check without an amount.
export function splitError(split, amount, { required = true } = {}) {
  const amt = r2(amount);
  const t = ticked(split);
  if (amt <= 0) return null;
  if (!t.length) return required ? 'Tick Bank, Cash or Adjustment' : null;
  if (t.length === 1) return null;
  const empty = t.find(m => !(Number(split.amt[m.split]) > 0));
  if (empty) return `Enter the ${empty.label} amount`;
  const sum = r2(t.reduce((s, m) => s + Number(split.amt[m.split] || 0), 0));
  if (Math.abs(sum - amt) > 0.01) return `${t.map(m => m.label).join(' + ')} must add up to ${inr(amt)} (now ${inr(sum)})`;
  return null;
}

// ── Picker shown just below an amount field ──
// split / onChange: state from emptySplit(); amount: the payment amount; showError: show the problem in red
export function SplitPicker({ split, onChange, amount, showError = false, required = true, disabled = false, compact = false }) {
  const s = split || emptySplit();
  const t = ticked(s);
  const amt = r2(amount);
  const err = splitError(s, amt, { required });
  const toggle = (k, v) => {
    const next = { on: { ...s.on, [k]: v }, amt: { ...s.amt } };
    // Going from one box to two: start the first box at the full amount so the user just moves the difference
    const nowOn = MODES.filter(m => next.on[m.split]);
    if (v && nowOn.length === 2) {
      const first = nowOn.find(m => m.split !== k);
      if (!(Number(next.amt[first.split]) > 0)) next.amt[first.split] = amt > 0 ? String(amt) : '';
      next.amt[k] = '';
    }
    if (!v) next.amt[k] = '';
    onChange(next);
  };
  const setAmt = (k, v) => onChange({ on: { ...s.on }, amt: { ...s.amt, [k]: v } });

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Received in">
        {MODES.map(m => {
          const on = !!s.on[m.split];
          return (
            <label key={m.key} className={`inline-flex items-center gap-1.5 select-none rounded-lg border px-2.5 ${compact ? 'py-1 text-[11px]' : 'py-1.5 text-xs'} font-semibold transition ${
              disabled ? 'opacity-60' : 'cursor-pointer'} ${on ? 'border-[#875A7B] bg-[#875A7B]/10 text-[#714B67]' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>
              <input type="checkbox" checked={on} disabled={disabled} onChange={e => toggle(m.split, e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-[#875A7B]" />
              {m.label}
            </label>
          );
        })}
        {required && <span className="text-[10px] text-gray-500">{t.length ? '' : '* tick at least one'}</span>}
      </div>

      {t.length === 1 && amt > 0 && (
        <p className="text-[11px] text-gray-600">Full {inr(amt)} in {t[0].label}</p>
      )}

      {t.length > 1 && (
        <div className={`grid gap-1.5 ${t.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {t.map(m => (
            <label key={m.key} className="block">
              <span className="block text-[10px] font-semibold text-gray-700 mb-0.5">{m.label} ₹</span>
              <input type="number" min="0" step="any" value={s.amt[m.split]} disabled={disabled}
                onChange={e => setAmt(m.split, e.target.value)} placeholder="0"
                className="w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white tabular-nums focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20" />
            </label>
          ))}
        </div>
      )}

      {t.length > 1 && amt > 0 && !err && <p className="text-[11px] font-semibold text-emerald-700">Adds up to {inr(amt)}</p>}
      {err && (showError || t.length > 1) && <p className="text-[11px] font-semibold text-red-600">{err}</p>}
    </div>
  );
}

// ── Read-only displays ──

// "Bank ₹6,000 · Cash ₹4,000" for a saved row (part payment, booking, advance); '' if not classified
export const splitString = (row, cols) =>
  MODES.filter(m => Number(row?.[cols[m.split]] || 0) > 0).map(m => `${m.label} ${inr(row[cols[m.split]])}`).join(' · ');
export function SplitText({ row, cols, className = 'text-[10px] font-semibold text-gray-700' }) {
  const text = splitString(row, cols);
  return text ? <p className={className}>{text}</p> : null;
}

// Bank / Cash / Adjustment of one instalment: its part payments + the split saved when it was ticked Paid
// (or entered in the old "Received through" box). Returns { BANK, CASH, ADJUSTMENT }.
export function instSplitTotals(partialList, modeValue) {
  const t = { BANK: 0, CASH: 0, ADJUSTMENT: 0 };
  for (const p of partialList || []) for (const m of MODES) t[m.key] = r2(t[m.key] + Number(p[LINE_COLS[m.split]] || 0));
  for (const m of MODES) if (modeValue?.[m.key]?.checked) t[m.key] = r2(t[m.key] + Number(modeValue[m.key].amount || 0));
  return t;
}

// One line for an instalment card, e.g. "Bank ₹20,000 · Cash ₹2,000"
export function ModeSummary({ totals }) {
  if (!totals) return null;
  const parts = MODES.filter(m => Number(totals[m.key]) > 0).map(m => `${m.label} ${inr(totals[m.key])}`);
  if (!parts.length) return null;
  return <p className="text-[9px] mt-1 text-gray-900 font-semibold truncate" title={parts.join(' · ')}>{parts.join(' · ')}</p>;
}

// Bank / Cash / Adjustment boxes. unclassified = money received before this was recorded (shown as a note)
export function ModeTotals({ totals, compact = false, unclassified = 0 }) {
  const t = totals || { BANK: 0, CASH: 0, ADJUSTMENT: 0 };
  return (
    <div>
      <div className={`grid grid-cols-3 ${compact ? 'gap-1.5' : 'gap-2'}`}>
        {MODES.map(m => (
          <div key={m.key} className={`rounded-lg border border-gray-200 bg-gray-50 ${compact ? 'px-2 py-1.5' : 'px-3 py-2'}`}>
            <p className="text-[9px] font-bold uppercase tracking-wide text-gray-900">{m.label}</p>
            <p className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-gray-900 tabular-nums whitespace-nowrap`}>{inr(t[m.key])}</p>
          </div>
        ))}
      </div>
      {unclassified > 0 && (
        <p className="mt-1 text-[10px] text-amber-700" title="Payments entered before Bank / Cash / Adjustment was recorded. Edit a payment to set it.">
          {inr(unclassified)} not split yet (older entries)
        </p>
      )}
    </div>
  );
}
