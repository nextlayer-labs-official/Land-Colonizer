'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import useAuth from '@/lib/useAuth';
import usePermissions from '@/lib/usePermissions';
import { apiGet, apiPut, apiDelete, apiPost, apiPatch } from '@/lib/api';
import { EMPTY, computed, getStageIndex, StatusPipeline, TYPE_RING, fmtINR, fmtNum, BrokerPicker } from '../_components/shared';
import DocumentsPanel from '../../_components/DocumentsPanel';
import {
  ModeSummary, ModeTotals, SplitPicker, SplitText, instSplitTotals,
  splitFromRow, splitFromModes, splitValues, splitPayload, splitError, hasSplit,
  LINE_COLS, ADVANCE_COLS,
} from '../../_components/PaymentModes';
import { ChargeField } from '../../_components/ChargeLedger';
import { PartialModal, HistoryCanvas } from '../../_components/PartialPayments';
import optionLabel from '@/lib/optionLabel';

const TYPE_MAP = { PLOT: 'Plot', LAND: 'Land', SHOP: 'Shop', SCO: 'S.C.O', FLAT: 'Flat', HOUSE: 'House' };

// ── Inline field atoms ─────────────────────────────────────────────────────────
function Label({ children }) {
  return <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest mb-1">{children}</p>;
}
function Val({ children, mono }) {
  const v = (children === 'null' || children === null || children === undefined || children === '') ? null : children;
  return (
    <p className={`text-sm font-medium text-gray-800 ${mono ? 'font-mono' : ''}`}>
      {v || <span className="text-gray-900 font-normal">—</span>}
    </p>
  );
}
function fmtReadDate(v) {
  if (!v) return '—';
  const p = String(v).split('-');
  return p.length === 3 ? `${p[2]}-${p[1]}-${p[0]}` : v;
}
function FInput({ label, value, onChange, type = 'text', placeholder, readOnly }) {
  return (
    <div>
      <Label>{label}</Label>
      {readOnly
        ? <Val>{type === 'date' ? fmtReadDate(value) : value}</Val>
        : <input type={type} value={value ?? ''} onChange={onChange} placeholder={placeholder}
            className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />}
    </div>
  );
}
function FSelect({ label, value, onChange, readOnly, children }) {
  return (
    <div>
      <Label>{label}</Label>
      {readOnly
        ? <Val>{optionLabel(children, value)}</Val>
        : <select value={value} onChange={onChange}
            className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition">
            {children}
          </select>}
    </div>
  );
}
function FTextarea({ label, value, onChange, placeholder, rows = 2, readOnly }) {
  return (
    <div>
      <Label>{label}</Label>
      {readOnly
        ? <p className="text-sm text-gray-800 font-medium whitespace-pre-wrap min-h-[1.5rem]">{(value && value !== 'null') ? value : <span className="text-gray-900">—</span>}</p>
        : <textarea value={value ?? ''} onChange={onChange} placeholder={placeholder} rows={rows}
            className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition resize-y placeholder:text-gray-300" />}
    </div>
  );
}
function Card({ title, children, action }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      {title && (
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
          <p className="text-xs font-bold text-gray-900 uppercase tracking-widest">{title}</p>
          {action}
        </div>
      )}
      <div className="px-5 py-4">{children}</div>
    </div>
  );
}

// ── Installment helpers ────────────────────────────────────────────────────────
const ORDINALS = ['1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th','11th','12th','13th','14th','15th','16th','17th','18th','19th','20th','21st','22nd','23rd','24th'];
function fmtDate(s) { if (!s) return ''; const d = new Date(s); return d.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' }); }
function emptyInst() {
  const d = { sl_no: '', installment_details: '' };
  for (let n = 1; n <= 24; n++) { d[`inst_${n}_amount`] = ''; d[`inst_${n}_date`] = ''; d[`inst_${n}_paid`] = false; d[`inst_${n}_payment_details`] = ''; }
  return d;
}
function instFromApi(inst) {
  if (!inst) return emptyInst();
  const d = { sl_no: inst.sl_no || '', installment_details: inst.installment_details || '' };
  for (let n = 1; n <= 24; n++) {
    d[`inst_${n}_amount`]          = inst[`inst_${n}_amount`] != null ? String(inst[`inst_${n}_amount`]) : '';
    d[`inst_${n}_date`]            = inst[`inst_${n}_date`]?.split?.('T')?.[0] || '';
    d[`inst_${n}_paid`]            = Boolean(inst[`inst_${n}_paid`]);
    d[`inst_${n}_payment_details`] = inst[`inst_${n}_payment_details`] || '';
  }
  return d;
}

function InstCard({ n, label, form, editing, setF, partialData, onAddPartial, onViewHistory, onViewDetail, modeValue, paidSplit, onPaidSplit, splitRequired, showSplitError }) {
  const amt = form[`inst_${n}_amount`];
  const dt  = form[`inst_${n}_date`];
  const pd  = form[`inst_${n}_paid`];
  const pay = form[`inst_${n}_payment_details`];
  const hasData = !!(amt || dt);
  const hasPartials = partialData?.list?.length > 0;
  const balance = partialData?.balance ?? (Number(amt) || 0);
  const partialTotal = partialData?.total ?? 0;

  if (editing) {
    return (
      <div className={`rounded-xl border-2 p-3 space-y-2 transition ${pd ? 'border-emerald-300 bg-emerald-50' : 'border-gray-200 bg-white'}`}>
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold text-gray-900 uppercase tracking-wide">{label}</span>
          {!hasPartials && (
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input type="checkbox" checked={pd} onChange={e => setF(`inst_${n}_paid`, e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer" />
              <span className={`text-[10px] font-semibold ${pd ? 'text-emerald-700' : 'text-gray-900'}`}>Paid</span>
            </label>
          )}
        </div>
        <input type="number" value={amt} onChange={e => setF(`inst_${n}_amount`, e.target.value)}
          placeholder="Amount ₹"
          className="w-full text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20 placeholder:text-gray-300" />
        <input type="date" value={dt} onChange={e => setF(`inst_${n}_date`, e.target.value)}
          className="w-full text-[11px] border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20" />
        <input type="text" value={pay} onChange={e => setF(`inst_${n}_payment_details`, e.target.value)}
          placeholder="Payment details / notes"
          className="w-full text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/20 placeholder:text-gray-300" />
        {pd && !hasPartials && Number(amt) > 0 && onPaidSplit && (
          <div>
            <p className="text-[9px] font-semibold text-gray-900 uppercase tracking-wide mb-1">Paid through{splitRequired ? ' *' : ''}</p>
            <SplitPicker split={paidSplit} onChange={onPaidSplit} amount={amt} showError={showSplitError} required={splitRequired} compact />
          </div>
        )}
      </div>
    );
  }

  // View mode
  const cardCls = pd
    ? 'border-emerald-200 bg-emerald-50'
    : hasPartials
      ? 'border-blue-200 bg-blue-50'
      : hasData
        ? 'border-amber-200 bg-amber-50'
        : 'border-gray-100 bg-gray-50';

  return (
    <div className={`rounded-xl border-2 p-3 ${cardCls} ${onViewDetail ? 'cursor-pointer' : ''}`} onClick={() => onViewDetail?.(n)}>
      <div className="flex items-start justify-between mb-1.5">
        <span className={`text-[10px] font-bold uppercase tracking-wide ${pd ? 'text-emerald-600' : hasPartials ? 'text-blue-600' : hasData ? 'text-amber-600' : 'text-gray-900'}`}>
          {label}
        </span>
        {pd ? (
          <span className="flex items-center gap-0.5 text-[9px] font-bold text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded-full">
            <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7"/></svg>
            Paid
          </span>
        ) : hasPartials ? (
          <span className="text-[9px] font-bold text-blue-600 bg-blue-100 px-1.5 py-0.5 rounded-full">Partial</span>
        ) : hasData ? (
          <span className="text-[9px] font-bold text-amber-500 bg-amber-100 px-1.5 py-0.5 rounded-full">Due</span>
        ) : null}
      </div>

      <p className={`text-sm font-bold leading-tight ${pd ? 'text-emerald-700' : hasData ? 'text-gray-800' : 'text-gray-200'}`}>
        {amt ? `₹${Number(amt).toLocaleString('en-IN')}` : <span className="text-xs font-normal text-gray-200">—</span>}
      </p>
      {dt && <p className={`text-[10px] mt-0.5 ${pd ? 'text-emerald-500' : 'text-gray-900'}`}>{fmtDate(dt)}</p>}
      {pay && !hasPartials && <p className="text-[10px] mt-0.5 text-gray-900 truncate" title={pay}>{pay}</p>}
      <ModeSummary totals={instSplitTotals(partialData?.list, modeValue)} />

      {/* Balance row */}
      {hasPartials && !pd && (
        <div className="mt-1 pt-1 border-t border-blue-100">
          <p className="text-[9px] text-blue-500">Paid: ₹{Number(partialTotal).toLocaleString('en-IN')}</p>
          <p className="text-[9px] font-bold text-red-500">Bal: ₹{Number(balance).toLocaleString('en-IN')}</p>
        </div>
      )}

      {/* Action buttons */}
      {hasData && !pd && (onAddPartial || hasPartials) && (
        <div className="flex gap-1 mt-2">
          {/* onAddPartial is only passed to users allowed to manage instalments */}
          {onAddPartial && (
            <button onClick={e => { e.stopPropagation(); onAddPartial(n); }}
              className="flex-1 text-[9px] font-bold py-1 rounded-md bg-[#875A7B] text-white hover:bg-[#714B67] transition">
              + Partial
            </button>
          )}
          {hasPartials && (
            <button onClick={e => { e.stopPropagation(); onViewHistory(n); }}
              className={`flex items-center justify-center gap-0.5 text-[9px] font-bold py-1 px-1.5 rounded-md bg-blue-100 text-blue-700 hover:bg-blue-200 transition ${onAddPartial ? '' : 'flex-1'}`}>
              <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
              {partialData.list.length}
            </button>
          )}
        </div>
      )}
      {hasData && pd && hasPartials && (
        <button onClick={e => { e.stopPropagation(); onViewHistory(n); }}
          className="w-full mt-2 flex items-center justify-center gap-0.5 text-[9px] font-bold py-1 rounded-md bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition">
          <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
          History ({partialData.list.length})
        </button>
      )}
    </div>
  );
}

// ── Installment Detail Modal ──────────────────────────────────────────────────
function InstDetailModal({ n, label, form, partialData, onClose, purchaseId, canEdit, modeValue, onModesSaved }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const amt  = form[`inst_${n}_amount`];
  const dt   = form[`inst_${n}_date`];
  const pd   = form[`inst_${n}_paid`];
  const pay  = form[`inst_${n}_payment_details`];
  const { list = [], total: partialTotal = 0, balance = 0 } = partialData || {};
  const hasPartials = list.length > 0;

  const statusBadge = pd
    ? <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">Paid</span>
    : hasPartials
      ? <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">Partial</span>
      : amt
        ? <span className="text-[10px] font-bold text-amber-600 bg-amber-100 px-2 py-0.5 rounded-full">Due</span>
        : <span className="text-[10px] font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded-full">Not Set</span>;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-gray-800">{label}</h3>
            {statusBadge}
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-900 text-lg">✕</button>
        </div>

        <div className="px-5 py-4 space-y-3">

          {/* Amount */}
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-900">Amount</span>
            <span className="text-sm font-bold text-gray-900">
              {amt ? `₹${Number(amt).toLocaleString('en-IN')}` : '—'}
            </span>
          </div>

          {/* Due Date */}
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-900">Due Date</span>
            <span className="text-sm text-gray-900">{dt ? fmtDate(dt) : '—'}</span>
          </div>

          {/* Payment Details */}
          {pay && (
            <div className="flex items-start justify-between gap-4">
              <span className="text-xs text-gray-900 shrink-0">Payment Details</span>
              <span className="text-xs text-gray-900 text-right">{pay}</span>
            </div>
          )}

          {/* Partial summary */}
          {hasPartials && (
            <>
              <div className="border-t border-gray-100 pt-3">
                <div className="grid grid-cols-3 gap-2 mb-3">
                  {[
                    { l: 'Total',   v: `₹${Number(amt || 0).toLocaleString('en-IN')}`,    c: 'text-gray-900' },
                    { l: 'Paid',    v: `₹${Number(partialTotal).toLocaleString('en-IN')}`, c: 'text-emerald-600' },
                    { l: 'Balance', v: `₹${Number(balance).toLocaleString('en-IN')}`,      c: balance > 0 ? 'text-red-500' : 'text-emerald-600' },
                  ].map(({ l, v, c }) => (
                    <div key={l} className="text-center bg-gray-50 rounded-lg py-2">
                      <p className="text-[9px] text-gray-900 uppercase tracking-wide">{l}</p>
                      <p className={`text-xs font-bold ${c}`}>{v}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide mb-2">Payments</p>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {list.map((p, idx) => (
                    <div key={p.id || idx} className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2">
                      <div>
                        <p className="text-xs font-semibold text-gray-800">₹{Number(p.amount).toLocaleString('en-IN')}</p>
                        <SplitText row={p} cols={LINE_COLS} className="text-[10px] font-semibold text-[#714B67]" />
                        {p.payment_mode && <p className="text-[10px] text-gray-900">{p.payment_mode}</p>}
                        {p.details && <p className="text-[10px] text-gray-900">{p.details}</p>}
                      </div>
                      <p className="text-[10px] text-gray-900 shrink-0 ml-2">{p.date ? fmtDate(p.date) : '—'}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Bank / Cash / Adjustment of the money paid (view only) */}
          {(pd || hasPartials) && Number(amt) > 0 && (() => {
            const t = instSplitTotals(list, modeValue);
            const got = pd ? Number(amt) : Number(partialTotal);
            const unclassified = Math.max(0, Math.round((got - t.BANK - t.CASH - t.ADJUSTMENT) * 100) / 100);
            return (
              <div className="border-t border-gray-100 pt-3">
                <p className="text-[10px] font-semibold text-gray-900 uppercase tracking-wide mb-2">Paid via</p>
                <ModeTotals totals={t} compact unclassified={unclassified} />
              </div>
            );
          })()}

          {/* Fully paid — no partials */}
          {pd && !hasPartials && (
            <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-3 text-center">
              <svg className="w-5 h-5 text-emerald-500 mx-auto mb-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7"/></svg>
              <p className="text-xs font-semibold text-emerald-700">Fully Paid</p>
            </div>
          )}
        </div>

        <div className="px-5 pb-4">
          <button onClick={onClose} className="w-full h-9 text-sm border border-gray-200 rounded-xl text-gray-900 hover:bg-gray-50 font-medium">Close</button>
        </div>
      </div>
    </div>
  );
}

function PurchaseInstallmentPanel({ purchaseId, canEdit, onTotalPaidChange, modes, onModesChange }) {
  const [form,       setInstForm]  = useState(emptyInst());
  const [loading,    setLoading]   = useState(true);
  const [editing,    setEditing]   = useState(false);
  const [saving,     setSaving]    = useState(false);
  const [saved,      setSaved]     = useState(false);
  const [saveError,  setSaveError] = useState('');
  const [totalPaid,  setTotalPaid] = useState(0);
  const [balanceAmt, setBalance]   = useState(0);
  const [detailModal, setDetailModal] = useState(null); // { n }
  const closeDetail = useCallback(() => setDetailModal(null), []);
  const [partials,      setPartials]      = useState({});   // { n: { list, total, balance } }
  const [partialModal,  setPartialModal]  = useState(null); // { n }
  const [partialSaving, setPartialSaving] = useState(false);
  const [historyCanvas, setHistoryCanvas] = useState(null); // { n }
  const [deleting,      setDeleting]      = useState(null); // partial id
  const [partialError,  setPartialError]  = useState('');
  const [orig,          setOrig]          = useState(emptyInst()); // as saved, to know which instalments are newly ticked Paid
  const [paidSplits,    setPaidSplits]    = useState({});          // { n: split } for instalments ticked Paid
  const [splitTried,    setSplitTried]    = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiGet(`/purchases/${purchaseId}/installments`);
      setInstForm(instFromApi(d.installment)); setOrig(instFromApi(d.installment));
      setPartials(d.partials || {});
      setTotalPaid(d.total_paid || 0);
      setBalance(d.balance_amount || 0);
      onTotalPaidChange?.(d.total_paid || 0);
    } catch { /**/ }
    finally { setLoading(false); }
  }, [purchaseId]);

  useEffect(() => { load(); }, [load]);

  const setF = (key, val) => setInstForm(p => ({ ...p, [key]: val }));

  const handleSave = async () => {
    setSaveError('');
    if (balanceAmt > 0) {
      let totalInstAmt = 0;
      for (let n = 1; n <= 24; n++) totalInstAmt += Number(form[`inst_${n}_amount`] || 0);
      if (totalInstAmt > balanceAmt) {
        setSaveError(`Total instalment amount (${fmtINR(totalInstAmt)}) exceeds the Instalment Balance (${fmtINR(balanceAmt)}). Please reduce the amounts.`);
        return;
      }
    }
    // Bank / Cash / Adjustment for instalments ticked Paid (those with part payments carry their own split)
    const paid_splits = {};
    for (let n = 1; n <= 24; n++) {
      const a = Number(form[`inst_${n}_amount`] || 0);
      if (!form[`inst_${n}_paid`] || partials[n]?.list?.length || a <= 0) continue;
      const sp = paidSplits[n];
      if (hasSplit(sp)) {
        const err = splitError(sp, a);
        if (err) { setSplitTried(true); setSaveError(`${ORDINALS[n - 1]} instalment: ${err}`); return; }
        paid_splits[n] = splitValues(sp, a);
      } else if (!orig[`inst_${n}_paid`]) {
        setSplitTried(true); setSaveError(`Tick Bank, Cash or Adjustment for the ${ORDINALS[n - 1]} instalment`); return;
      }
    }
    setSaving(true); setSaved(false);
    try {
      const d = await apiPut(`/purchases/${purchaseId}/installments`, { ...form, paid_splits });
      setInstForm(instFromApi(d.installment)); setOrig(instFromApi(d.installment));
      setPartials(d.partials || {});
      setTotalPaid(d.total_paid || 0);
      setBalance(d.balance_amount || 0);
      onTotalPaidChange?.(d.total_paid || 0);
      setEditing(false); setSaved(true);
      onModesChange?.();
    } catch (e) { setSaveError(e.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  const startEdit = () => {
    const sp = {};
    for (let n = 1; n <= 24; n++) sp[n] = splitFromModes(modes?.byN?.[n]);
    setPaidSplits(sp); setSplitTried(false);
    setEditing(true); setSaved(false); setSaveError('');
  };

  // After a part payment changes: refresh that instalment, its Paid flag and the totals
  const afterPartial = async (n, d) => {
    setPartials(prev => ({ ...prev, [n]: { list: d.partials, total: d.total, balance: d.balance } }));
    setInstForm(p => ({ ...p, [`inst_${n}_paid`]: !!d.paid }));
    try {
      const all = await apiGet(`/purchases/${purchaseId}/installments`);
      setTotalPaid(all.total_paid || 0);
      onTotalPaidChange?.(all.total_paid || 0);
    } catch { /* totals refresh on next load */ }
    onModesChange?.();
  };
  const handleAddPartial = async (data) => {
    const n = partialModal.n;
    setPartialSaving(true); setPartialError('');
    try {
      const d = await apiPost(`/purchases/${purchaseId}/installments/${n}/partial`, data);
      await afterPartial(n, d);
      setPartialModal(null);
    } finally { setPartialSaving(false); }
  };
  const handleDeletePartial = async (partialId) => {
    const n = historyCanvas.n;
    setDeleting(partialId);
    try { await afterPartial(n, await apiDelete(`/purchases/${purchaseId}/installments/${n}/partial/${partialId}`)); }
    catch (e) { setPartialError(e.message || 'Could not delete'); }
    finally { setDeleting(null); }
  };
  const handleUpdatePartial = async (partialId, data) => {
    const n = historyCanvas.n;
    await afterPartial(n, await apiPatch(`/purchases/${purchaseId}/installments/${n}/partial/${partialId}`, data));
  };

  const remaining   = balanceAmt - totalPaid;
  const paidCount   = ORDINALS.filter((_, i) => form[`inst_${i + 1}_paid`]).length;
  const filledCount = ORDINALS.filter((_, i) => form[`inst_${i + 1}_amount`]).length;

  if (loading) return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {Array(8).fill(0).map((_, i) => <div key={i} className="h-24 bg-gray-100 rounded-xl animate-pulse" />)}
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
        <p className="text-sm font-bold text-gray-900 uppercase tracking-widest">Installment Schedule</p>
        {canEdit && (
          editing ? (
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex gap-2">
                <button onClick={() => { load(); setEditing(false); setSaveError(''); }} className="h-8 px-4 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50">Discard</button>
                <button onClick={handleSave} disabled={saving} className="h-8 px-5 text-sm rounded-lg text-white font-semibold" style={{ backgroundColor: '#875A7B' }}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
              {saveError && <p className="text-[11px] text-red-500 text-right max-w-xs leading-tight">{saveError}</p>}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              {saved && <span className="text-xs text-emerald-600 flex items-center gap-1"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7"/></svg>Saved</span>}
              <button onClick={startEdit} className="h-8 px-4 text-sm border border-[#875A7B] rounded-lg text-[#875A7B] hover:bg-[#875A7B]/5 font-medium flex items-center gap-2 transition">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>Edit
              </button>
            </div>
          )
        )}
      </div>
      <div className="p-4 sm:p-6 space-y-6">
        {/* KPI strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          {[
            { l: 'Instalment Balance Amount', v: fmtINR(balanceAmt), c: 'text-amber-700',   bg: 'bg-amber-50',   bd: 'border-amber-100' },
            { l: 'Total Paid',     v: fmtINR(totalPaid),  c: 'text-emerald-700', bg: 'bg-emerald-50', bd: 'border-emerald-100' },
            { l: 'Remaining',      v: fmtINR(remaining),  c: remaining > 0 ? 'text-red-600' : 'text-emerald-700',
              bg: remaining > 0 ? 'bg-red-50' : 'bg-emerald-50', bd: remaining > 0 ? 'border-red-100' : 'border-emerald-100' },
          ].map(({ l, v, c, bg, bd }) => (
            <div key={l} className={`${bg} border ${bd} rounded-xl p-4`}>
              <p className="text-xs text-gray-900 uppercase tracking-wide mb-1.5">{l}</p>
              <p className={`text-lg font-bold whitespace-nowrap ${c}`}>{v}</p>
            </div>
          ))}
        </div>
        {/* Progress */}
        <div className="flex justify-end">
          <div className="w-full sm:w-52 bg-gray-50 border border-gray-100 rounded-xl px-5 py-3.5 flex flex-col justify-center">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-900 uppercase tracking-wide">Progress</span>
              <span className="text-sm font-bold text-[#875A7B]">{paidCount}/{filledCount || 24}</span>
            </div>
            <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${filledCount ? Math.round((paidCount / filledCount) * 100) : 0}%` }} />
            </div>
            <p className="text-xs text-gray-900 mt-1.5">{paidCount} paid of {filledCount} set</p>
          </div>
        </div>
        {/* 24-slot grid — 4 columns max so cards breathe */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {ORDINALS.map((label, i) => (
            <InstCard key={i + 1} n={i + 1} label={label} form={form} editing={editing} setF={setF}
              partialData={partials[i + 1]}
              onAddPartial={canEdit ? (n) => { setPartialError(''); setPartialModal({ n }); } : null}
              onViewHistory={(n) => setHistoryCanvas({ n })}
              onViewDetail={editing ? null : (n) => setDetailModal({ n })} modeValue={modes?.byN?.[i + 1]}
              paidSplit={paidSplits[i + 1]}
              onPaidSplit={(sp) => setPaidSplits(p => ({ ...p, [i + 1]: sp }))}
              splitRequired={!orig[`inst_${i + 1}_paid`]}
              showSplitError={splitTried} />
          ))}
        </div>
      </div>

      {detailModal && (
        <InstDetailModal n={detailModal.n} label={ORDINALS[detailModal.n - 1]} form={form} onClose={closeDetail}
          partialData={partials[detailModal.n]}
          purchaseId={purchaseId} canEdit={canEdit} modeValue={modes?.byN?.[detailModal.n]} />
      )}
      {partialModal && (
        <PartialModal n={partialModal.n} label={ORDINALS[partialModal.n - 1]} instAmount={form[`inst_${partialModal.n}_amount`]}
          onClose={() => setPartialModal(null)} onSave={handleAddPartial} saving={partialSaving} />
      )}
      {historyCanvas && (
        <HistoryCanvas n={historyCanvas.n} label={ORDINALS[historyCanvas.n - 1]} instAmount={form[`inst_${historyCanvas.n}_amount`]}
          partialData={partials[historyCanvas.n]} onClose={() => setHistoryCanvas(null)}
          onDelete={handleDeletePartial} onUpdate={handleUpdatePartial} deleting={deleting} canEdit={canEdit} />
      )}
      {partialError && (
        <div className="fixed bottom-4 right-4 z-[60] bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 shadow">{partialError}</div>
      )}
    </div>
  );
}

// ── Archive modal ─────────────────────────────────────────────────────────────
function ArchiveModal({ open, onClose, onConfirm, archiving }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-2xl p-6 w-full max-w-sm mx-4">
        <h3 className="text-base font-semibold text-gray-900 mb-1">Archive this purchase?</h3>
        <p className="text-sm text-gray-900 mb-5">This purchase will be hidden from the list. Only a super admin can restore it.</p>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-secondary text-sm">Cancel</button>
          <button onClick={onConfirm} disabled={archiving} className="px-4 h-8 text-sm rounded-lg text-white bg-amber-500 hover:bg-amber-600 min-w-[90px]">
            {archiving ? 'Archiving…' : 'Archive'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Delete modal ───────────────────────────────────────────────────────────────
function DeleteModal({ open, onClose, onConfirm, deleting }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-2xl p-6 w-full max-w-sm mx-4">
        <div className="w-11 h-11 bg-red-50 rounded-xl flex items-center justify-center mb-4">
          <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
        </div>
        <h3 className="text-base font-semibold text-gray-900 mb-1">Delete this purchase?</h3>
        <p className="text-sm text-gray-900 mb-2">This purchase record and all linked inventory units will be permanently deleted.</p>
        <p className="text-sm font-medium text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-5">This action cannot be undone — deleted data cannot be recovered.</p>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 h-9 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50 font-medium">Cancel</button>
          <button onClick={onConfirm} disabled={deleting} className="flex-1 h-9 text-sm rounded-lg text-white bg-red-500 hover:bg-red-600 font-semibold transition disabled:opacity-60 min-w-[90px]">
            {deleting ? 'Deleting…' : 'Yes, Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Delete Unit modal ──────────────────────────────────────────────────────────
function DeleteUnitModal({ open, onClose, onConfirm, deleting, unitData }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-2xl p-6 w-full max-w-sm mx-4">
        <div className="w-11 h-11 bg-red-50 rounded-xl flex items-center justify-center mb-4">
          <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
        </div>
        <h3 className="text-base font-semibold text-gray-900 mb-1">Delete inventory unit?</h3>
        <p className="text-sm text-gray-900 mb-2">
          <span className="font-mono font-semibold text-[#875A7B]">{unitData?.inventory_code || `INV-${String(unitData?.id || '').padStart(4,'0')}`}</span>
          {unitData?.plot_no ? ` · Plot ${unitData.plot_no}` : ''} will be permanently deleted.
        </p>
        <p className="text-sm font-medium text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-5">This action cannot be undone — deleted data cannot be recovered.</p>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 h-9 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50 font-medium">Cancel</button>
          <button onClick={onConfirm} disabled={deleting} className="flex-1 h-9 text-sm rounded-lg text-white bg-red-500 hover:bg-red-600 font-semibold transition disabled:opacity-60 min-w-[90px]">
            {deleting ? 'Deleting…' : 'Yes, Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Add Unit modal (inline, no navigation) ────────────────────────────────────
const AREA_UNITS = ['gaj', 'acres', 'bigha'];
const UNIT_TYPES = ['PLOT', 'SHOP', 'LAND', 'FLAT', 'PLOT_WIRE', 'SHOP_WIRE', 'SCO', 'HOUSE'];
const UNIT_TYPE_LABEL = { PLOT: 'Plot', SHOP: 'Shop', LAND: 'Land', FLAT: 'Flat', PLOT_WIRE: 'Plot Wire', SHOP_WIRE: 'Shop Wire', SCO: 'S.C.O', HOUSE: 'House' };

function AddUnitModal({ open, onClose, purchase, inventory = [], onCreated, onCreatedAndNext }) {
  const UNIT_EMPTY = { type: 'PLOT', sl_no: '', location: '', plot_no: '', facing: '', front_area: '', front_area_details: '', back_area: '', back_area_details: '', rate: '' };
  const [unit,   setUnit]   = useState(UNIT_EMPTY);
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');

  const totalArea     = Number(purchase?.purchased_area || 0);
  const usedArea      = inventory.reduce((s, inv) => s + Number(inv.area || 0), 0);
  const remainingArea = parseFloat((totalArea - usedArea).toFixed(4));
  const areaUnit      = purchase?.purchased_area_details || '';
  const fa            = parseFloat(unit.front_area) || 0;
  const ba            = parseFloat(unit.back_area) || 0;
  const enteredArea   = fa && ba ? parseFloat((fa * (ba / 9)).toFixed(4)) : 0;
  const isSingle      = purchase?.purchase_category === 'SINGLE';
  const areaExceeds   = enteredArea > 0 && remainingArea > 0 && enteredArea > remainingArea;
  const areaMismatch  = isSingle && enteredArea > 0 && totalArea > 0 && parseFloat(enteredArea.toFixed(4)) !== parseFloat(totalArea.toFixed(4));

  useEffect(() => {
    if (!open) return;
    setError('');
    setUnit({
      ...UNIT_EMPTY,
      type:                 purchase?.type     || 'PLOT',
      sl_no:                purchase?.sl_no    || '',
      location:             purchase?.location || '',
      plot_no:              purchase?.plot_no  || '',
      front_area_details:   purchase?.purchased_area_details || '',
      back_area_details:    purchase?.purchased_area_details || '',
    });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const set = (key) => (e) => { setUnit(p => ({ ...p, [key]: e.target.value })); setError(''); };

  const validate = () => {
    if (!unit.rate || Number(unit.rate) <= 0) { setError('Plot Rate is required.'); return false; }
    if (isSingle && areaMismatch) { setError(`For a Single purchase the unit area must equal the total purchased area (${totalArea} ${areaUnit}). Entered: ${enteredArea} ${areaUnit}.`); return false; }
    if (areaExceeds) { setError(`Computed area (${enteredArea} ${areaUnit}) exceeds remaining ${remainingArea} ${areaUnit}.`); return false; }
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setSaving(true); setError('');
    try {
      await apiPost('/inventory', { ...unit, purchase_id: purchase.id });
      onCreated();
    } catch (e) { setError(e.message || 'Failed to create unit'); }
    finally     { setSaving(false); }
  };

  const handleSaveAndNext = async () => {
    if (!validate()) return;
    setSaving(true); setError('');
    try {
      await apiPost('/inventory', { ...unit, purchase_id: purchase.id });
      onCreatedAndNext?.();
      setUnit({
        ...UNIT_EMPTY,
        type:               purchase?.type     || 'PLOT',
        sl_no:              purchase?.sl_no    || '',
        location:           purchase?.location || '',
        plot_no:            '',
        front_area_details: purchase?.purchased_area_details || '',
        back_area_details:  purchase?.purchased_area_details || '',
      });
    } catch (e) { setError(e.message || 'Failed to create unit'); }
    finally     { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-6xl mx-auto overflow-hidden">

        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900">Add Inventory Unit</h2>
            <p className="text-xs text-gray-900 mt-0.5">
              Linked to <span className="font-semibold text-[#875A7B]">{purchase?.purchase_code}</span>
              {purchase?.location ? ` · ${purchase.location}` : ''}
            </p>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-900 hover:bg-gray-100 transition">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">

          {/* Area allocation — compact single row */}
          {totalArea > 0 && (
            <div className={`rounded-lg border px-4 py-2.5 ${(remainingArea <= 0 || areaMismatch) ? 'bg-red-50 border-red-200' : 'bg-[#875A7B]/5 border-[#875A7B]/20'}`}>
              <div className="flex items-center gap-6">
                <span className="text-[10px] font-bold uppercase tracking-widest text-gray-900">Area</span>
                <span className="text-xs text-gray-900">Total <span className="font-bold text-gray-900">{totalArea} {areaUnit}</span></span>
                {!isSingle && <span className="text-xs text-gray-900">Used <span className="font-bold text-amber-600">{usedArea} {areaUnit}</span></span>}
                {!isSingle && <span className="text-xs text-gray-900">Remaining <span className={`font-bold ${remainingArea <= 0 ? 'text-red-600' : 'text-emerald-600'}`}>{remainingArea} {areaUnit}</span></span>}
                {isSingle && enteredArea > 0 && (
                  <span className={`text-xs font-semibold ${areaMismatch ? 'text-red-600' : 'text-emerald-600'}`}>
                    Entered: {enteredArea} {areaUnit} {areaMismatch ? '— must equal total' : '✓'}
                  </span>
                )}
                {!isSingle && remainingArea > 0 && enteredArea > 0 && (
                  <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${areaExceeds ? 'bg-red-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, (enteredArea / totalArea) * 100)}%` }} />
                  </div>
                )}
                {!isSingle && remainingArea <= 0 && <span className="text-xs text-red-600 font-medium">All area allocated</span>}
              </div>
            </div>
          )}

          {error && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              {error}
            </div>
          )}

          {/* 6-column field grid */}
          <div className="grid grid-cols-6 gap-5">
            {/* Row 1: identifiers */}
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Type</label>
              <select value={unit.type} onChange={set('type')}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition">
                {UNIT_TYPES.map(t => <option key={t} value={t}>{UNIT_TYPE_LABEL[t] || t}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Plot No</label>
              <input type="text" value={unit.plot_no} onChange={set('plot_no')} placeholder="e.g. P-01"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />
            </div>
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">SL No</label>
              <input type="text" value={unit.sl_no} onChange={set('sl_no')} placeholder="Survey / Serial no"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Location</label>
              <input type="text" value={unit.location} onChange={set('location')} placeholder="Location / area"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />
            </div>

            {/* Row 2: area measurement */}
            <div className="col-span-3">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Front Area</label>
              <input type="number" value={unit.front_area} onChange={set('front_area')} placeholder="0"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />
            </div>
            <div className="col-span-3">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Back Area</label>
              <input type="number" value={unit.back_area} onChange={set('back_area')} placeholder="0"
                className={`w-full border rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none transition placeholder:text-gray-300 ${areaExceeds ? 'border-red-400 focus:border-red-400 ring-1 ring-red-200' : 'border-gray-200 focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30'}`} />
            </div>

            {/* Row 3: rate + computed total + facing + date — 4 equal columns */}
            <div className="col-span-full grid grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">
                  Plot Rate (₹ per {unit.front_area_details || 'unit'}) <span className="text-red-500">*</span>
                  {purchase?.rate && <span className="ml-1 text-gray-900 font-normal">— purchase: ₹{Number(purchase.rate).toLocaleString('en-IN')}</span>}
                </label>
                <input type="number" value={unit.rate} onChange={set('rate')} placeholder={purchase?.rate ? String(purchase.rate) : '0'}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">
                  Total Area
                  {remainingArea > 0 && <span className="ml-1 text-gray-900 font-normal">(rem: {remainingArea} {areaUnit})</span>}
                </label>
                <div className={`w-full border rounded-lg px-3 py-2 text-sm font-semibold ${areaExceeds ? 'border-red-300 bg-red-50 text-red-600' : 'border-gray-100 bg-gray-50 text-gray-900'}`}>
                  {enteredArea > 0 ? `${enteredArea} ${unit.front_area_details || ''}` : <span className="font-normal text-gray-900">Front × Back ÷ 9</span>}
                </div>
                {areaExceeds && <p className="text-xs text-red-500 mt-1">Exceeds by {(enteredArea - remainingArea).toFixed(4)}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">Facing</label>
                <input type="text" value={unit.facing} onChange={set('facing')} placeholder="e.g. North Facing"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">Created Date</label>
                <div className="w-full border border-gray-100 rounded-lg px-3 py-2 text-sm text-gray-900 bg-gray-50">
                  {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-end gap-3 bg-gray-50/60">
          <button onClick={onClose} disabled={saving}
            className="text-sm px-4 h-8 border border-gray-200 rounded-lg text-gray-900 hover:bg-white transition disabled:opacity-50">Cancel</button>
          {!isSingle && (
            <button onClick={handleSaveAndNext} disabled={saving || areaExceeds || remainingArea <= 0}
              className="text-sm px-5 h-8 rounded-lg font-semibold border-2 transition disabled:opacity-50 hover:bg-[#875A7B]/5"
              style={{ color: '#875A7B', borderColor: '#875A7B' }}>
              {saving ? 'Saving…' : 'Add & Next'}
            </button>
          )}
          <button onClick={handleSave} disabled={saving || areaExceeds || remainingArea <= 0}
            className="text-sm px-6 h-8 rounded-lg text-white font-semibold transition disabled:opacity-50" style={{ backgroundColor: '#875A7B' }}>
            {saving ? 'Saving…' : 'Add Unit'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Edit Unit modal ────────────────────────────────────────────────────────────
function EditUnitModal({ open, onClose, purchase, inventory = [], unitData, onSaved }) {
  const UNIT_EMPTY = { type: 'PLOT', sl_no: '', location: '', plot_no: '', facing: '', front_area: '', front_area_details: '', back_area: '', back_area_details: '', rate: '' };
  const [unit,   setUnit]   = useState(UNIT_EMPTY);
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');

  const totalArea     = Number(purchase?.purchased_area || 0);
  // Exclude this unit's own area from usedArea so it doesn't count against itself
  const usedArea      = inventory.reduce((s, inv) => s + (inv.id !== unitData?.id ? Number(inv.area || 0) : 0), 0);
  const remainingArea = parseFloat((totalArea - usedArea).toFixed(4));
  const areaUnit      = purchase?.purchased_area_details || '';
  const fa            = parseFloat(unit.front_area) || 0;
  const ba            = parseFloat(unit.back_area) || 0;
  const enteredArea   = fa && ba ? parseFloat((fa * (ba / 9)).toFixed(4)) : 0;
  const areaExceeds   = enteredArea > 0 && remainingArea > 0 && enteredArea > remainingArea;

  useEffect(() => {
    if (!open || !unitData) return;
    setError('');
    setUnit({
      type:               unitData.type               || 'PLOT',
      sl_no:              unitData.sl_no              || '',
      location:           unitData.location           || '',
      plot_no:            unitData.plot_no            || '',
      facing:             unitData.facing             || '',
      front_area:         unitData.front_area  != null ? String(unitData.front_area)  : '',
      front_area_details: unitData.front_area_details || '',
      back_area:          unitData.back_area   != null ? String(unitData.back_area)   : '',
      back_area_details:  unitData.back_area_details  || '',
      rate:               unitData.rate        != null ? String(unitData.rate)        : '',
    });
  }, [open, unitData]);

  if (!open) return null;

  const set = (key) => (e) => { setUnit(p => ({ ...p, [key]: e.target.value })); setError(''); };

  const handleSave = async () => {
    if (areaExceeds) {
      setError(`Computed area (${enteredArea} ${areaUnit}) exceeds remaining ${remainingArea} ${areaUnit}.`);
      return;
    }
    setSaving(true); setError('');
    try {
      await apiPut(`/inventory/${unitData.id}`, unit);
      onSaved();
    } catch (e) { setError(e.message || 'Failed to update unit'); }
    finally     { setSaving(false); }
  };

  const inputCls = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-6xl mx-auto overflow-hidden">

        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900">Edit Inventory Unit</h2>
            <p className="text-xs text-gray-900 mt-0.5">
              <span className="font-semibold text-[#875A7B]">{unitData?.inventory_code || `INV-${String(unitData?.id || '').padStart(4,'0')}`}</span>
              {unitData?.plot_no ? ` · Plot ${unitData.plot_no}` : ''}
            </p>
          </div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-900 hover:bg-gray-100 transition">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">

          {/* Area allocation banner */}
          {totalArea > 0 && (
            <div className={`rounded-lg border px-4 py-2.5 ${remainingArea <= 0 ? 'bg-red-50 border-red-200' : 'bg-[#875A7B]/5 border-[#875A7B]/20'}`}>
              <div className="flex items-center gap-6">
                <span className="text-[10px] font-bold uppercase tracking-widest text-gray-900">Area</span>
                <span className="text-xs text-gray-900">Total <span className="font-bold text-gray-900">{totalArea} {areaUnit}</span></span>
                <span className="text-xs text-gray-900">Used <span className="font-bold text-amber-600">{usedArea} {areaUnit}</span></span>
                <span className="text-xs text-gray-900">Remaining <span className={`font-bold ${remainingArea <= 0 ? 'text-red-600' : 'text-emerald-600'}`}>{remainingArea} {areaUnit}</span></span>
                {remainingArea > 0 && enteredArea > 0 && (
                  <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${areaExceeds ? 'bg-red-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, (enteredArea / totalArea) * 100)}%` }} />
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              {error}
            </div>
          )}

          <div className="grid grid-cols-6 gap-5">
            {/* Row 1 */}
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Type</label>
              <select value={unit.type} onChange={set('type')} className={inputCls}>
                {UNIT_TYPES.map(t => <option key={t} value={t}>{UNIT_TYPE_LABEL[t] || t}</option>)}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Plot No</label>
              <input type="text" value={unit.plot_no} onChange={set('plot_no')} placeholder="e.g. P-01" className={inputCls} />
            </div>
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">SL No</label>
              <input type="text" value={unit.sl_no} onChange={set('sl_no')} placeholder="Survey / Serial no" className={inputCls} />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Location</label>
              <input type="text" value={unit.location} onChange={set('location')} placeholder="Location / area" className={inputCls} />
            </div>

            {/* Row 2 */}
            <div className="col-span-3">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Front Area</label>
              <input type="number" value={unit.front_area} onChange={set('front_area')} placeholder="0" className={inputCls} />
            </div>
            <div className="col-span-3">
              <label className="block text-xs font-semibold text-gray-900 mb-1.5">Back Area</label>
              <input type="number" value={unit.back_area} onChange={set('back_area')} placeholder="0"
                className={`w-full border rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:outline-none transition placeholder:text-gray-300 ${areaExceeds ? 'border-red-400 focus:border-red-400 ring-1 ring-red-200' : 'border-gray-200 focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30'}`} />
            </div>

            {/* Row 3 — 4 equal columns */}
            <div className="col-span-full grid grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">
                  Plot Rate (₹ per {unit.front_area_details || 'unit'})
                  {purchase?.rate && <span className="ml-1 text-gray-900 font-normal">— purchase: ₹{Number(purchase.rate).toLocaleString('en-IN')}</span>}
                </label>
                <input type="number" value={unit.rate} onChange={set('rate')} placeholder={purchase?.rate ? String(purchase.rate) : '0'} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">
                  Total Area
                  {remainingArea > 0 && <span className="ml-1 text-gray-900 font-normal">(rem: {remainingArea} {areaUnit})</span>}
                </label>
                <div className={`w-full border rounded-lg px-3 py-2 text-sm font-semibold ${areaExceeds ? 'border-red-300 bg-red-50 text-red-600' : 'border-gray-100 bg-gray-50 text-gray-900'}`}>
                  {enteredArea > 0 ? `${enteredArea} ${unit.front_area_details || ''}` : <span className="font-normal text-gray-900">Front × Back ÷ 9</span>}
                </div>
                {areaExceeds && <p className="text-xs text-red-500 mt-1">Exceeds by {(enteredArea - remainingArea).toFixed(4)}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">Facing</label>
                <input type="text" value={unit.facing} onChange={set('facing')} placeholder="e.g. North Facing" className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-900 mb-1.5">Inventory Code</label>
                <div className="w-full border border-gray-100 rounded-lg px-3 py-2 text-sm text-[#875A7B] font-mono font-semibold bg-gray-50">
                  {unitData?.inventory_code || '—'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-end gap-3 bg-gray-50/60">
          <button onClick={onClose} disabled={saving}
            className="text-sm px-4 h-8 border border-gray-200 rounded-lg text-gray-900 hover:bg-white transition disabled:opacity-50">Cancel</button>
          <button onClick={handleSave} disabled={saving || areaExceeds}
            className="text-sm px-6 h-8 rounded-lg text-white font-semibold transition disabled:opacity-50" style={{ backgroundColor: '#875A7B' }}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── PDF Report Generator ──────────────────────────────────────────────────────
function generatePurchaseReportHTML(form, c, totalInstPaid, inventory, companyName = 'Company', opts = { costBreakdown: true }) {
  const mf = (n) => n != null && n !== '' ? `&#8377;${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '&mdash;';
  const df = (v) => v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '&mdash;';
  const sv = (v) => (v && String(v).trim()) ? String(v).trim() : '&mdash;';

  const purple  = '#875A7B';
  const purpleL = '#f5f0f4';
  const now     = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const secTitle = (t) =>
    `<div style="background:${purple};color:#fff;font-size:9px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:5px 10px;border-radius:4px 4px 0 0;">${t}</div>`;
  const infoBox = (rows) =>
    `<table style="width:100%;border-collapse:collapse;font-size:11px;border:1px solid #e5e7eb;border-top:none;">` +
    rows.map(([l, v]) =>
      `<tr><td style="padding:5px 10px;color:#6b7280;width:42%;border-bottom:1px solid #f3f4f6;font-size:10px;">${l}</td>` +
      `<td style="padding:5px 10px;color:#111827;font-weight:600;border-bottom:1px solid #f3f4f6;">${v}</td></tr>`
    ).join('') + `</table>`;
  const finRow = (label, value, hi = false) =>
    `<tr style="${hi ? `background:${purpleL};` : ''}">` +
    `<td style="padding:6px 10px;color:${hi ? purple : '#374151'};font-weight:${hi ? '700' : '500'};border-bottom:1px solid #f3f4f6;font-size:11px;">${label}</td>` +
    `<td style="padding:6px 10px;text-align:right;font-family:monospace;font-size:11px;color:${hi ? purple : '#111827'};font-weight:${hi ? '700' : '600'};border-bottom:1px solid #f3f4f6;">${value}</td></tr>`;

  const effectiveBal = Math.max(0, c.balance_to_pay - totalInstPaid);
  const pct = c.total_amount > 0 ? Math.min(100, ((c.total_amount - effectiveBal) / c.total_amount) * 100) : 0;

  const inst = form.installment || null;
  const instRows = [];
  let instPaidCount = 0;
  if (inst) {
    for (let n = 1; n <= 24; n++) {
      const amt = inst[`inst_${n}_amount`];
      const dt  = inst[`inst_${n}_date`];
      const pd  = inst[`inst_${n}_paid`];
      if (amt != null && Number(amt) > 0) { instRows.push({ n, amt: Number(amt), dt, pd }); if (pd) instPaidCount++; }
    }
  }

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
<title>Purchase Report &ndash; ${sv(form.purchase_code)}</title>
<style>*{margin:0;padding:0;box-sizing:border-box;}
@page{size:A4;margin:14mm 14mm 18mm;}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#1f2937;background:#fff;line-height:1.5;}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:12px;border-bottom:3px solid ${purple};">
  <div><div style="font-size:18px;font-weight:900;color:${purple};">${companyName}</div>
  <div style="font-size:11px;font-weight:700;color:#374151;margin-top:2px;">PURCHASE REPORT</div>
  <div style="font-size:10px;color:#9ca3af;margin-top:1px;">Generated on ${now}</div></div>
  <div style="text-align:right;"><div style="font-size:18px;font-weight:800;color:#111827;">${sv(form.purchase_code)}</div>
  <div style="font-size:10px;color:#9ca3af;margin-top:2px;">Reg. Date: ${df(form.registration_date)}</div></div>
</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;margin-bottom:14px;">
  ${[['Type', TYPE_MAP[form.type]||form.type||'—'],['Category',form.purchase_category==='DIVIDED'?'Divided':'Single'],['Status',form.status||'—'],['SL No',sv(form.sl_no)],['Plot No',sv(form.plot_no)],['Payment',`${pct.toFixed(1)}% paid`]].map(([l,v])=>
    `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:4px 10px;display:inline-block;"><span style="font-size:9px;color:#9ca3af;text-transform:uppercase;">${l}: </span><span style="font-size:10px;font-weight:700;color:#374151;">${v}</span></div>`
  ).join('')}
</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
  <div>${secTitle('Property Information')}${infoBox([['Location',sv(form.location)],['SL No',sv(form.sl_no)],['Plot No',sv(form.plot_no)],['Type',TYPE_MAP[form.type]||form.type],['Category',form.purchase_category==='DIVIDED'?'Divided':'Single'],['Registration',form.full_final_completed?'Full and Final':form.attorney_completed?'Attorney':form.registration_completed?'Registered':'Pending'],['Reg. Date',df(form.registration_date)]])}</div>
  <div>${secTitle('Brokers')}${infoBox([['Purchase Broker',sv(form.purchase_broker_name||(form._purchase_broker&&form._purchase_broker.name))],['Purchase Broker Details',sv(form.purchase_broker_details)],['Sell Broker',sv(form.sell_broker_name||(form._sell_broker&&form._sell_broker.name))],['Sell Broker Details',sv(form.sell_broker_details)],['Seller Details',sv(form.seller_details)]])}</div>
</div>
<div style="margin-bottom:14px;">${secTitle('Financial Summary')}
  <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-top:none;">
    ${finRow('Purchased Area',`${sv(form.purchased_area)} ${sv(form.purchased_area_details)}`)}
    ${finRow('Purchase Price',mf(form.purchase_price))}
    ${form.global_rate?finRow('Global Rate (divisor)',sv(form.global_rate)):''}
    ${finRow('Rate per Unit',mf(c.rate))}
    ${finRow('Total Amount (Rate × Area)',mf(c.total_amount),true)}
    ${finRow('Advance Paid',mf(form.advance_paid))}
    ${totalInstPaid>0?finRow('Installments Paid',mf(totalInstPaid)):''}
    ${finRow('Balance to Pay',mf(effectiveBal),true)}
  </table>
</div>
${opts.costBreakdown !== false && (form.brokerage||form.extra_expenses||form.registration_charges||form.extra_income)?`
<div style="margin-bottom:14px;">${secTitle('Cost Breakdown')}
  <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-top:none;">
    ${form.brokerage?finRow('Brokerage',mf(form.brokerage)):''}
    ${form.extra_expenses?finRow('Extra Expenses',mf(form.extra_expenses)):''}
    ${form.registration_charges?finRow('Registration Charges',mf(form.registration_charges)):''}
    ${form.extra_income?finRow('Extra Income (−)',mf(form.extra_income)):''}
    ${finRow('Total Cost',mf(c.total_cost+totalInstPaid),true)}
  </table>
</div>`:''}
${instRows.length>0?`
<div style="margin-bottom:14px;">${secTitle(`Installments (${instPaidCount}/${instRows.length} paid &middot; Total: ${mf(totalInstPaid)})`)}
  <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-top:none;font-size:11px;">
    <tr style="background:#f9fafb;">
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">#</th>
      <th style="padding:5px 10px;text-align:right;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Amount</th>
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Due Date</th>
      <th style="padding:5px 10px;text-align:center;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Status</th>
    </tr>
    ${instRows.map(r=>`<tr style="${r.pd?'background:#f0fdf4;':''}"><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;color:#6b7280;">${r.n}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;text-align:right;font-family:monospace;font-weight:600;">${mf(r.amt)}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;color:#374151;">${df(r.dt)}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;text-align:center;font-weight:700;color:${r.pd?'#059669':'#f59e0b'};">${r.pd?'&#10003; Paid':'Pending'}</td></tr>`).join('')}
  </table>
</div>`:''}
${inventory&&inventory.length>0?`
<div style="margin-bottom:14px;">${secTitle(`Inventory Units (${inventory.length})`)}
  <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-top:none;font-size:11px;">
    <tr style="background:#f9fafb;">
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Code</th>
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Plot No</th>
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Type</th>
      <th style="padding:5px 10px;text-align:right;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Area</th>
      <th style="padding:5px 10px;text-align:right;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Rate</th>
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Status</th>
    </tr>
    ${inventory.map(u=>{const fa=parseFloat(u.front_area)||0,ba=parseFloat(u.back_area)||0;const area=fa&&ba?`${parseFloat((fa*(ba/9)).toFixed(4))} ${u.front_area_details||''}`.trim():(u.area?`${u.area} ${u.area_unit||''}`.trim():'—');return`<tr><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;font-family:monospace;font-weight:600;color:${purple};">${u.inventory_code||`INV-${String(u.id).padStart(4,'0')}`}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;">${sv(u.plot_no)}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;">${u.type||'—'}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;text-align:right;">${area}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;text-align:right;font-family:monospace;">${u.rate?`&#8377;${Number(u.rate).toLocaleString('en-IN')}`:'—'}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;">${u.status||'—'}</td></tr>`;}).join('')}
  </table>
</div>`:''}
${(form.comments||form.other_details||form.advance_payment_details||form.instalment_details||form.registration_details)?`
<div style="margin-bottom:14px;">${secTitle('Notes & Details')}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:10px;font-size:11px;color:#374151;line-height:1.7;">
    ${form.advance_payment_details?`<p><strong>Advance Details:</strong> ${sv(form.advance_payment_details)}</p>`:''}
    ${form.instalment_details?`<p><strong>Instalment Details:</strong> ${sv(form.instalment_details)}</p>`:''}
    ${form.registration_details?`<p><strong>Registration Details:</strong> ${sv(form.registration_details)}</p>`:''}
    ${form.comments?`<p><strong>Comments:</strong> ${sv(form.comments)}</p>`:''}
    ${form.other_details?`<p><strong>Other:</strong> ${sv(form.other_details)}</p>`:''}
  </div>
</div>`:''}
<div style="margin-top:20px;padding-top:8px;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;color:#9ca3af;font-size:9px;">
  <span>System-generated report. ${sv(form.purchase_code)}</span><span>Confidential &middot; ${companyName}</span>
</div>
<script>window.onload=function(){window.print();}</script>
</body></html>`;
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function PurchaseRecordPage() {
  useAuth();
  const router      = useRouter();
  const params      = useParams();
  const { can, me } = usePermissions();

  const [form,      setForm]      = useState(EMPTY);
  const [original,  setOriginal]  = useState(EMPTY);
  const [inventory, setInventory] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [editing,   setEditing]   = useState(false);
  const [saving,    setSaving]    = useState(false);
  const [deleting,  setDeleting]  = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [saved,     setSaved]     = useState(false);
  const [error,     setError]     = useState('');
  const [showDel,       setShowDel]       = useState(false);
  const [showArch,      setShowArch]      = useState(false);
  const [showAddUnit,   setShowAddUnit]   = useState(false);
  const [editingUnit,   setEditingUnit]   = useState(null);
  const [deletingUnit,  setDeletingUnit]  = useState(null);
  const [unitDeleting,  setUnitDeleting]  = useState(false);
  const [actMenu,       setActMenu]       = useState(false);
  const [totalInstPaid, setTotalInstPaid] = useState(0);
  // Bank / Cash / Adjustment split of the instalments: { byN, totals }
  const [modes, setModes] = useState(null);
  const loadModes = useCallback(() => apiGet(`/purchases/${params.id}/installments/modes`).then(setModes).catch(() => setModes(null)), [params.id]);
  useEffect(() => { loadModes(); }, [loadModes]);
  const [driveActive,   setDriveActive]   = useState(false);
  const [showPdfModal,  setShowPdfModal]  = useState(false);
  const [pdfOpts,       setPdfOpts]       = useState({ costBreakdown: true });

  const canEdit            = can('PURCHASE_EDIT')   || me?.is_system;
  const canDelete          = can('PURCHASE_DELETE') || me?.is_system;
  const canCreateInventory = can('INVENTORY_CREATE') || me?.is_system;
  const canEditInventory   = can('INVENTORY_EDIT')   || me?.is_system;
  const canDeleteInventory = can('INVENTORY_DELETE') || me?.is_system;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, instData] = await Promise.all([
        apiGet(`/purchases/${params.id}`),
        apiGet(`/purchases/${params.id}/installments`).catch(() => null),
      ]);
      const flat = {
        ...EMPTY, ...data,
        _purchase_broker: data.purchase_broker_name ? { name: data.purchase_broker_name } : null,
        _sell_broker:     data.sell_broker_name     ? { name: data.sell_broker_name }     : null,
        registration_date:    data.registration_date ? data.registration_date.split('T')[0] : '',
        purchased_area:       data.purchased_area       != null ? String(data.purchased_area)       : '',
        purchase_price:       data.purchase_price       != null ? String(data.purchase_price)       : '',
        global_rate:          data.global_rate          != null ? String(data.global_rate)          : '',
        rate:                 data.rate                 != null ? String(data.rate)                 : '',
        advance_paid:         data.advance_paid         != null ? String(data.advance_paid)         : '',
        brokerage:            data.brokerage            != null ? String(data.brokerage)            : '',
        extra_expenses:       data.extra_expenses       != null ? String(data.extra_expenses)       : '',
        registration_charges:                data.registration_charges                != null ? String(data.registration_charges)                : '',
        extra_income:                        data.extra_income                        != null ? String(data.extra_income)                        : '',
        _advSplit: splitFromRow(data, ADVANCE_COLS),
      };
      setForm(flat);
      setOriginal(flat);
      setInventory(data.inventory || []);
      if (instData) setTotalInstPaid(instData.total_paid || 0);
    } catch (e) { setError(e.message || 'Failed to load'); }
    finally     { setLoading(false); }
  }, [params.id]);

  useEffect(() => { load(); }, [load]);

  // Additional costs as payment logs: the server sends back the new totals, which are
  // copied into the form (and the saved copy) so Total Cost, the PDF etc. update at once.
  const [charges, setCharges] = useState(null);
  const applyCharges = useCallback((d) => {
    if (!d) return;
    setCharges({ entries: d.entries, totals: d.totals });
    if (d.purchase) {
      const patch = Object.fromEntries(Object.entries(d.purchase).map(([k, v]) => [k, v == null ? '' : String(v)]));
      setForm(p => ({ ...p, ...patch }));
      setOriginal(p => ({ ...p, ...patch }));
    }
  }, []);
  useEffect(() => {
    apiGet(`/purchases/${params.id}/charges`).then(applyCharges).catch(() => setCharges(null));
  }, [params.id, applyCharges]);
  const ledger = charges ? {
    endpoint: `/purchases/${params.id}/charges`, data: charges, canEdit, onChange: applyCharges,
    labels: { brokerage: 'Brokerage', extra_expenses: 'Extra Expenses', registration_charges: 'Reg. Charges', extra_income: 'Extra Income' },
  } : null;
  // Payment log when loaded; the plain box only if the log could not be loaded
  const costField = (label, field) => ledger
    ? <div><Label>{label}</Label><ChargeField field={field} ledger={ledger} /></div>
    : <FInput label={label} value={form[field]} onChange={set(field)} type="number" placeholder="0" readOnly={!editing} />;
  useEffect(() => {
    apiGet('/settings/public')
      .then(s => setDriveActive(!!(s?.google_drive_enabled && s?.google_drive_configured)))
      .catch(() => {});
  }, []);

  const set = (key) => (e) => { setForm(p => ({ ...p, [key]: e.target.value })); setError(''); };

  const handleEdit    = () => { setEditing(true); setSaved(false); setError(''); };
  const handleDiscard = () => { setForm(original); setEditing(false); setError(''); };
  const handleSave    = async () => {
    // Advance: Bank / Cash / Adjustment needed when the advance changes or a box is ticked
    const advChanged = Math.abs(Number(form.advance_paid || 0) - Number(original.advance_paid || 0)) > 0.001;
    let advBody = {};
    if (advChanged || hasSplit(form._advSplit)) {
      const err = splitError(form._advSplit, form.advance_paid);
      if (err) { setError(`Advance Paid: ${err}`); return; }
      advBody = splitPayload(form._advSplit, form.advance_paid, ADVANCE_COLS);
    }
    setSaving(true); setError('');
    try {
      const { _advSplit, advance_bank, advance_cash, advance_adjustment, ...rest } = form;
      await apiPut(`/purchases/${params.id}`, { ...rest, ...advBody });
      setOriginal(form); setEditing(false); setSaved(true);
      await load(); loadModes();
    } catch (e) { setError(e.message || 'Failed to save'); }
    finally     { setSaving(false); }
  };
  const handleDeleteUnit = async () => {
    setUnitDeleting(true);
    try { await apiDelete(`/inventory/${deletingUnit.id}`); setDeletingUnit(null); load(); }
    catch (e) { setError(e.message); }
    finally { setUnitDeleting(false); }
  };

  const handleArchive = async () => {
    setArchiving(true);
    try { await apiPatch(`/purchases/${params.id}/archive`); router.push('/dashboard/purchases'); }
    catch (e) { setError(e.message); setArchiving(false); setShowArch(false); }
  };
  const handleDelete = async () => {
    setDeleting(true);
    try { await apiDelete(`/purchases/${params.id}`); router.push('/dashboard/purchases'); }
    catch (e) { setError(e.message); setDeleting(false); setShowDel(false); }
  };

  const handleExportPDF = () => setShowPdfModal(true);

  const doExportPDF = async (opts) => {
    setShowPdfModal(false);
    const w = window.open('', '_blank');
    if (!w) return;
    let companyName = 'Company';
    try { const s = await apiGet('/settings/public'); if (s?.company_name) companyName = s.company_name; } catch { /* default */ }
    const snap = computed(form);
    const html = generatePurchaseReportHTML(form, snap, totalInstPaid, inventory, companyName, opts);
    w.document.write(html);
    w.document.close();
  };

  const c        = computed(form);
  const stageIdx = getStageIndex(form, c, totalInstPaid);
  const title    = form.plot_no ? `Plot ${form.plot_no}` : form.sl_no ? `SL ${form.sl_no}` : `Purchase #${params.id}`;
  // Include paid installments in balance, progress, and total cost
  const isArchived         = form.archived === true;
  const effectiveBalance  = Math.max(0, c.balance_to_pay - totalInstPaid);
  const effectivePct      = c.total_amount > 0 ? Math.min(100, ((c.total_amount - effectiveBalance) / c.total_amount) * 100) : 0;
  const effectiveTotalCost = c.total_cost + totalInstPaid;
  const pct      = effectivePct;
  const barColor = pct >= 100 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#875A7B';

  const INV_STATUS = {
    AVAILABLE:  'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    RESERVED:   'bg-amber-50   text-amber-700   ring-1 ring-amber-200',
    SOLD:       'bg-blue-50    text-blue-700    ring-1 ring-blue-200',
    REGISTERED: 'bg-violet-50  text-violet-700  ring-1 ring-violet-200',
  };
  const INV_TYPE = {
    PLOT:      'bg-violet-50  text-violet-700',
    SHOP:      'bg-blue-50    text-blue-700',
    LAND:      'bg-emerald-50 text-emerald-700',
    FLAT:      'bg-orange-50  text-orange-700',
    PLOT_WIRE: 'bg-purple-50  text-purple-700',
    SHOP_WIRE: 'bg-indigo-50  text-indigo-700',
    SCO:     'bg-cyan-50  text-cyan-700',
    HOUSE:     'bg-amber-50  text-amber-700',
  };

  // ── Skeleton ──
  if (loading) return (
    <div className="flex flex-col h-full bg-[#F4F5F7]">
      <div className="bg-white border-b border-gray-200 px-5 py-2.5 flex items-center gap-3">
        {[24, 16, 32].map((w, i) => <div key={i} className={`h-4 w-${w} bg-gray-100 rounded animate-pulse`} />)}
      </div>
      <div className="flex-1 p-4 space-y-4 max-w-7xl mx-auto w-full">
        <div className="h-28 bg-white rounded-xl border border-gray-200 animate-pulse" />
        <div className="grid grid-cols-5 gap-3">{Array(5).fill(0).map((_, i) => <div key={i} className="h-20 bg-white rounded-xl border animate-pulse" />)}</div>
        <div className="grid grid-cols-3 gap-4">{Array(6).fill(0).map((_, i) => <div key={i} className="h-32 bg-white rounded-xl border animate-pulse" />)}</div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-[#F4F5F7]">

      {/* ── PDF Options Modal ── */}
      {showPdfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm mx-4 p-6">
            <h2 className="text-base font-semibold text-gray-800 mb-1">PDF Options</h2>
            <p className="text-xs text-gray-900 mb-4">Choose which sections to include in the PDF.</p>
            <div className="space-y-3 mb-6">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input type="checkbox" className="w-4 h-4 rounded accent-[#875A7B]"
                  checked={pdfOpts.costBreakdown}
                  onChange={e => setPdfOpts(p => ({ ...p, costBreakdown: e.target.checked }))} />
                <span className="text-sm text-gray-900">Cost Breakdown <span className="text-gray-900 text-xs">(Brokerage, Extra Expenses, Registration Charges, Extra Income)</span></span>
              </label>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowPdfModal(false)}
                className="px-4 py-2 text-sm rounded-lg border border-gray-200 text-gray-900 hover:bg-gray-50 transition">
                Cancel
              </button>
              <button onClick={() => doExportPDF(pdfOpts)}
                className="px-4 py-2 text-sm rounded-lg bg-[#875A7B] text-white hover:bg-[#6d4a63] transition font-medium">
                Generate PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Top bar ── */}
      <div className="bg-white border-b border-gray-200 shadow-sm shrink-0">
        <div className="flex items-center gap-3 px-5 py-2.5 flex-wrap">
          <nav className="flex items-center gap-1 text-sm w-full sm:w-auto sm:flex-1 min-w-0">
            <Link href="/dashboard/purchases" className="text-[#875A7B] hover:text-[#6d4a63] font-medium transition shrink-0">Purchases</Link>
            <svg className="w-4 h-4 text-gray-900 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
            {form.purchase_code && (
              <span className="font-mono text-xs font-bold text-[#875A7B] bg-[#875A7B]/10 px-2 py-0.5 rounded shrink-0 mr-1">{form.purchase_code}</span>
            )}
            <span className="text-gray-800 font-semibold truncate">{title}</span>
          </nav>
          <div className="hidden lg:block"><StatusPipeline current={stageIdx} /></div>
          {saved && !editing && (
            <span className="text-xs text-emerald-600 flex items-center gap-1 shrink-0">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>Saved
            </span>
          )}
          {isArchived && (
            <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full shrink-0">Archived</span>
          )}
          <div className="flex items-center gap-2 shrink-0">
            {editing ? (
              <>
                <button onClick={handleDiscard} disabled={saving}
                  className="h-8 px-4 text-sm border border-gray-200 rounded text-gray-900 hover:bg-gray-50 transition disabled:opacity-50">Discard</button>
                <button onClick={handleSave} disabled={saving}
                  className="h-8 px-5 text-sm rounded text-white font-medium transition disabled:opacity-60" style={{ backgroundColor: '#875A7B' }}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                {canEdit && (
                  <button onClick={handleEdit}
                    className="h-8 px-4 text-sm border border-[#875A7B] rounded text-[#875A7B] hover:bg-[#875A7B]/5 transition font-medium">Edit</button>
                )}
                <button onClick={handleExportPDF}
                  className="h-8 px-3 text-sm border border-gray-200 rounded text-gray-900 hover:bg-gray-50 transition flex items-center gap-1.5">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                  PDF
                </button>
                <div className="relative">
                  <button onClick={() => setActMenu(v => !v)}
                    className="h-8 px-3 text-sm border border-gray-200 rounded text-gray-900 hover:bg-gray-50 transition flex items-center gap-1">
                    Action <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                  </button>
                  {actMenu && (
                    <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-200 rounded-lg shadow-lg z-30 py-1">
                      <Link href="/dashboard/purchases/new" onClick={() => setActMenu(false)} className="block px-4 py-2 text-sm text-gray-900 hover:bg-gray-50">New Purchase</Link>
                      {canDelete && !isArchived && <>
                        <div className="border-t border-gray-100 my-1" />
                        <button onClick={() => { setActMenu(false); setShowArch(true); }} className="w-full text-left px-4 py-2 text-sm text-amber-600 hover:bg-amber-50">Archive</button>
                      </>}
                      {canDelete && isArchived && <>
                        <div className="border-t border-gray-100 my-1" />
                        <button onClick={() => { setActMenu(false); setShowDel(true); }} className="w-full text-left px-4 py-2 text-sm text-red-500 hover:bg-red-50">Delete</button>
                      </>}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        {error && (
          <div className="mx-4 mb-2 px-3 py-2 bg-red-50 border border-red-200 rounded text-red-600 text-sm flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            {error}
            <button onClick={() => setError('')} className="ml-auto"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg></button>
          </div>
        )}
      </div>

      {/* ── Body ── */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="max-w-7xl mx-auto space-y-4">

          {/* ── Identity header ── */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 sm:px-6 py-4 flex flex-wrap lg:flex-nowrap items-center gap-4">
            {/* Icon */}
            <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: '#875A7B' }}>
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
            </div>
            <div className="flex-1 min-w-[200px]">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold text-gray-900">{title}</h1>
                {form.location && <span className="text-sm text-gray-900 flex items-center gap-1"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>{form.location}</span>}
              </div>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ring-1 ${TYPE_RING[form.type] || TYPE_RING.PLOT}`}>{TYPE_MAP[form.type] || form.type}</span>
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ring-1 ${form.purchase_category === 'DIVIDED' ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-gray-50 text-gray-900 ring-gray-200'}`}>
                  {form.purchase_category === 'DIVIDED' ? 'Divided' : 'Single'}
                </span>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ring-1 ${form.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-gray-100 text-gray-900 ring-gray-200'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${form.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                  {form.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                </span>
                {editing && <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-700 ring-1 ring-amber-200">Editing</span>}
                {(() => {
                  if (form.full_final_completed)
                    return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-violet-50 text-violet-700 ring-1 ring-violet-200">Current Status: Full &amp; Final Settlement</span>;
                  if (form.attorney_completed)
                    return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200">Current Status: Attorney Completed</span>;
                  if (form.registration_completed)
                    return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700 ring-1 ring-blue-200">Current Status: Registration Completed</span>;
                  if (form.registration_date)
                    return <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-orange-50 text-orange-700 ring-1 ring-orange-200">Current Status: Registered {fmtDate(form.registration_date)}</span>;
                  return null;
                })()}
              </div>
            </div>
            {/* Bank / Cash / Adjustment: advance + instalments */}
            {modes && (
              <div className="w-full lg:w-auto lg:min-w-[340px] shrink-0">
                <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest mb-1" title="Advance + instalments">Paid via</p>
                <ModeTotals totals={modes.totals} compact unclassified={modes.unclassified} />
              </div>
            )}
            {/* Mobile pipeline */}
            <div className="flex lg:hidden w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0"><StatusPipeline current={stageIdx} /></div>
          </div>

          {/* ── KPI stat cards ── */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Amount',  value: fmtINR(c.total_amount),   sub: 'Rate × Area',      color: 'text-gray-900',    bg: 'bg-white' },
              { label: 'Total Paid (Adv + Inst)', value: fmtINR(Number(form.advance_paid || 0) + totalInstPaid), sub: 'Advance + instalments paid', color: 'text-[#875A7B]', bg: 'bg-white' },
              { label: 'Balance to Pay',value: fmtINR(effectiveBalance), sub: 'After advance & instalments', color: 'text-amber-600', bg: 'bg-white' },
              { label: '% Paid',        value: `${pct.toFixed(1)}%`,     sub: 'Payment progress',  color: pct >= 100 ? 'text-emerald-600' : 'text-gray-900', bg: 'bg-white' },
              { label: 'Total Cost',    value: fmtINR(effectiveTotalCost), sub: 'Adv+Inst+Brok+Exp−Inc', color: 'text-slate-700', bg: 'bg-white' },
            ].map(({ label, value, sub, color, bg }) => (
              <div key={label} className={`${bg} rounded-xl border border-gray-200 shadow-sm px-4 py-3`}>
                <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest mb-1">{label}</p>
                <p className={`text-lg font-bold ${color} leading-tight`}>{value}</p>
                <p className="text-[11px] text-gray-900 mt-0.5">{sub}</p>
              </div>
            ))}
          </div>

          {/* ── Comments (entered under Status on the purchase form) ── */}
          {form.comments && form.comments !== 'null' && (
            <div className="bg-amber-50 rounded-xl border border-amber-200 shadow-sm px-5 py-3">
              <p className="text-[10px] font-bold text-amber-800 uppercase tracking-widest mb-1">Comments</p>
              <p className="text-sm font-medium text-gray-900 whitespace-pre-wrap leading-relaxed">{form.comments}</p>
            </div>
          )}

          {/* ── Payment progress bar ── */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-5 py-3">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-gray-900 uppercase tracking-wider">Payment Progress</span>
              <span className="font-bold" style={{ color: barColor }}>{pct.toFixed(1)}% paid</span>
            </div>
            <div className="bg-gray-100 rounded-full h-2.5">
              <div className="h-2.5 rounded-full transition-all duration-500" style={{ width: `${pct}%`, backgroundColor: barColor }} />
            </div>
            <div className="flex justify-between text-[11px] text-gray-900 mt-1.5">
              <span>₹0</span>
              <span className="text-amber-600 font-medium">{fmtINR(effectiveBalance)} remaining</span>
              <span>{fmtINR(c.total_amount)}</span>
            </div>
          </div>

          {/* ── Main card grid ── */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">

            {/* ── Row 1: Property Info | Area & Rate | Payment ── */}

            {/* Left column: Property Information */}
            <div className="space-y-4">
            {/* Property Information */}
            <Card title="Property Information">
              <div className="grid grid-cols-2 gap-x-5 gap-y-4">
                {form.purchase_code && (
                  <div className="col-span-full">
                    <Label>Purchase Code</Label>
                    <p className="text-sm font-bold font-mono text-[#875A7B]">{form.purchase_code}</p>
                  </div>
                )}
                <FSelect label="Category" value={form.purchase_category} onChange={set('purchase_category')} readOnly={!editing}>
                  <option value="SINGLE">Single</option>
                  <option value="DIVIDED">Divided</option>
                </FSelect>
                <FSelect label="Type" value={form.type} onChange={set('type')} readOnly={!editing}>
                  <option value="PLOT">Plot</option>
                  <option value="LAND">Land</option>
                  <option value="SHOP">Shop</option>
                  <option value="SCO">S.C.O</option>
                  <option value="FLAT">Flat</option>
                  <option value="HOUSE">House</option>
                </FSelect>
                <FSelect label="Status" value={form.status} onChange={set('status')} readOnly={!editing}>
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </FSelect>
                {editing && (
                  <div className="col-span-full">
                    <FTextarea label="Comments" value={form.comments} onChange={set('comments')} placeholder="Comments about this purchase — shown at the top of this page…" rows={5} readOnly={false} />
                  </div>
                )}
                <FInput label="SL No" value={form.sl_no} onChange={set('sl_no')} placeholder="e.g. SL-001" readOnly={!editing} />
                <div className="col-span-full">
                  <FInput label="Location" value={form.location} onChange={set('location')} placeholder="City / Area / Survey No" readOnly={!editing} />
                </div>
              </div>
            </Card>
            </div>

            {/* Area & Rate */}
            <Card title="Area &amp; Rate">
              <div className="grid grid-cols-2 gap-x-5 gap-y-4">
                <FInput label="Purchased Area" value={form.purchased_area} onChange={set('purchased_area')} type="number" placeholder="0" readOnly={!editing} />
                <FSelect label="Area Unit" value={form.purchased_area_details} onChange={set('purchased_area_details')} readOnly={!editing}>
                  <option value="gaj">Gaj</option>
                  <option value="acres">Acres</option>
                  <option value="bigha">Bigha</option>
                </FSelect>
                <FInput label="Plot No" value={form.plot_no} onChange={set('plot_no')} placeholder="e.g. P-42" readOnly={!editing} />
                <FInput label="Purchase Price (₹)" value={form.purchase_price} onChange={set('purchase_price')} type="number" placeholder="0" readOnly={!editing} />
                <FInput label="Global Rate (divisor)" value={form.global_rate} onChange={set('global_rate')} type="number" placeholder="0" readOnly={!editing} />
                <div>
                  <Label>Rate (per unit) = Purchase Price ÷ Global Rate</Label>
                  <div className="min-h-[32px] px-3 py-1.5 bg-amber-50 border border-amber-200 rounded text-sm font-semibold text-amber-700 tabular-nums">
                    {c.rate ? fmtINR(c.rate) : <span className="font-normal text-gray-900">—</span>}
                  </div>
                </div>
                <div className="col-span-full">
                  <FInput label="Rate Details" value={form.rate_details} onChange={set('rate_details')} placeholder="Per sq.ft / sq.yd" readOnly={!editing} />
                </div>
                <div className="col-span-full rounded-lg border px-4 py-3" style={{ backgroundColor: '#875A7B12', borderColor: '#875A7B30' }}>
                  <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest">Total Amount</p>
                  <p className="text-xl font-bold mt-0.5" style={{ color: '#875A7B' }}>{fmtINR(c.total_amount)}</p>
                  {!editing && form.total_amount_details && form.total_amount_details !== 'null' && <p className="text-xs text-gray-900 mt-0.5">{form.total_amount_details}</p>}
                </div>
                {editing && (
                  <div className="col-span-full">
                    <FInput label="Total Amount Notes" value={form.total_amount_details} onChange={set('total_amount_details')} placeholder="Notes or breakdown" readOnly={false} />
                  </div>
                )}
              </div>
            </Card>

            {/* Payment */}
            <Card title="Payment">
              <div className="space-y-4">
                <div>
                  <FInput label="Advance Paid (₹)" value={form.advance_paid} onChange={set('advance_paid')} type="number" placeholder="0" readOnly={!editing} />
                  {!editing
                    ? <SplitText row={form} cols={ADVANCE_COLS} className="mt-1 text-[11px] font-semibold text-gray-700" />
                    : Number(form.advance_paid) > 0 && (
                      <div className="mt-1.5">
                        <SplitPicker split={form._advSplit} onChange={sp => setForm(p => ({ ...p, _advSplit: sp }))} amount={form.advance_paid} />
                      </div>
                    )}
                </div>
                <FTextarea label="Advance Payment Details" value={form.advance_payment_details} onChange={set('advance_payment_details')} placeholder="Date, mode, cheque no..." rows={2} readOnly={!editing} />
                <div className="space-y-2 py-1">
                  <label className={`flex items-center gap-2.5 select-none ${!editing ? 'pointer-events-none' : 'cursor-pointer'}`}>
                    <input type="checkbox" checked={!!form.remaining_paid}
                      onChange={(e) => setForm(p => ({ ...p, remaining_paid: e.target.checked }))}
                      disabled={!editing} className="w-4 h-4 rounded border-gray-300 accent-[#875A7B]" />
                    <span className="text-sm font-medium text-gray-900">Pay Remaining in Installments</span>
                  </label>
                </div>

                <FTextarea label="Instalment Details" value={form.instalment_details} onChange={set('instalment_details')} placeholder="EMI schedule, dates, amounts..." rows={2} readOnly={!editing} />
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-amber-100 bg-amber-50/60 px-3 py-2.5 text-center">
                    <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest mb-0.5">Balance</p>
                    <p className="text-sm font-bold text-amber-700">{fmtINR(effectiveBalance)}</p>
                  </div>
                  <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5 text-center">
                    <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest mb-0.5">% To Pay</p>
                    <p className="text-sm font-bold text-gray-900">{(100 - pct).toFixed(1)}%</p>
                  </div>
                </div>
              </div>
            </Card>

            {/* ── Row 2: Seller & Broker | Additional Costs | Registration ── */}
            <div className="lg:col-span-3 grid grid-cols-1 lg:grid-cols-[1fr_2fr_1fr] gap-4 items-start">

            {/* Seller & Broker */}
            <Card title="Seller &amp; Broker">
              <div className="space-y-4">
                <FTextarea label="Seller Details" value={form.seller_details} onChange={set('seller_details')} placeholder="Name, address, contact..." rows={2} readOnly={!editing} />
                <div>
                  <Label>Purchase Broker Name</Label>
                  {!editing ? (
                    <Val>{form.purchase_broker_name}</Val>
                  ) : (
                    <BrokerPicker
                      value={form._purchase_broker}
                      onPick={(b) => { setForm(p => ({ ...p, purchase_broker_name: b.name, _purchase_broker: b, purchase_broker_details: [b.phone, b.email].filter(Boolean).join(' · ') })); setError(''); }}
                      onClear={() => { setForm(p => ({ ...p, purchase_broker_name: '', _purchase_broker: null, purchase_broker_details: '' })); setError(''); }}
                      excludeId={form._sell_broker?.id}
                    />
                  )}
                </div>
                <FInput label="Purchase Broker Details" value={form.purchase_broker_details} onChange={set('purchase_broker_details')} placeholder="Contact / commission" readOnly={!editing} />
                <div>
                  <Label>Sell Broker Name</Label>
                  {!editing ? (
                    <Val>{form.sell_broker_name}</Val>
                  ) : (
                    <BrokerPicker
                      value={form._sell_broker}
                      onPick={(b) => { setForm(p => ({ ...p, sell_broker_name: b.name, _sell_broker: b, sell_broker_details: [b.phone, b.email].filter(Boolean).join(' · ') })); setError(''); }}
                      onClear={() => { setForm(p => ({ ...p, sell_broker_name: '', _sell_broker: null, sell_broker_details: '' })); setError(''); }}
                      excludeId={form._purchase_broker?.id}
                    />
                  )}
                </div>
                <FInput label="Sell Broker Details" value={form.sell_broker_details} onChange={set('sell_broker_details')} placeholder="Contact / commission" readOnly={!editing} />
              </div>
            </Card>

            {/* Additional Costs */}
            <Card title="Additional Costs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4 items-start">
                {costField('Brokerage (₹)', 'brokerage')}
                <FTextarea label="Brokerage Details" value={form.brokerage_details} onChange={set('brokerage_details')} placeholder="Notes" rows={4} readOnly={!editing} />
                {costField('Extra Expenses (₹)', 'extra_expenses')}
                <FTextarea label="Extra Expenses Details" value={form.extra_expenses_details} onChange={set('extra_expenses_details')} placeholder="Notes" rows={4} readOnly={!editing} />
                {costField('Reg. Charges (₹)', 'registration_charges')}
                <FTextarea label="Reg. Charges Details" value={form.registration_charges_details} onChange={set('registration_charges_details')} placeholder="Notes" rows={4} readOnly={!editing} />
                {costField('Extra Income (₹)', 'extra_income')}
                <FTextarea label="Extra Income Details" value={form.extra_income_details} onChange={set('extra_income_details')} placeholder="Notes" rows={4} readOnly={!editing} />
              </div>
              <div className="mt-4 rounded-lg border border-amber-100 bg-amber-50/60 px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div>
                  <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest">Total Cost</p>
                  <p className="text-[11px] text-gray-900 mt-0.5">Adv + Inst + Brok + Exp + Reg − Income</p>
                </div>
                <p className="text-xl font-bold text-amber-700 whitespace-nowrap">{fmtINR(effectiveTotalCost)}</p>
              </div>
            </Card>

            {/* Registration + Notes stacked */}
            <div className="space-y-4">
              <Card title="Registration">
                <div className="space-y-4">
                  <FInput label="Registration Date (Target)" value={form.registration_date} onChange={set('registration_date')} type="date" readOnly={!editing} />
                  <FTextarea label="Registration Details" value={form.registration_details} onChange={set('registration_details')} placeholder="Survey no, document no..." rows={2} readOnly={!editing} />
                  <div className="flex flex-wrap gap-5">
                    <label className={`flex items-center gap-2.5 select-none ${!editing ? 'pointer-events-none' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        checked={!!form.registration_completed}
                        onChange={(e) => setForm(p => ({ ...p, registration_completed: e.target.checked }))}
                        disabled={!editing}
                        className="w-4 h-4 rounded border-gray-300 accent-emerald-600"
                      />
                      <span className={`text-sm font-semibold ${form.registration_completed ? 'text-emerald-700' : 'text-gray-900'}`}>
                        Registration Completed
                      </span>
                    </label>
                    <label className={`flex items-center gap-2.5 select-none ${!editing ? 'pointer-events-none' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        checked={!!form.attorney_completed}
                        onChange={(e) => setForm(p => ({ ...p, attorney_completed: e.target.checked }))}
                        disabled={!editing}
                        className="w-4 h-4 rounded border-gray-300 accent-blue-600"
                      />
                      <span className={`text-sm font-semibold ${form.attorney_completed ? 'text-blue-700' : 'text-gray-900'}`}>
                        Attorney Completed
                      </span>
                    </label>
                    <label className={`flex items-center gap-2.5 select-none ${!editing ? 'pointer-events-none' : 'cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        checked={!!form.full_final_completed}
                        onChange={(e) => setForm(p => ({ ...p, full_final_completed: e.target.checked }))}
                        disabled={!editing}
                        className="w-4 h-4 rounded border-gray-300 accent-violet-600"
                      />
                      <span className={`text-sm font-semibold ${form.full_final_completed ? 'text-violet-700' : 'text-gray-900'}`}>
                        Full and Final Completed
                      </span>
                    </label>
                  </div>
                </div>
              </Card>
              <Card title="Notes">
                <FTextarea label="Other Details" value={form.other_details} onChange={set('other_details')} placeholder="Any additional notes..." rows={4} readOnly={!editing} />
              </Card>
            </div>

            </div>{/* end row-2 sub-grid */}

            {/* ── Row 3: Installment Schedule (full width, conditional) ── */}
            {form.remaining_paid && (
              <div className="lg:col-span-3">
                <PurchaseInstallmentPanel purchaseId={params.id} canEdit={canEdit} onTotalPaidChange={setTotalInstPaid} modes={modes} onModesChange={loadModes} />
              </div>
            )}

          </div>

          {/* ── Inventory Units ── */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <p className="text-xs font-bold text-gray-900 uppercase tracking-widest">Inventory Units</p>
                {inventory.length > 0 && (
                  <span className="bg-[#875A7B]/10 text-[#875A7B] text-xs font-bold px-2 py-0.5 rounded-full">{inventory.length}</span>
                )}
              </div>
              {canCreateInventory && (form.purchase_category === 'DIVIDED' || inventory.length === 0) && (
                <button onClick={() => setShowAddUnit(true)}
                  className="h-7 px-3 text-xs border border-[#875A7B] rounded text-[#875A7B] hover:bg-[#875A7B]/5 transition font-medium flex items-center gap-1">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                  Add Unit
                </button>
              )}
            </div>

            {inventory.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <div className="w-12 h-12 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-center mx-auto mb-3">
                  <svg className="w-6 h-6 text-gray-900" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                  </svg>
                </div>
                <p className="text-sm text-gray-900 font-medium">No inventory units linked</p>
                <>
                  <p className="text-xs text-gray-900 mt-1">
                    {form.purchase_category === 'DIVIDED' ? 'Add sub-units for this divided purchase.' : 'Add the inventory unit for this purchase.'}
                  </p>
                  {canCreateInventory && (
                    <button onClick={() => setShowAddUnit(true)}
                      className="mt-3 text-sm text-[#875A7B] hover:underline">+ Add first unit</button>
                  )}
                </>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50/60 border-b border-gray-100">
                      {['Unit', 'Plot No', 'Facing', 'SL No', 'Location', 'Front Area', 'Area', 'Plot Rate', 'Status', ''].map(h => (
                        <th key={h} className="px-4 py-2 text-left text-[10px] font-bold text-gray-900 uppercase tracking-widest whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {inventory.map(inv => (
                      <tr key={inv.id} onClick={() => router.push(`/dashboard/inventory/${inv.id}`)}
                        className="hover:bg-gray-50 cursor-pointer transition">
                        <td className="px-4 py-3">
                          <span className="block font-mono text-xs font-bold text-[#875A7B] bg-[#875A7B]/10 px-1.5 py-0.5 rounded w-fit mb-1 whitespace-nowrap">
                            {inv.inventory_code || `INV-${String(inv.id).padStart(4,'0')}`}
                          </span>
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap ${INV_TYPE[inv.type] || 'bg-gray-100 text-gray-900'}`}>
                            {UNIT_TYPE_LABEL[inv.type] || inv.type}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-gray-900 whitespace-nowrap">{inv.plot_no || '—'}</td>
                        <td className="px-4 py-3 text-gray-900 text-xs">{inv.facing || '—'}</td>
                        <td className="px-4 py-3 text-gray-900 text-xs">{inv.sl_no || '—'}</td>
                        <td className="px-4 py-3 text-gray-900 text-xs max-w-[120px]">
                          <span className="truncate block">{inv.location || '—'}</span>
                        </td>
                        <td className="px-4 py-3 text-gray-900 text-xs whitespace-nowrap">
                          {inv.front_area
                            ? `${fmtNum(inv.front_area)}${inv.front_area_details ? ` ${inv.front_area_details}` : ''}`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-gray-900">
                          {inv.area
                            ? `${fmtNum(inv.area)}${inv.area_unit ? ` ${inv.area_unit}` : ''}`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-gray-900 whitespace-nowrap">
                          {inv.rate != null ? <span className="font-semibold text-[#875A7B]">₹{fmtNum(inv.rate)}</span> : <span className="text-gray-900">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${INV_STATUS[inv.status] || INV_STATUS.AVAILABLE}`}>
                            {inv.status}
                          </span>
                        </td>
                        <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                          {(inv.status === 'SOLD' || inv.status === 'RESERVED' || inv.status === 'REGISTERED') ? (
                            <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded whitespace-nowrap flex items-center gap-1 w-fit">
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
                              Locked — {inv.status}
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              {canEditInventory && (
                                <button onClick={() => setEditingUnit(inv)}
                                  className="h-7 px-2.5 text-xs border border-gray-200 rounded text-gray-900 hover:border-[#875A7B] hover:text-[#875A7B] transition flex items-center gap-1">
                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                                  Edit
                                </button>
                              )}
                              {canDeleteInventory && (
                                <button onClick={() => setDeletingUnit(inv)}
                                  className="h-7 px-2.5 text-xs border border-gray-200 rounded text-gray-900 hover:border-red-400 hover:text-red-500 transition flex items-center gap-1">
                                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                  Delete
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>


          {/* ── Sticky edit save bar ── */}
          {editing && (
            <div className="sticky bottom-4 flex justify-center">
              <div className="bg-white rounded-xl shadow-xl border border-gray-200 px-5 py-3 flex items-center gap-4">
                <span className="text-xs text-gray-900 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  Unsaved changes
                </span>
                <button onClick={handleDiscard} disabled={saving}
                  className="text-sm px-4 h-8 border border-gray-200 rounded text-gray-900 hover:bg-gray-50 transition disabled:opacity-50">Discard</button>
                <button onClick={handleSave} disabled={saving}
                  className="text-sm px-6 h-8 rounded text-white font-semibold transition disabled:opacity-60" style={{ backgroundColor: '#875A7B' }}>
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          )}

          {/* ── Documents ── */}
          {driveActive && (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <DocumentsPanel
                entityType="purchase"
                entityId={Number(params.id)}
                canUpload={canEdit}
                canDelete={canDelete}
              />
            </div>
          )}

        </div>
      </div>

      <ArchiveModal open={showArch} onClose={() => setShowArch(false)} onConfirm={handleArchive} archiving={archiving} />
      <DeleteModal open={showDel} onClose={() => setShowDel(false)} onConfirm={handleDelete} deleting={deleting} />

      <AddUnitModal
        open={showAddUnit}
        onClose={() => setShowAddUnit(false)}
        purchase={{ ...form, id: Number(params.id) }}
        inventory={inventory}
        onCreated={() => { setShowAddUnit(false); load(); }}
        onCreatedAndNext={() => load()}
      />

      <EditUnitModal
        open={!!editingUnit}
        onClose={() => setEditingUnit(null)}
        purchase={{ ...form, id: Number(params.id) }}
        inventory={inventory}
        unitData={editingUnit}
        onSaved={() => { setEditingUnit(null); load(); }}
      />

      <DeleteUnitModal
        open={!!deletingUnit}
        onClose={() => setDeletingUnit(null)}
        onConfirm={handleDeleteUnit}
        deleting={unitDeleting}
        unitData={deletingUnit}
      />
    </div>
  );
}
