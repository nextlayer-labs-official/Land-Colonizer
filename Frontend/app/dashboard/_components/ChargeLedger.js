'use client';

import { useState } from 'react';
import { apiPost, apiPatch, apiDelete } from '@/lib/api';
import { fmtINR, fmtDate } from '../sales/_components/shared';

// Additional costs and other financials recorded as dated payment lines.
// The sale's own field (e.g. registration_charges) is the running total of its lines,
// worked out by the server — the user never adds amounts up by hand.
const DEFAULT_LABEL = {
  registration_charges: 'Registration · Received',  registration_paid: 'Registration · Paid',
  intkaal_charges: 'Intkaal · Received',             intkaal_paid: 'Intkaal · Paid',
  water_connection_charges: 'Water Connection · Received', water_connection_paid: 'Water Connection · Paid',
  electricity_meter_charges: 'Electricity Meter · Received', electricity_meter_paid: 'Electricity Meter · Paid',
  discount: 'Discount', brokerage: 'Brokerage', incentive: 'Incentive', extra_income: 'Extra Income',
  extra_expenses: 'Extra Expenses',
};
const labelOf = (ledger, field) => ledger?.labels?.[field] || DEFAULT_LABEL[field] || field;
const PAY_MODES = ['Cash', 'Cheque', 'Online', 'NEFT', 'RTGS', 'UPI', 'Bank Transfer', 'Adjustment', 'Other'];
const today = () => new Date().toISOString().slice(0, 10);
const inCls = 'mt-1 w-full text-sm border border-gray-200 rounded-lg px-3 py-2 text-gray-900 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20';
const ClockIcon = () => <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>;

// ledger = { endpoint: '/sales/12/charges' | '/purchases/4/charges', data: { entries, totals }, canEdit, onChange(data), labels? }
export function ChargeField({ field, ledger, compact = false }) {
  const [adding, setAdding]   = useState(false);
  const [history, setHistory] = useState(false);
  const list  = ledger?.data?.entries?.[field] || [];
  const total = ledger?.data?.totals?.[field] || 0;
  const canEdit = !!ledger?.canEdit;

  return (
    <div>
      <div className={`${compact ? 'min-h-[30px] py-1' : 'min-h-[36px] py-[7px]'} px-3 bg-gray-50 rounded border border-gray-100 text-sm font-semibold text-gray-900 tabular-nums flex items-center justify-between gap-2`}
        title={list.length ? `${list.length} payment${list.length > 1 ? 's' : ''} — total worked out automatically` : undefined}>
        <span>{total ? fmtINR(total) : <span className="font-normal text-gray-400">0</span>}</span>
        {list.length > 1 && <span className="text-[9px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded-full">{list.length} payments</span>}
      </div>
      {list.length > 0 && (
        <p className="text-[9px] text-gray-900 mt-0.5 truncate" title={list.map(e => `${fmtDate(e.date)}: ${fmtINR(e.amount)}`).join('\n')}>
          Last: {fmtINR(list[list.length - 1].amount)} on {fmtDate(list[list.length - 1].date)}
        </p>
      )}
      {(canEdit || list.length > 0) && ledger && (
        <div className="flex gap-1 mt-1">
          {canEdit && (
            <button type="button" onClick={() => setAdding(true)}
              className="flex-1 text-[9px] font-bold py-1 rounded-md bg-[#875A7B] text-white hover:bg-[#714B67] transition">
              + Add
            </button>
          )}
          {list.length > 0 && (
            <button type="button" onClick={() => setHistory(true)}
              className={`flex items-center justify-center gap-0.5 text-[9px] font-bold py-1 px-1.5 rounded-md bg-blue-100 text-blue-700 hover:bg-blue-200 transition ${canEdit ? '' : 'flex-1'}`}>
              <ClockIcon /> History ({list.length})
            </button>
          )}
        </div>
      )}
      {adding  && <AddChargeModal field={field} ledger={ledger} total={total} onClose={() => setAdding(false)} />}
      {history && <ChargeHistory field={field} ledger={ledger} onClose={() => setHistory(false)} />}
    </div>
  );
}

function AddChargeModal({ field, ledger, total, onClose }) {
  const [f, setF] = useState({ amount: '', date: today(), payment_mode: '', details: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');
  const up = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!(Number(f.amount) > 0)) { setError('Enter an amount more than 0'); return; }
    if (!f.date) { setError('Choose the date'); return; }
    setSaving(true); setError('');
    try {
      const d = await apiPost(ledger.endpoint, { field, ...f });
      ledger.onChange(d);
      onClose();
    } catch (err) { setError(err.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-gray-800">Add Payment — {labelOf(ledger, field)}</h3>
            <p className="text-[10px] text-gray-900">Current total {fmtINR(total || 0)}{Number(f.amount) > 0 ? ` → ${fmtINR(Number(total || 0) + Number(f.amount))}` : ''}</p>
          </div>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-900">✕</button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Amount ₹ *</label>
            <input type="number" min="0" step="any" autoFocus value={f.amount} onChange={up('amount')} className={inCls} placeholder="Enter amount" />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Date *</label>
            <input type="date" value={f.date} onChange={up('date')} className={inCls} />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Payment Mode</label>
            <select value={f.payment_mode} onChange={up('payment_mode')} className={inCls}>
              <option value="">Select mode</option>
              {PAY_MODES.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Comments</label>
            <textarea rows={2} value={f.details} onChange={up('details')} className={`${inCls} resize-y`} placeholder="Receipt no., cheque, paid to…" />
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="flex-1 h-9 text-xs border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 h-9 text-xs rounded-lg text-white font-semibold disabled:opacity-60" style={{ backgroundColor: '#875A7B' }}>
              {saving ? 'Saving…' : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ChargeHistory({ field, ledger, onClose }) {
  const list  = ledger.data?.entries?.[field] || [];
  const total = ledger.data?.totals?.[field] || 0;
  const canEdit = !!ledger.canEdit;
  const [editId, setEditId]     = useState(null);
  const [ef, setEf]             = useState({});
  const [busy, setBusy]         = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [error, setError]       = useState('');

  const startEdit = (e) => {
    setEditId(e.id); setError('');
    setEf({ amount: String(e.amount), date: e.date ? String(e.date).split('T')[0] : '', payment_mode: e.payment_mode || '', details: e.details || '' });
  };
  const save = async () => {
    if (!(Number(ef.amount) > 0)) { setError('Enter an amount more than 0'); return; }
    if (!ef.date) { setError('Choose the date'); return; }
    setBusy(editId); setError('');
    try { ledger.onChange(await apiPatch(`${ledger.endpoint}/${editId}`, ef)); setEditId(null); }
    catch (err) { setError(err.message || 'Could not save'); }
    finally { setBusy(null); }
  };
  const remove = async (id) => {
    setBusy(id); setError('');
    try { ledger.onChange(await apiDelete(`${ledger.endpoint}/${id}`)); setConfirmDel(null); }
    catch (err) { setError(err.message || 'Could not delete'); }
    finally { setBusy(null); }
  };
  const sm = 'w-full border border-gray-200 rounded px-2 py-1 text-xs text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={onClose}>
      <div className="bg-white w-full max-w-sm h-full shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-sm font-bold text-gray-800">Payment History</h3>
            <p className="text-[10px] text-gray-900">{labelOf(ledger, field)}</p>
          </div>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-900">✕</button>
        </div>
        <div className="grid grid-cols-2 gap-2 px-4 py-3 bg-gray-50 border-b border-gray-100">
          <div className="text-center"><p className="text-[9px] text-gray-900 uppercase tracking-wide">Payments</p><p className="text-xs font-bold text-gray-900">{list.length}</p></div>
          <div className="text-center"><p className="text-[9px] text-gray-900 uppercase tracking-wide">Total</p><p className="text-xs font-bold text-emerald-600">{fmtINR(total)}</p></div>
        </div>
        {error && <p className="px-4 pt-2 text-xs text-red-600">{error}</p>}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {list.length === 0 ? <p className="text-center text-sm text-gray-900 mt-10">No payments yet</p> : list.map((e, i) => (
            <div key={e.id} className="bg-gray-50 rounded-xl border border-gray-100 overflow-hidden">
              {editId === e.id ? (
                <div className="p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div><p className="text-[9px] text-gray-900 mb-1">Amount (₹)</p><input type="number" value={ef.amount} onChange={x => setEf(p => ({ ...p, amount: x.target.value }))} className={sm} /></div>
                    <div><p className="text-[9px] text-gray-900 mb-1">Date</p><input type="date" value={ef.date} onChange={x => setEf(p => ({ ...p, date: x.target.value }))} className={sm} /></div>
                  </div>
                  <div><p className="text-[9px] text-gray-900 mb-1">Payment Mode</p>
                    <select value={ef.payment_mode} onChange={x => setEf(p => ({ ...p, payment_mode: x.target.value }))} className={sm}>
                      <option value="">Select mode</option>
                      {[...new Set([...PAY_MODES, ef.payment_mode].filter(Boolean))].map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div><p className="text-[9px] text-gray-900 mb-1">Comments</p><textarea rows={2} value={ef.details} onChange={x => setEf(p => ({ ...p, details: x.target.value }))} className={`${sm} resize-y`} /></div>
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={save} disabled={busy === e.id} className="flex-1 h-7 text-xs rounded-lg text-white font-semibold" style={{ backgroundColor: '#875A7B' }}>{busy === e.id ? 'Saving…' : 'Save'}</button>
                    <button type="button" onClick={() => setEditId(null)} className="flex-1 h-7 text-xs rounded-lg border border-gray-200 text-gray-900 hover:bg-gray-100">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 p-3">
                  <div className="w-6 h-6 rounded-full bg-[#875A7B]/10 flex items-center justify-center text-[10px] font-bold text-[#875A7B] shrink-0">{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800">{fmtINR(e.amount)}</p>
                    <p className="text-[10px] text-gray-900">{fmtDate(e.date)}{e.payment_mode ? ` · ${e.payment_mode}` : ''}</p>
                    {e.details && <p className="text-[10px] text-gray-900 mt-0.5 whitespace-pre-wrap break-words">{e.details}</p>}
                    {e.created_by_name && <p className="text-[9px] text-gray-500 mt-0.5">by {e.created_by_name}</p>}
                  </div>
                  {canEdit && (
                    confirmDel === e.id ? (
                      <div className="flex flex-col gap-1 shrink-0 items-end">
                        <span className="text-[9px] text-red-600 font-semibold">Delete?</span>
                        <div className="flex gap-1">
                          <button type="button" onClick={() => remove(e.id)} disabled={busy === e.id} className="text-[10px] text-white bg-red-500 px-1.5 py-0.5 rounded">{busy === e.id ? '…' : 'Yes'}</button>
                          <button type="button" onClick={() => setConfirmDel(null)} className="text-[10px] text-gray-900 border border-gray-200 px-1.5 py-0.5 rounded">No</button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1 shrink-0">
                        <button type="button" onClick={() => startEdit(e)} className="text-[10px] text-[#875A7B] hover:text-[#6d4a63] px-1.5 py-0.5 rounded hover:bg-[#875A7B]/10 transition">Edit</button>
                        <button type="button" onClick={() => setConfirmDel(e.id)} className="text-[10px] text-red-400 hover:text-red-600 px-1.5 py-0.5 rounded hover:bg-red-50 transition">Del</button>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
