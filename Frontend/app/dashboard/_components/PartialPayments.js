'use client';

import { useState } from 'react';
import { fmtDate } from '../sales/_components/shared';
import { SplitPicker, SplitText, emptySplit, splitFromRow, splitPayload, splitError, LINE_COLS } from './PaymentModes';

// Part-payment popup and history panel of an instalment, shared by the sale and purchase pages.
// Every part payment records Bank / Cash / Adjustment (NLL-106); cheque no. / UTR go in Details / Notes.
// onSave / onUpdate should throw on failure so the message shows here.

const inCls = 'mt-1 w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20';

// ── Partial Payment Modal ─────────────────────────────────────────────────────
export function PartialModal({ n, label, instAmount, onClose, onSave, saving }) {
  const [amount,  setAmount]  = useState('');
  const [date,    setDate]    = useState(new Date().toISOString().slice(0, 10));
  const [split,   setSplit]   = useState(emptySplit());
  const [details, setDetails] = useState('');
  const [tried,   setTried]   = useState(false);
  const [error,   setError]   = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setTried(true); setError('');
    if (!amount || !date) return;
    if (splitError(split, amount)) return;
    try { await onSave({ amount, date, details, ...splitPayload(split, amount, LINE_COLS) }); }
    catch (err) { setError(err?.message || 'Could not save the payment'); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 p-5 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-gray-800">Add Partial Payment</h3>
            <p className="text-[10px] text-gray-900">{label} installment · ₹{Number(instAmount || 0).toLocaleString('en-IN')} total</p>
          </div>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-900">✕</button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Amount ₹ *</label>
            <input type="number" min="1" max={instAmount || undefined} value={amount} onChange={e => setAmount(e.target.value)} required
              className={inCls} placeholder="Enter amount" />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Date *</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} required className={inCls} />
          </div>
          <div>
            <p className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide mb-1">Received in *</p>
            <SplitPicker split={split} onChange={setSplit} amount={amount} showError={tried} />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide">Details / Notes</label>
            <input type="text" value={details} onChange={e => setDetails(e.target.value)} className={inCls} placeholder="Cheque no., UTR, receipt no.…" />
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

// ── History Off-canvas ────────────────────────────────────────────────────────
export function HistoryCanvas({ n, label, instAmount, partialData, onClose, onDelete, onUpdate, deleting, canEdit }) {
  const { list = [], total = 0, balance = 0 } = partialData || {};
  const [editId,   setEditId]   = useState(null);
  const [editForm, setEditForm] = useState({});
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState('');

  const startEdit = (p) => {
    setEditId(p.id); setError('');
    setEditForm({
      amount:  String(p.amount),
      date:    p.date ? p.date.split('T')[0] : '',
      details: p.details || '',
      split:   splitFromRow(p, LINE_COLS),
    });
  };

  const handleSave = async () => {
    if (!editForm.amount || !editForm.date) { setError('Amount and date are required'); return; }
    const err = splitError(editForm.split, editForm.amount);
    if (err) { setError(err); return; }
    setSaving(true); setError('');
    try {
      await onUpdate(editId, { amount: editForm.amount, date: editForm.date, details: editForm.details, ...splitPayload(editForm.split, editForm.amount, LINE_COLS) });
      setEditId(null);
    } catch (e) { setError(e?.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  const cls = 'w-full border border-gray-200 rounded px-2 py-1 text-xs text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30';

  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="bg-white w-full max-w-sm h-full shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-sm font-bold text-gray-800">Payment History</h3>
            <p className="text-[10px] text-gray-900">{label} · ₹{Number(instAmount || 0).toLocaleString('en-IN')} total</p>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-900">✕</button>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-3 gap-2 px-4 py-3 bg-gray-50 border-b border-gray-100">
          {[
            { l: 'Total',  v: `₹${Number(instAmount || 0).toLocaleString('en-IN')}`, c: 'text-gray-900' },
            { l: 'Paid',   v: `₹${Number(total).toLocaleString('en-IN')}`,           c: 'text-emerald-600' },
            { l: 'Balance',v: `₹${Number(balance).toLocaleString('en-IN')}`,         c: balance > 0 ? 'text-red-500' : 'text-emerald-600' },
          ].map(({ l, v, c }) => (
            <div key={l} className="text-center">
              <p className="text-[9px] text-gray-900 uppercase tracking-wide">{l}</p>
              <p className={`text-xs font-bold ${c}`}>{v}</p>
            </div>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {list.length === 0 ? (
            <p className="text-center text-sm text-gray-900 mt-10">No partial payments yet</p>
          ) : list.map((p, i) => (
            <div key={p.id} className="bg-gray-50 rounded-xl border border-gray-100 overflow-hidden">
              {editId === p.id ? (
                <div className="p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-[9px] text-gray-900 mb-1">Amount (₹)</p>
                      <input type="number" value={editForm.amount} onChange={e => setEditForm(f => ({ ...f, amount: e.target.value }))} className={cls} />
                    </div>
                    <div>
                      <p className="text-[9px] text-gray-900 mb-1">Date</p>
                      <input type="date" value={editForm.date} onChange={e => setEditForm(f => ({ ...f, date: e.target.value }))} className={cls} />
                    </div>
                  </div>
                  <div>
                    <p className="text-[9px] text-gray-900 mb-1">Received in *</p>
                    <SplitPicker split={editForm.split} onChange={s => setEditForm(f => ({ ...f, split: s }))} amount={editForm.amount} showError compact />
                    {p.payment_mode && <p className="mt-1 text-[10px] text-gray-500">Mode entered earlier: {p.payment_mode}</p>}
                  </div>
                  <div>
                    <p className="text-[9px] text-gray-900 mb-1">Details / Notes</p>
                    <input type="text" value={editForm.details} onChange={e => setEditForm(f => ({ ...f, details: e.target.value }))} placeholder="Cheque no., UTR, receipt no.…" className={cls} />
                  </div>
                  {error && <p className="text-[11px] text-red-600">{error}</p>}
                  <div className="flex gap-2 pt-1">
                    <button onClick={handleSave} disabled={saving}
                      className="flex-1 h-7 text-xs rounded-lg text-white font-semibold transition disabled:opacity-60" style={{ backgroundColor: '#875A7B' }}>
                      {saving ? 'Saving…' : 'Save'}
                    </button>
                    <button onClick={() => { setEditId(null); setError(''); }}
                      className="flex-1 h-7 text-xs rounded-lg border border-gray-200 text-gray-900 hover:bg-gray-100 transition">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 p-3">
                  <div className="w-6 h-6 rounded-full bg-[#875A7B]/10 flex items-center justify-center text-[10px] font-bold text-[#875A7B] shrink-0">{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800">₹{Number(p.amount).toLocaleString('en-IN')}</p>
                    <p className="text-[10px] text-gray-900">{fmtDate(p.date)}{p.payment_mode ? ` · ${p.payment_mode}` : ''}</p>
                    <SplitText row={p} cols={LINE_COLS} className="text-[10px] font-semibold text-[#714B67] mt-0.5" />
                    {p.details && <p className="text-[10px] text-gray-900 mt-0.5 break-words">{p.details}</p>}
                  </div>
                  {canEdit && (
                    <div className="flex flex-col gap-1 shrink-0">
                      <button onClick={() => startEdit(p)}
                        className="text-[10px] text-[#875A7B] hover:text-[#6d4a63] px-1.5 py-0.5 rounded hover:bg-[#875A7B]/10 transition">
                        Edit
                      </button>
                      <button onClick={() => onDelete(p.id)} disabled={deleting === p.id}
                        className="text-[10px] text-red-400 hover:text-red-600 px-1.5 py-0.5 rounded hover:bg-red-50 transition">
                        {deleting === p.id ? '…' : 'Del'}
                      </button>
                    </div>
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
