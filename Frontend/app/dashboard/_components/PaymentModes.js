'use client';

import { useEffect, useState } from 'react';
import { apiPut } from '@/lib/api';

// Bank / Cash / Adjustment split of an instalment, shared by the sale and purchase pages.
export const MODES = [
  { key: 'BANK',       label: 'Bank',       hint: 'Cheque / UTR / bank name…' },
  { key: 'CASH',       label: 'Cash',       hint: 'Receipt no. / received by…' },
  { key: 'ADJUSTMENT', label: 'Adjustment', hint: 'Reason / adjusted against…' },
];
const blank = () => Object.fromEntries(MODES.map(m => [m.key, { checked: false, amount: 0, comment: '' }]));
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// One line for an instalment card, e.g. "Bank ₹20,000 · Cash ₹2,000"
export function ModeSummary({ value }) {
  if (!value) return null;
  const parts = MODES.filter(m => value[m.key]?.checked && Number(value[m.key].amount) > 0).map(m => `${m.label} ${inr(value[m.key].amount)}`);
  if (!parts.length) return null;
  return <p className="text-[9px] mt-1 text-gray-900 font-semibold truncate" title={parts.join(' · ')}>{parts.join(' · ')}</p>;
}

// Roll-up of the ticked amounts across all instalments
export function ModeTotals({ totals, compact = false }) {
  const t = totals || { BANK: 0, CASH: 0, ADJUSTMENT: 0 };
  return (
    <div className={`grid grid-cols-3 ${compact ? 'gap-1.5' : 'gap-2'}`}>
      {MODES.map(m => (
        <div key={m.key} className={`rounded-lg border border-gray-200 bg-gray-50 ${compact ? 'px-2 py-1.5' : 'px-3 py-2'}`}>
          <p className="text-[9px] font-bold uppercase tracking-wide text-gray-900">{m.label}</p>
          <p className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-gray-900 tabular-nums`}>{inr(t[m.key])}</p>
        </div>
      ))}
    </div>
  );
}

// Editor shown inside an instalment's popup. endpoint = '/sales/12/installments/modes' (or the purchase one)
export function ModeSplitEditor({ endpoint, n, instAmount, value, canEdit, onSaved }) {
  const [rows, setRows]     = useState(() => value || blank());
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');
  const [saved, setSaved]   = useState(false);
  useEffect(() => { setRows(value || blank()); }, [value]);

  const set = (k, field, v) => { setSaved(false); setRows(r => ({ ...r, [k]: { ...r[k], [field]: v } })); };
  const dirty = JSON.stringify(rows) !== JSON.stringify(value || blank());
  const split = MODES.reduce((s, m) => s + (rows[m.key].checked ? Number(rows[m.key].amount || 0) : 0), 0);
  const target = Number(instAmount || 0);
  const diff = parseFloat((target - split).toFixed(2));

  const save = async () => {
    setSaving(true); setError('');
    try {
      const data = await apiPut(`${endpoint}/${n}`, rows);
      onSaved?.(data); setSaved(true);
    } catch (e) { setError(e.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  return (
    <div className="border-t border-gray-100 pt-3">
      <p className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide mb-2">Received through</p>
      <div className="space-y-2.5">
        {MODES.map(m => {
          const r = rows[m.key];
          return (
            <div key={m.key} className={`rounded-lg border px-3 py-2 ${r.checked ? 'border-[#875A7B]/40 bg-[#875A7B]/5' : 'border-gray-200 bg-white'}`}>
              <div className="flex items-center gap-2">
                <label className={`flex items-center gap-2 flex-1 ${canEdit ? 'cursor-pointer' : ''}`}>
                  <input type="checkbox" checked={!!r.checked} disabled={!canEdit} onChange={e => set(m.key, 'checked', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#875A7B]" />
                  <span className="text-sm font-semibold text-gray-900">{m.label}</span>
                </label>
                {canEdit ? (
                  <input type="number" min="0" step="any" value={r.amount === 0 && !r.checked ? '' : r.amount} disabled={!r.checked}
                    onChange={e => set(m.key, 'amount', e.target.value === '' ? 0 : e.target.value)} placeholder="0"
                    className="w-32 text-right text-sm border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white tabular-nums focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20 disabled:bg-gray-50 disabled:text-gray-400" />
                ) : (
                  <span className={`text-sm font-bold tabular-nums ${r.checked ? 'text-gray-900' : 'text-gray-400'}`}>{r.checked ? inr(r.amount) : '—'}</span>
                )}
              </div>
              {canEdit ? (
                (r.checked || r.comment) && (
                  <textarea value={r.comment || ''} onChange={e => set(m.key, 'comment', e.target.value)} placeholder={m.hint} rows={2}
                    className="mt-2 w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-900 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20 transition resize-y placeholder:text-gray-400" />
                )
              ) : r.comment ? <p className="mt-1 text-xs text-gray-900 whitespace-pre-wrap">{r.comment}</p> : null}
            </div>
          );
        })}
      </div>

      {target > 0 && (split > 0 || dirty) && (
        <p className={`mt-2 text-[11px] font-semibold ${diff === 0 ? 'text-emerald-700' : 'text-red-600'}`}>
          {diff === 0 ? `Split matches the instalment (${inr(target)})`
            : `Split ${inr(split)} of ${inr(target)} — ${inr(Math.abs(diff))} ${diff > 0 ? 'not yet assigned' : 'more than the instalment'}`}
        </p>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      {canEdit && (
        <button onClick={save} disabled={!dirty || saving}
          className="mt-3 w-full h-9 text-sm font-semibold rounded-xl text-white transition disabled:opacity-40" style={{ backgroundColor: '#875A7B' }}>
          {saving ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save Bank / Cash / Adjustment'}
        </button>
      )}
    </div>
  );
}
