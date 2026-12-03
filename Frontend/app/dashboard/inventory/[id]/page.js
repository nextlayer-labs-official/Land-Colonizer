'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import useAuth from '@/lib/useAuth';
import usePermissions from '@/lib/usePermissions';
import { apiGet, apiPut, apiDelete } from '@/lib/api';
import { EMPTY, AREA_UNITS, fmtINR, fmtNum, fmtDate } from '../_components/shared';
import optionLabel from '@/lib/optionLabel';

// ── Constants ─────────────────────────────────────────────────────────────────
const STATUS_STYLE = {
  AVAILABLE:  { bg: 'bg-emerald-50', text: 'text-emerald-700', dot: 'bg-emerald-500', ring: 'ring-emerald-200', boxBg: 'bg-emerald-500' },
  RESERVED:   { bg: 'bg-amber-50',   text: 'text-amber-700',   dot: 'bg-amber-500',   ring: 'ring-amber-200',  boxBg: 'bg-amber-500'   },
  SOLD:       { bg: 'bg-blue-50',    text: 'text-blue-700',    dot: 'bg-blue-500',    ring: 'ring-blue-200',   boxBg: 'bg-blue-500'    },
  REGISTERED: { bg: 'bg-violet-50',  text: 'text-violet-700',  dot: 'bg-violet-500',  ring: 'ring-violet-200', boxBg: 'bg-violet-500'  },
  ATTORNEY:   { bg: 'bg-indigo-50',  text: 'text-indigo-700',  dot: 'bg-indigo-500',  ring: 'ring-indigo-200', boxBg: 'bg-indigo-500'  },
  FULL_FINAL: { bg: 'bg-purple-50',  text: 'text-purple-700',  dot: 'bg-purple-500',  ring: 'ring-purple-200', boxBg: 'bg-purple-500'  },
};
const TYPE_STYLE = {
  PLOT:      { label: 'Plot',      color: '#875A7B', bg: '#875A7B15' },
  SHOP:      { label: 'Shop',      color: '#3b82f6', bg: '#3b82f615' },
  LAND:      { label: 'Land',      color: '#10b981', bg: '#10b98115' },
  FLAT:      { label: 'Flat',      color: '#f97316', bg: '#f9731615' },
  PLOT_WIRE: { label: 'Plot Wire', color: '#7c3aed', bg: '#7c3aed15' },
  SHOP_WIRE: { label: 'Shop Wire', color: '#4f46e5', bg: '#4f46e515' },
  SCO:       { label: 'S.C.O',     color: '#0891b2', bg: '#0891b215' },
  HOUSE:     { label: 'House',     color: '#d97706', bg: '#d9770615' },
};
const POSS_LABEL = { PENDING: 'Pending', SYMBOLIC: 'Symbolic', PHYSICAL: 'Physical' };
const POSS_STYLE = {
  PENDING:  'bg-amber-50 text-amber-700 ring-amber-200',
  SYMBOLIC: 'bg-blue-50 text-blue-700 ring-blue-200',
  PHYSICAL: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};
const ORDINALS = ['1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th',
                  '11th','12th','13th','14th','15th','16th','17th','18th','19th','20th',
                  '21st','22nd','23rd','24th'];

// ── Field atoms ───────────────────────────────────────────────────────────────
function FL({ children }) { return <p className="text-[10px] font-bold text-gray-900 uppercase tracking-widest mb-1">{children}</p>; }
function FV({ children }) { return <p className="text-sm text-gray-800">{children || <span className="text-gray-900 font-normal">—</span>}</p>; }
function FIn({ label, value, onChange, type = 'text', placeholder, readOnly }) {
  return (
    <div>
      <FL>{label}</FL>
      {readOnly
        ? <FV>{value}</FV>
        : <input type={type} value={value ?? ''} onChange={onChange} placeholder={placeholder}
            className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />}
    </div>
  );
}
function FSel({ label, value, onChange, readOnly, children }) {
  return (
    <div>
      <FL>{label}</FL>
      {readOnly
        ? <FV>{optionLabel(children, value)}</FV>
        : <select value={value} onChange={onChange}
            className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition">
            {children}
          </select>}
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
        <h3 className="text-base font-semibold text-gray-900 mb-1">Delete this unit?</h3>
        <p className="text-sm text-gray-900 mb-2">This inventory unit will be permanently deleted.</p>
        <p className="text-sm font-medium text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-5">This action cannot be undone — deleted data cannot be recovered.</p>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 h-9 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50 font-medium">Cancel</button>
          <button onClick={onConfirm} disabled={deleting} className="flex-1 h-9 text-sm rounded-lg text-white bg-red-500 hover:bg-red-600 font-semibold transition disabled:opacity-60 min-w-[90px]">{deleting ? 'Deleting…' : 'Yes, Delete'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Plot Visual Card ───────────────────────────────────────────────────────────
function PlotVisual({ form }) {
  const ts   = TYPE_STYLE[form.type] || TYPE_STYLE.PLOT;
  const ss   = STATUS_STYLE[form.status] || STATUS_STYLE.AVAILABLE;
  const fa   = parseFloat(form.front_area) || 0;
  const ba   = parseFloat(form.back_area)  || 0;
  const computed = fa && ba ? parseFloat((fa * (ba / 9)).toFixed(2)) : 0;
  const area = fa && ba
    ? `${fmtNum(fa)} × ${fmtNum(ba)}${form.front_area_details ? ` ${form.front_area_details}` : ''}`
    : form.area ? `${fmtNum(form.area)} ${form.area_unit || ''}`.trim() : null;

  return (
    <div className="flex flex-col items-center justify-center h-full min-h-[200px] gap-3 select-none">
      {/* Box */}
      <div className="relative flex items-center justify-center rounded-lg border-2 w-40 h-28"
        style={{ borderColor: ts.color, backgroundColor: ts.bg }}>
        <div className="text-center">
          <p className="text-2xl font-black" style={{ color: ts.color }}>{form.plot_no || form.inventory_code || '—'}</p>
          {area && <p className="text-xs font-semibold mt-1" style={{ color: ts.color }}>{area}</p>}
        </div>
        {/* Status dot */}
        <span className={`absolute -top-2 -right-2 w-4 h-4 rounded-full border-2 border-white ${ss.boxBg}`} />
      </div>

      {/* Labels */}
      <div className="text-center space-y-1">
        {form.location && (
          <p className="text-xs text-gray-900 flex items-center justify-center gap-1">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
            {form.location}
          </p>
        )}
        <div className="flex items-center justify-center gap-1.5">
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: ts.bg, color: ts.color }}>
            {ts.label}
          </span>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ring-1 ${ss.bg} ${ss.text} ${ss.ring}`}>
            {form.status === 'FULL_FINAL' ? 'Full & Final' : form.status === 'ATTORNEY' ? 'Attorney' : form.status}
          </span>
        </div>
        <p className="text-[10px] text-gray-900 italic">Status auto-computed</p>
      </div>
    </div>
  );
}

// ── Payment Progress Bar ───────────────────────────────────────────────────────
function PaymentBar({ received, total }) {
  const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-[10px] text-gray-900 mb-1">
        <span>Paid</span><span>{pct}%</span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, backgroundColor: '#875A7B' }} />
      </div>
    </div>
  );
}

// ── PDF Report Generator ──────────────────────────────────────────────────────
function generateInventoryReportHTML(form, inv, activeSale, companyName = 'Company', instDataArg = null) {
  const mf = (n) => n != null && n !== '' ? `&#8377;${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '&mdash;';
  const df = (v) => v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '&mdash;';
  const sv = (v) => (v && String(v).trim()) ? String(v).trim() : '&mdash;';
  // Strip trailing zeros: 9.0000 → "9", 9.5000 → "9.5", 9.1234 → "9.1234"
  const nf = (n) => { if (n == null || n === '' || isNaN(Number(n))) return '&mdash;'; return parseFloat(Number(n).toFixed(4)).toString(); };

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

  const codeLabel = form.inventory_code || (inv?.id ? `INV-${String(inv.id).padStart(4,'0')}` : '—');
  const TYPE_MAP = { PLOT: 'Plot', LAND: 'Land', SHOP: 'Shop', FLAT: 'Flat', PLOT_WIRE: 'Plot Wire', SHOP_WIRE: 'Shop Wire', SCO: 'S.C.O', HOUSE: 'House' };
  const fa = parseFloat(form.front_area) || 0;
  const ba = parseFloat(form.back_area)  || 0;
  const areaStr = fa && ba ? `${nf(fa*(ba/9))} ${form.front_area_details||'gaj'} (${nf(fa)} &times; ${nf(ba)})` : (form.area ? `${nf(form.area)} ${form.area_unit||''}`.trim() : '&mdash;');

  // Sale financials
  const inst         = activeSale?.installment || null;
  const instRows     = [];
  let   instPaidAmt  = 0;
  let   instPaidCnt  = 0;
  if (inst) {
    for (let n = 1; n <= 24; n++) {
      const amt = inst[`inst_${n}_amount`];
      const dt  = inst[`inst_${n}_date`];
      const pd  = inst[`inst_${n}_paid`];
      if (amt != null && Number(amt) > 0) { instRows.push({ n, amt: Number(amt), dt, pd }); if (pd) { instPaidCnt++; instPaidAmt += Number(amt); } }
    }
  }
  // Include partial payments for unpaid installments
  if (instDataArg && instDataArg.partials) {
    for (let n = 1; n <= 24; n++) {
      const pd = inst?.[`inst_${n}_paid`];
      const partialTotal = instDataArg.partials[n]?.total || 0;
      if (!pd && partialTotal > 0) instPaidAmt += partialTotal;
    }
  }
  const totalVal    = Number(activeSale?.actual_price    || 0);
  const bookingAmt  = activeSale?.booking_in_received ? Number(activeSale?.booking_amount || 0) : 0;
  const advanceAmt  = Number(activeSale?.advance_payment || 0);
  const received    = bookingAmt + advanceAmt + instPaidAmt;
  const balAmt      = totalVal > 0 ? Math.max(0, totalVal - received) : 0;
  const customer    = activeSale?.customer;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
<title>Inventory Report &ndash; ${codeLabel}</title>
<style>*{margin:0;padding:0;box-sizing:border-box;}
@page{size:A4;margin:14mm 14mm 18mm;}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#1f2937;background:#fff;line-height:1.5;}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:12px;border-bottom:3px solid ${purple};">
  <div><div style="font-size:18px;font-weight:900;color:${purple};">${companyName}</div>
  <div style="font-size:11px;font-weight:700;color:#374151;margin-top:2px;">INVENTORY REPORT</div>
  <div style="font-size:10px;color:#9ca3af;margin-top:1px;">Generated on ${now}</div></div>
  <div style="text-align:right;"><div style="font-size:18px;font-weight:800;color:#111827;">${codeLabel}</div>
  <div style="font-size:10px;color:#9ca3af;margin-top:2px;">Plot No: ${sv(form.plot_no)}</div></div>
</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;margin-bottom:14px;">
  ${[['Type',TYPE_MAP[form.type]||form.type||'—'],['Status',form.status||'—'],['Plot No',sv(form.plot_no)],['Location',sv(form.location)],['Facing',sv(form.facing)],['Area',areaStr]].map(([l,v])=>
    `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:4px 10px;display:inline-block;"><span style="font-size:9px;color:#9ca3af;text-transform:uppercase;">${l}: </span><span style="font-size:10px;font-weight:700;color:#374151;">${v}</span></div>`
  ).join('')}
</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
  <div>${secTitle('Unit Information')}${infoBox([['Inventory Code',codeLabel],['Type',TYPE_MAP[form.type]||form.type||'—'],['Status',sv(form.status)],['Plot No',sv(form.plot_no)],['SL No',sv(form.sl_no)],['Location',sv(form.location)],['Facing',sv(form.facing)],['Possession',sv(form.possession_status)]])}</div>
  <div>${secTitle('Area & Measurement')}${infoBox([['Front Area',form.front_area?`${nf(form.front_area)} ${sv(form.front_area_details)}`:'&mdash;'],['Back Area',form.back_area?`${nf(form.back_area)} ${sv(form.back_area_details)}`:'&mdash;'],['Computed Area',areaStr],['Sanctioned Area',form.sanctioned_area?`${nf(form.sanctioned_area)} ${sv(form.sanctioned_area_details)}`:'&mdash;'],['Rate',form.rate?mf(form.rate):'&mdash;'],['Project',sv(form.project?.name||form.project_id)],['Purchase Ref',sv(inv?.purchase?.purchase_code||form.purchase_id)]])}</div>
</div>
${activeSale ? `
<div style="margin-bottom:14px;">${secTitle(`Linked Sale &mdash; ${activeSale.sale_code||`SALE-${String(activeSale.id).padStart(4,'0')}`} (${activeSale.status||''})`)}
<div style="display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid #e5e7eb;border-top:none;">
  <div style="padding:10px 12px;border-right:1px solid #e5e7eb;">
    <div style="font-size:9px;text-transform:uppercase;color:#9ca3af;font-weight:700;margin-bottom:6px;">Customer</div>
    ${customer?`<div style="font-size:12px;font-weight:700;color:#111827;">${customer.name||'—'}</div>
    <div style="font-size:10px;color:#6b7280;margin-top:2px;">${customer.phone||''}</div>
    <div style="font-size:10px;color:#6b7280;">${customer.email||''}</div>`:'<div style="color:#9ca3af;font-size:11px;">No customer linked</div>'}
  </div>
  <div style="padding:10px 12px;">
    <div style="font-size:9px;text-transform:uppercase;color:#9ca3af;font-weight:700;margin-bottom:6px;">Broker</div>
    <div style="font-size:12px;font-weight:700;color:#111827;">${sv(activeSale.broker_name)}</div>
    <div style="font-size:10px;color:#6b7280;margin-top:2px;">Sale Date: ${df(activeSale.sale_date)}</div>
    <div style="font-size:10px;color:#6b7280;">Reg. Date: ${df(activeSale.registration_date)}</div>
  </div>
</div>
</div>
<div style="margin-bottom:14px;">${secTitle('Financial Summary')}
  <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-top:none;">
    ${finRow('Actual Price (Total Value)',mf(totalVal),true)}
    ${bookingAmt?finRow('Booking Amount',mf(bookingAmt)):''}
    ${finRow('Advance Payment',mf(advanceAmt))}
    ${finRow('Total Received (Adv + Booking)',mf(received))}
    ${instPaidAmt>0?finRow(`Installments Paid (${instPaidCnt})`,mf(instPaidAmt)):''}
    ${finRow('Balance Remaining',mf(balAmt),true)}
  </table>
</div>
${instRows.length>0?`
<div style="margin-bottom:14px;">${secTitle(`Installments (${instPaidCnt}/${instRows.length} paid &middot; Paid Total: ${mf(instPaidAmt)})`)}
  <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-top:none;font-size:11px;">
    <tr style="background:#f9fafb;">
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">#</th>
      <th style="padding:5px 10px;text-align:right;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Amount</th>
      <th style="padding:5px 10px;text-align:left;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Due Date</th>
      <th style="padding:5px 10px;text-align:center;color:#6b7280;font-size:9px;text-transform:uppercase;border-bottom:1px solid #e5e7eb;">Status</th>
    </tr>
    ${instRows.map(r=>`<tr style="${r.pd?'background:#f0fdf4;':''}"><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;color:#6b7280;">${r.n}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;text-align:right;font-family:monospace;font-weight:600;">${mf(r.amt)}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;color:#374151;">${df(r.dt)}</td><td style="padding:5px 10px;border-bottom:1px solid #f3f4f6;text-align:center;font-weight:700;color:${r.pd?'#059669':'#f59e0b'};">${r.pd?'&#10003; Paid':'Pending'}</td></tr>`).join('')}
  </table>
</div>`:''}` : `
<div style="border:1px solid #e5e7eb;border-radius:4px;padding:14px 16px;margin-bottom:14px;background:#fafafa;text-align:center;color:#9ca3af;font-size:11px;">No active sale linked to this unit.</div>`}
${form.notes?`<div style="margin-bottom:14px;">${secTitle('Notes')}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:10px;font-size:11px;color:#374151;line-height:1.7;">${sv(form.notes)}</div>
</div>`:''}
<div style="margin-top:20px;padding-top:8px;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;color:#9ca3af;font-size:9px;">
  <span>System-generated report. ${codeLabel}</span><span>Confidential &middot; ${companyName}</span>
</div>
<script>window.onload=function(){window.print();}</script>
</body></html>`;
}

// ── Main ───────────────────────────────────────────────────────────────────────
export default function InventoryRecordPage() {
  useAuth();
  const router      = useRouter();
  const params      = useParams();
  const { can, me } = usePermissions();

  const [inv,      setInv]      = useState(null);
  const [form,     setForm]     = useState(EMPTY);
  const [original, setOriginal] = useState(EMPTY);
  const [loading,  setLoading]  = useState(true);
  const [editing,  setEditing]  = useState(false);
  const [saving,   setSaving]   = useState(false);
  const [saved,    setSaved]    = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error,    setError]    = useState('');
  const [showDel,  setShowDel]  = useState(false);
  const [tab,      setTab]      = useState('overview');
  const [instData, setInstData] = useState(null);
  const [instLoading, setInstLoading] = useState(false);

  const isSaleActive  = inv?.status === 'SOLD' || inv?.status === 'RESERVED' || inv?.status === 'REGISTERED';
  const canUnlock     = can('INVENTORY_EDIT_LOCKED') || me?.is_system;
  const canEdit   = (can('INVENTORY_EDIT')   || me?.is_system) && (!isSaleActive || canUnlock);
  const canDelete = (can('INVENTORY_DELETE') || me?.is_system) && !isSaleActive;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGet(`/inventory/${params.id}`);
      setInv(data);
      const flat = {
        ...EMPTY, ...data,
        purchase_id:        data.purchase_id != null ? String(data.purchase_id) : '',
        project_id:         data.project_id  != null ? String(data.project_id)  : '',
        project:            data.project || null,
        front_area:         data.front_area  != null ? String(data.front_area)  : '',
        front_area_details: data.front_area_details || '',
        back_area:          data.back_area   != null ? String(data.back_area)   : '',
        back_area_details:  data.back_area_details  || '',
        area:               data.area        != null ? String(data.area)        : '',
        area_unit:          data.area_unit   || '',
        rate:               data.rate        != null ? String(data.rate)        : '',
        registration_date:  data.registration_date ? String(data.registration_date).split('T')[0] : '',
      };
      setForm(flat);
      setOriginal(flat);
    } catch (e) { setError(e.message || 'Failed to load'); }
    finally     { setLoading(false); }
  }, [params.id]);

  useEffect(() => { load(); }, [load]);

  // Load installments whenever inventory loads (needed for accurate balance across all tabs + print)
  useEffect(() => {
    if (!inv) return;
    const activeSale = inv.sales?.find(s => s.status !== 'INACTIVE');
    if (!activeSale) return;
    setInstLoading(true);
    apiGet(`/sales/${activeSale.id}/installments`)
      .then(d => setInstData(d))
      .catch(() => setInstData(null))
      .finally(() => setInstLoading(false));
  }, [inv]);

  const set = (key) => (e) => { setForm(p => ({ ...p, [key]: e.target.value })); setError(''); };
  const handleEdit    = () => { setEditing(true); setSaved(false); setError(''); };
  const handleDiscard = () => { setForm(original); setEditing(false); setError(''); };
  const handleSave    = async () => {
    setSaving(true); setError('');
    try {
      await apiPut(`/inventory/${params.id}`, form);
      setEditing(false); setSaved(true);
      await load();
    } catch (e) { setError(e.message || 'Failed to save'); }
    finally     { setSaving(false); }
  };
  const handleDelete = async () => {
    setDeleting(true);
    try {
      await apiDelete(`/inventory/${params.id}`);
      if (original.purchase_id) router.push(`/dashboard/purchases/${original.purchase_id}`);
      else router.push('/dashboard/inventory');
    } catch (e) { setError(e.message); setDeleting(false); setShowDel(false); }
  };

  const handleExportPDF = async () => {
    let companyName = 'Company';
    try { const s = await apiGet('/settings/public'); if (s?.company_name) companyName = s.company_name; } catch { /* default */ }
    const sale = inv?.sales?.find(s => s.status !== 'INACTIVE') || null;
    const html = generateInventoryReportHTML(form, inv, sale, companyName, instData);
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html);
    w.document.close();
  };

  if (loading) return (
    <div className="flex flex-col h-full bg-[#F4F5F7]">
      <div className="bg-white border-b border-gray-200 px-5 py-2.5 h-12 animate-pulse" />
      <div className="p-4 space-y-4">
        <div className="h-56 bg-white rounded-xl border animate-pulse" />
        <div className="h-12 bg-white rounded-xl border animate-pulse" />
        <div className="h-64 bg-white rounded-xl border animate-pulse" />
      </div>
    </div>
  );

  const activeSale   = inv?.sales?.find(s => s.status !== 'INACTIVE') || null;
  const sc           = STATUS_STYLE[form.status] || STATUS_STYLE.AVAILABLE;
  const codeLabel    = form.inventory_code || `INV-${String(params.id).padStart(4, '0')}`;
  const titleLabel   = form.plot_no ? `${TYPE_STYLE[form.type]?.label || form.type} ${form.plot_no}` : codeLabel;

  // Financial from active sale
  const totalValue   = Number(activeSale?.actual_price    || 0);
  const netAmt       = Number(activeSale?.net_amount      || 0);

  // Installment summary — use instData.total_paid (includes partials) when loaded, else fall back
  const inst         = activeSale?.installment || null;
  let instTotalPaid  = 0;
  let instPaidCount  = 0;
  let instTotalCount = 0;
  if (inst) {
    for (let n = 1; n <= 24; n++) {
      if (inst[`inst_${n}_amount`] != null) instTotalCount++;
      if (inst[`inst_${n}_paid`]) { instPaidCount++; instTotalPaid += Number(inst[`inst_${n}_amount`] || 0); }
    }
  }
  const effectiveInstPaid = instData?.total_paid ?? instTotalPaid;
  const bookingRcvd = activeSale?.booking_in_received ? Number(activeSale?.booking_amount || 0) : 0;
  const received    = bookingRcvd + Number(activeSale?.advance_payment || 0) + effectiveInstPaid;
  const balanceAmt  = totalValue > 0 ? Math.max(0, totalValue - received) : 0;

  const TABS = [
    { id: 'overview',      label: 'Overview' },
    { id: 'sales',         label: `Sales (${inv?.sales?.length || 0})` },
    { id: 'installments',  label: 'Installments' },
  ];

  return (
    <div className="flex flex-col h-full bg-[#F4F5F7]">

      {/* ── Control bar ── */}
      <div className="bg-white border-b border-gray-200 shadow-sm shrink-0">
        <div className="flex items-center gap-3 px-5 py-2.5 flex-wrap">
          <nav className="flex items-center gap-1 text-sm flex-1 min-w-0 text-gray-900">
            <Link href="/dashboard" className="hover:text-black transition">Dashboard</Link>
            <span className="mx-1 text-gray-900">›</span>
            <Link href="/dashboard/inventory" className="hover:text-black transition">Inventory</Link>
            <span className="mx-1 text-gray-900">›</span>
            <span className="text-gray-800 font-medium truncate">{titleLabel}</span>
          </nav>

          {saved && !editing && (
            <span className="text-xs text-emerald-600 flex items-center gap-1 shrink-0">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>Saved
            </span>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <Link href="/dashboard/inventory"
              className="h-8 px-3 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50 transition flex items-center gap-1.5">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>Back
            </Link>
            {editing ? (
              <>
                <button onClick={handleDiscard} disabled={saving}
                  className="h-8 px-4 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50 transition">Discard</button>
                <button onClick={handleSave} disabled={saving}
                  className="h-8 px-5 text-sm rounded-lg text-white font-semibold" style={{ backgroundColor: '#875A7B' }}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </>
            ) : (
              <>
                {isSaleActive && !canUnlock ? (
                  <span className="h-8 px-3 text-xs border border-amber-200 bg-amber-50 rounded-lg text-amber-700 flex items-center gap-1.5 font-medium">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
                    Locked — {inv?.status}
                  </span>
                ) : canEdit && (
                  <button onClick={handleEdit}
                    className="h-8 px-4 text-sm rounded-lg font-semibold text-white flex items-center gap-1.5" style={{ backgroundColor: '#875A7B' }}>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                    Edit Unit
                  </button>
                )}
                {!activeSale && (can('SALE_CREATE') || me?.is_system) && (
                  <Link href={`/dashboard/sales/new?inventory_id=${params.id}`}
                    className="h-8 px-4 text-sm border border-[#875A7B] rounded-lg text-[#875A7B] hover:bg-[#875A7B]/5 transition font-medium flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                    New Sale
                  </Link>
                )}
                {canDelete && (
                  <button onClick={() => setShowDel(true)}
                    className="h-8 px-3 text-sm border border-red-200 rounded-lg text-red-500 hover:bg-red-50 transition">Delete</button>
                )}
                <button onClick={handleExportPDF}
                  className="h-8 px-3 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50 transition flex items-center gap-1.5">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                  PDF
                </button>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="mx-4 mb-2 px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            {error}
            <button onClick={() => setError('')} className="ml-auto">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        )}
      </div>

      {/* ── Body ── */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto p-4 space-y-4">

          {/* ── Hero row ── */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr_280px] divide-y lg:divide-y-0 lg:divide-x divide-gray-100">

              {/* Left: Plot visual */}
              <div className="p-5 flex flex-col items-center justify-center bg-gray-50/50">
                <PlotVisual form={form} />
              </div>

              {/* Center: Unit details */}
              <div className="p-5">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <h1 className="text-xl font-bold text-gray-900">
                      {titleLabel}
                      {form.inventory_code && <span className="ml-2 font-mono text-xs font-semibold text-[#875A7B] bg-[#875A7B]/8 px-1.5 py-0.5 rounded">{form.inventory_code}</span>}
                    </h1>
                    {editing && <span className="text-[10px] text-amber-600 flex items-center gap-1 mt-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />Editing</span>}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
                  {/* Purchase link */}
                  <div className="col-span-full sm:col-span-1">
                    <FL>Purchase Ref</FL>
                    {form.purchase_id
                      ? <Link href={`/dashboard/purchases/${form.purchase_id}`} className="text-sm font-medium text-[#875A7B] hover:underline">
                          {form.purchase?.purchase_code || `PUR-${String(form.purchase_id).padStart(4,'0')}`}
                        </Link>
                      : <FV />}
                  </div>

                  {/* Project link */}
                  <div className="col-span-full sm:col-span-1">
                    <FL>Project</FL>
                    {form.project_id
                      ? <Link href={`/dashboard/projects/${form.project_id}`} className="text-sm font-medium text-[#875A7B] hover:underline">
                          {form.project?.name || form.project?.project_code || `PRJ-${String(form.project_id).padStart(4,'0')}`}
                        </Link>
                      : <FV />}
                  </div>

                  <FSel label="Type" value={form.type} onChange={set('type')} readOnly={!editing}>
                    <option value="PLOT">Plot</option>
                    <option value="SHOP">Shop</option>
                    <option value="LAND">Land</option>
                    <option value="FLAT">Flat</option>
                    <option value="PLOT_WIRE">Plot Wire</option>
                    <option value="SHOP_WIRE">Shop Wire</option>
                    <option value="SCO">S.C.O</option>
                    <option value="HOUSE">House</option>
                  </FSel>

                  <div>
                    <FL>Status</FL>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ring-1 ${sc.bg} ${sc.text} ${sc.ring}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
                      {form.status === 'FULL_FINAL' ? 'Full & Final' : form.status === 'ATTORNEY' ? 'Attorney' : form.status}
                    </span>
                  </div>

                  <FIn label="SL No" value={form.sl_no} onChange={set('sl_no')} placeholder="Serial no." readOnly={!editing} />
                  <FIn label="Plot No" value={form.plot_no} onChange={set('plot_no')} placeholder="e.g. A-125" readOnly={!editing} />
                  <FIn label="Location" value={form.location} onChange={set('location')} placeholder="Sector / area" readOnly={!editing} />
                  <FIn label="Facing" value={form.facing} onChange={set('facing')} placeholder="e.g. North Facing" readOnly={!editing} />

                  <div className="grid grid-cols-2 gap-2 col-span-full sm:col-span-1">
                    <FIn label="Front Area" value={form.front_area} onChange={set('front_area')} type="number" placeholder="0" readOnly={!editing} />
                    <FSel label="Front Unit" value={form.front_area_details} onChange={set('front_area_details')} readOnly={!editing}>
                      <option value="">—</option>
                      {AREA_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                    </FSel>
                  </div>

                  <div className="grid grid-cols-2 gap-2 col-span-full sm:col-span-1">
                    <FIn label="Back Area" value={form.back_area} onChange={set('back_area')} type="number" placeholder="0" readOnly={!editing} />
                    <FSel label="Back Unit" value={form.back_area_details} onChange={set('back_area_details')} readOnly={!editing}>
                      <option value="">—</option>
                      {AREA_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                    </FSel>
                  </div>

                  <div>
                    <FL>Total Area (F × B ÷ 9)</FL>
                    <FV>{(() => { const f = parseFloat(form.front_area)||0, b = parseFloat(form.back_area)||0; return f && b ? `${parseFloat((f*(b/9)).toFixed(4))} ${form.front_area_details||''}`.trim() : '—'; })()}</FV>
                  </div>

                  <div>
                    <FL>Plot Rate (₹/unit)</FL>
                    {!editing ? <FV>{form.rate ? fmtINR(form.rate) : '—'}</FV>
                      : <input type="number" value={form.rate ?? ''} onChange={set('rate')} placeholder="0"
                          className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm bg-white focus:outline-none focus:border-[#875A7B] focus:ring-1 focus:ring-[#875A7B]/30 transition placeholder:text-gray-300" />}
                  </div>

                  <FIn label="Registration Date" value={form.registration_date} onChange={set('registration_date')} type="date" readOnly={!editing} />

                  {activeSale && (
                    <div>
                      <FL>Selling Rate</FL>
                      <FV>{activeSale.selling_rate ? fmtINR(activeSale.selling_rate) + '/unit' : '—'}</FV>
                    </div>
                  )}
                </div>

                {editing && (
                  <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-gray-100">
                    <button onClick={handleDiscard} className="h-8 px-4 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50">Discard</button>
                    <button onClick={handleSave} disabled={saving} className="h-8 px-5 text-sm rounded-lg text-white font-semibold" style={{ backgroundColor: '#875A7B' }}>
                      {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                )}
              </div>

              {/* Right: Financial KPIs */}
              <div className="p-5 space-y-3">
                <h3 className="text-xs font-bold text-gray-900 uppercase tracking-widest">Financials</h3>

                {activeSale ? (
                  <>
                    <div className="bg-[#875A7B]/5 rounded-xl p-3 border border-[#875A7B]/10">
                      <p className="text-[10px] text-gray-900 uppercase tracking-wide">Total Plot Value</p>
                      <p className="text-xl font-black text-[#875A7B] mt-0.5">{fmtINR(totalValue)}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-emerald-50 rounded-lg p-2.5 border border-emerald-100">
                        <p className="text-[9px] text-gray-900 uppercase tracking-wide">Received</p>
                        <p className="text-sm font-bold text-emerald-700 mt-0.5">{fmtINR(received)}</p>
                      </div>
                      <div className="bg-amber-50 rounded-lg p-2.5 border border-amber-100">
                        <p className="text-[9px] text-gray-900 uppercase tracking-wide">Balance</p>
                        <p className="text-sm font-bold text-amber-700 mt-0.5">{fmtINR(balanceAmt)}</p>
                      </div>
                    </div>

                    {/* Payment progress */}
                    {totalValue > 0 && (
                      <div className="bg-gray-50 rounded-lg p-2.5 border border-gray-100">
                        <PaymentBar received={received} total={totalValue} />
                      </div>
                    )}

                    {/* Installments summary */}
                    {inst && instTotalCount > 0 && (
                      <div className="bg-violet-50 rounded-xl p-3 border border-violet-100">
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-[10px] text-gray-900 uppercase tracking-wide">Installments Paid</p>
                          <span className="text-xs font-bold text-violet-700 bg-violet-100 px-2 py-0.5 rounded-full">
                            {instPaidCount} / {instTotalCount}
                          </span>
                        </div>
                        <p className="text-base font-bold text-violet-700">{fmtINR(instTotalPaid)}</p>
                      </div>
                    )}

                    {/* Customer & Broker */}
                    {activeSale.customer && (
                      <Link href={`/dashboard/customers/${activeSale.customer.id}`}
                        className="flex items-center gap-2 p-2 rounded-lg border border-gray-100 hover:bg-[#875A7B]/5 transition group">
                        <div className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0" style={{ backgroundColor: '#875A7B' }}>
                          {activeSale.customer.name[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-gray-900 group-hover:text-[#875A7B] truncate">{activeSale.customer.name}</p>
                          <p className="text-[10px] text-gray-900">{activeSale.customer.phone || activeSale.customer.customer_code}</p>
                        </div>
                      </Link>
                    )}
                    {activeSale.broker && (
                      <Link href={`/dashboard/brokers/${activeSale.broker.id}`}
                        className="flex items-center gap-2 p-2 rounded-lg border border-gray-100 hover:bg-[#875A7B]/5 transition group">
                        <div className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-amber-700 bg-amber-100 shrink-0">
                          {activeSale.broker.name[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-gray-900 group-hover:text-[#875A7B] truncate">{activeSale.broker.name}</p>
                          <p className="text-[10px] text-gray-900">{activeSale.broker.broker_code || 'Broker'}</p>
                        </div>
                      </Link>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mb-2">
                      <svg className="w-5 h-5 text-gray-900" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
                    </div>
                    <p className="text-xs text-gray-900">No sale linked yet</p>
                    {(can('SALE_CREATE') || me?.is_system) && (
                      <Link href={`/dashboard/sales/new`} className="text-xs text-[#875A7B] mt-1 hover:underline">+ Create sale</Link>
                    )}
                  </div>
                )}
              </div>

            </div>
          </div>

          {/* ── Tabs ── */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">

            {/* Tab bar */}
            <div className="flex border-b border-gray-100 px-1">
              {TABS.map(t => (
                <button key={t.id} onClick={() => setTab(t.id)}
                  className={`px-4 py-3 text-sm font-medium transition border-b-2 -mb-px ${tab === t.id ? 'border-[#875A7B] text-[#875A7B]' : 'border-transparent text-gray-900 hover:text-black hover:border-gray-200'}`}>
                  {t.label}
                </button>
              ))}
            </div>

            {/* ── Tab: Overview ── */}
            {tab === 'overview' && (
              <div className="p-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                  <div>
                    <p className="text-xs font-bold text-gray-900 uppercase tracking-widest mb-3">Unit Details</p>
                    <div className="space-y-4">
                      <FIn label="Inventory Code" value={form.inventory_code} readOnly={true} />
                      <FSel label="Type" value={form.type} onChange={set('type')} readOnly={!editing}>
                        <option value="PLOT">Plot</option>
                        <option value="SHOP">Shop</option>
                        <option value="LAND">Land</option>
                        <option value="FLAT">Flat</option>
                        <option value="PLOT_WIRE">Plot Wire</option>
                        <option value="SHOP_WIRE">Shop Wire</option>
                        <option value="SCO">S.C.O</option>
                        <option value="HOUSE">House</option>
                      </FSel>
                      <FIn label="SL No" value={form.sl_no} onChange={set('sl_no')} placeholder="Survey / serial no" readOnly={!editing} />
                      <FIn label="Plot No" value={form.plot_no} onChange={set('plot_no')} placeholder="e.g. A-125" readOnly={!editing} />
                      <FIn label="Location" value={form.location} onChange={set('location')} placeholder="Sector / area" readOnly={!editing} />
                      <FIn label="Facing" value={form.facing} onChange={set('facing')} placeholder="e.g. North Facing" readOnly={!editing} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-gray-900 uppercase tracking-widest mb-3">Area, Rate & Registration</p>
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3">
                        <FIn label="Front Area" value={form.front_area} onChange={set('front_area')} type="number" placeholder="0" readOnly={!editing} />
                        <FSel label="Front Unit" value={form.front_area_details} onChange={set('front_area_details')} readOnly={!editing}>
                          <option value="">— Unit —</option>
                          {AREA_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                        </FSel>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <FIn label="Back Area" value={form.back_area} onChange={set('back_area')} type="number" placeholder="0" readOnly={!editing} />
                        <FSel label="Back Unit" value={form.back_area_details} onChange={set('back_area_details')} readOnly={!editing}>
                          <option value="">— Unit —</option>
                          {AREA_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                        </FSel>
                      </div>
                      <div className={`rounded border px-3 py-2 ${parseFloat(form.front_area) && parseFloat(form.back_area) ? 'bg-amber-50/60 border-amber-100' : 'bg-gray-50 border-gray-100'}`}>
                        <FL>Total Area = Front × Back ÷ 9</FL>
                        {(() => { const f = parseFloat(form.front_area)||0, b = parseFloat(form.back_area)||0; const t = f && b ? parseFloat((f*(b/9)).toFixed(4)) : null; return t ? <p className="text-sm font-bold text-amber-700">{t} {form.front_area_details || ''}</p> : <p className="text-sm text-gray-900">—</p>; })()}
                      </div>
                      <FIn label="Plot Rate (₹ per unit)" value={form.rate} onChange={set('rate')} type="number" placeholder="0" readOnly={!editing} />
                      <FIn label="Registration Date" value={form.registration_date} onChange={set('registration_date')} type="date" readOnly={!editing} />
                      <div>
                        <FL>Status</FL>
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold ring-1 ${sc.bg} ${sc.text} ${sc.ring}`}>
                          <span className={`w-2 h-2 rounded-full ${sc.dot}`} />
                          {form.status === 'FULL_FINAL' ? 'Full & Final' : form.status === 'ATTORNEY' ? 'Attorney' : form.status}
                        </span>
                        <p className="text-[10px] text-gray-900 mt-1">Auto-computed from linked sale data</p>
                      </div>
                    </div>
                  </div>
                </div>
                {editing && (
                  <div className="flex justify-end gap-2 mt-6 pt-5 border-t border-gray-100">
                    <button onClick={handleDiscard} className="h-8 px-4 text-sm border border-gray-200 rounded-lg text-gray-900 hover:bg-gray-50">Discard</button>
                    <button onClick={handleSave} disabled={saving} className="h-8 px-5 text-sm rounded-lg text-white font-semibold" style={{ backgroundColor: '#875A7B' }}>
                      {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ── Tab: Sales ── */}
            {tab === 'sales' && (
              <div className="p-5">
                {inv?.sales?.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mb-3">
                      <svg className="w-6 h-6 text-gray-900" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    </div>
                    <p className="text-sm text-gray-900">No sales linked to this unit</p>
                    {(can('SALE_CREATE') || me?.is_system) && (
                      <Link href="/dashboard/sales/new" className="text-sm text-[#875A7B] mt-2 hover:underline">+ Create a sale</Link>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-gray-100">
                          {['Sale Code','Customer','Broker','Sale Date','Actual Price','Received','Balance','Possession','Status','Attorney','Full & Final'].map(h => (
                            <th key={h} className="px-3 py-2.5 text-left text-[10px] font-bold text-gray-900 uppercase tracking-wider whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {inv.sales.map(s => (
                          <tr key={s.id} onClick={() => router.push(`/dashboard/sales/${s.id}`)}
                            className="border-b border-gray-50 cursor-pointer hover:bg-gray-50 transition">
                            <td className="px-3 py-2.5">
                              <span className="font-mono text-xs font-bold text-[#875A7B] bg-[#875A7B]/8 px-1.5 py-0.5 rounded">
                                {s.sale_code || `SAL-${String(s.id).padStart(4,'0')}`}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              {s.customer ? (
                                <div>
                                  <p className="text-xs font-semibold text-gray-900">{s.customer.name}</p>
                                  <p className="text-[10px] text-gray-900">{s.customer.phone || s.customer.customer_code}</p>
                                </div>
                              ) : <span className="text-gray-900 text-xs">—</span>}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-gray-900">{s.broker?.name || '—'}</td>
                            <td className="px-3 py-2.5 text-xs text-gray-900">{fmtDate(s.sale_date)}</td>
                            <td className="px-3 py-2.5 text-xs font-semibold text-gray-800">{s.actual_price ? fmtINR(s.actual_price) : '—'}</td>
                            <td className="px-3 py-2.5 text-xs text-emerald-700 font-medium">
                              {fmtINR(Number(s.booking_amount || 0) + Number(s.advance_payment || 0))}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-amber-700 font-medium">{s.balance_amount ? fmtINR(s.balance_amount) : '—'}</td>
                            <td className="px-3 py-2.5">
                              {s.possession && (
                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ring-1 ${POSS_STYLE[s.possession] || ''}`}>
                                  {POSS_LABEL[s.possession]}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-semibold ${s.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-900'}`}>
                                <span className={`w-1 h-1 rounded-full ${s.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                                {s.status}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              {s.attorney_completed
                                ? <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200">Done</span>
                                : <span className="text-gray-900 text-xs">—</span>}
                            </td>
                            <td className="px-3 py-2.5">
                              {s.full_final_completed
                                ? <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-purple-50 text-purple-700 ring-1 ring-purple-200">Done</span>
                                : <span className="text-gray-900 text-xs">—</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ── Tab: Installments ── */}
            {tab === 'installments' && (
              <div className="p-5">
                {!activeSale ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <p className="text-sm text-gray-900">No active sale — installments are tracked per sale.</p>
                    <Link href={`/dashboard/sales/new`} className="text-sm text-[#875A7B] mt-2 hover:underline">+ Create a sale</Link>
                  </div>
                ) : instLoading ? (
                  <div className="space-y-2 p-4">
                    {Array(5).fill(0).map((_, i) => <div key={i} className="h-8 bg-gray-100 rounded animate-pulse" />)}
                  </div>
                ) : (
                  <div>
                    {/* Link to full sale */}
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <p className="text-xs text-gray-900">From sale</p>
                        <Link href={`/dashboard/sales/${activeSale.id}`}
                          className="text-sm font-bold text-[#875A7B] hover:underline">
                          {activeSale.sale_code || `SAL-${String(activeSale.id).padStart(4,'0')}`}
                        </Link>
                        {activeSale.customer && <p className="text-xs text-gray-900 mt-0.5">{activeSale.customer.name}</p>}
                      </div>
                      <Link href={`/dashboard/sales/${activeSale.id}`}
                        className="h-7 px-3 text-xs border border-[#875A7B] rounded text-[#875A7B] hover:bg-[#875A7B]/5 transition font-medium">
                        Edit in Sale →
                      </Link>
                    </div>

                    {/* Summary */}
                    {instData && (
                      <div className="grid grid-cols-3 gap-3 mb-4">
                        {[
                          { l: 'Balance Amount', v: fmtINR(instData.balance_amount), c: 'text-amber-700', bg: 'bg-amber-50' },
                          { l: 'Total Paid',     v: fmtINR(instData.total_paid),     c: 'text-emerald-700', bg: 'bg-emerald-50' },
                          { l: 'Remaining',      v: fmtINR(instData.balance_amount - instData.total_paid), c: 'text-red-600', bg: 'bg-red-50' },
                        ].map(({ l, v, c, bg }) => (
                          <div key={l} className={`${bg} rounded-lg p-3`}>
                            <p className="text-[9px] text-gray-900 uppercase tracking-wide">{l}</p>
                            <p className={`text-sm font-bold ${c} mt-0.5`}>{v}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* 20-slot table */}
                    {instData?.installment ? (
                      <div className="border border-gray-100 rounded-lg overflow-hidden">
                        <div className="grid grid-cols-[60px_1fr_120px_50px] bg-gray-50 border-b border-gray-100 px-3 py-2">
                          {['#','Amount (₹)','Date','Paid'].map(h => (
                            <p key={h} className="text-[9px] font-bold text-gray-900 uppercase tracking-wide">{h}</p>
                          ))}
                        </div>
                        {ORDINALS.map((label, i) => {
                          const n   = i + 1;
                          const rec = instData.installment;
                          const amt = rec[`inst_${n}_amount`];
                          const dt  = rec[`inst_${n}_date`];
                          const pd  = rec[`inst_${n}_paid`];
                          if (!amt && !dt && !pd) return null;
                          return (
                            <div key={n}
                              className={`grid grid-cols-[60px_1fr_120px_50px] items-center px-3 py-2 border-b border-gray-50 last:border-b-0 ${pd ? 'bg-emerald-50/40' : ''}`}>
                              <p className={`text-[10px] font-semibold ${pd ? 'text-emerald-700' : 'text-gray-900'}`}>{label}</p>
                              <p className={`text-xs ${pd ? 'text-emerald-700 font-bold' : 'text-gray-900 font-medium'}`}>
                                {amt ? `₹${Number(amt).toLocaleString('en-IN')}` : '—'}
                              </p>
                              <p className="text-[10px] text-gray-900">{dt ? fmtDate(dt) : '—'}</p>
                              <div className="flex justify-center">
                                {pd
                                  ? <svg className="w-4 h-4 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                  : <span className="w-4 h-4 rounded border-2 border-gray-200 inline-block" />}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-gray-900 text-center py-8">No installments recorded for this sale.</p>
                    )}
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      </div>

      <DeleteModal open={showDel} onClose={() => setShowDel(false)} onConfirm={handleDelete} deleting={deleting} />
    </div>
  );
}
