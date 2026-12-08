'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiGet } from '@/lib/api';

const TYPE_LABEL = { PLOT: 'Plot', SHOP: 'Shop', LAND: 'Land', FLAT: 'Flat', HOUSE: 'House', SCO: 'S.C.O', PLOT_WIRE: 'Plot Wire', SHOP_WIRE: 'Shop Wire' };
const fmtINR  = (n) => (n != null && Number(n) ? `₹${Number(n).toLocaleString('en-IN')}` : null);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : null);

// Bold the part of the text that matches what was typed
function Highlight({ text, q }) {
  const s = String(text ?? '');
  const i = q ? s.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return s;
  return <>{s.slice(0, i)}<mark className="bg-amber-100 text-inherit rounded-sm px-0.5">{s.slice(i, i + q.length)}</mark>{s.slice(i + q.length)}</>;
}

function toItems(data) {
  const sales = (data?.sales || []).map(s => ({
    key: `s${s.id}`, href: `/dashboard/sales/${s.id}`, kind: 'Sale', archived: s.archived, type: s.type,
    code: s.sale_code || `Sale #${s.id}`,
    title: s.customer?.name || 'No customer',
    meta: [s.inventory?.project?.name, s.inventory?.plot_no && `Plot ${s.inventory.plot_no}`, s.inventory?.inventory_code, s.customer?.phone].filter(Boolean),
    right: [fmtINR(s.actual_price), fmtDate(s.sale_date)].filter(Boolean),
    match: s.match, // where the search matched when it isn't visible on the row
  }));
  const purchases = (data?.purchases || []).map(p => ({
    key: `p${p.id}`, href: `/dashboard/purchases/${p.id}`, kind: 'Purchase', archived: p.archived, type: p.type,
    code: p.purchase_code || `Purchase #${p.id}`,
    title: p.location || p.seller_details || 'No location',
    meta: [p.plot_no && `Plot ${p.plot_no}`, p.sl_no && `SL ${p.sl_no}`, p.location && p.seller_details && p.seller_details.split('\n')[0]].filter(Boolean),
    right: [p.purchased_area ? `${Number(p.purchased_area).toLocaleString('en-IN')} ${p.purchased_area_details || ''}`.trim() : null].filter(Boolean),
    match: p.match, // where the search matched when it isn't visible on the row, e.g. inside Advance Payment Details
  }));
  return { sales, purchases, salesTotal: data?.sales_total ?? sales.length, purchasesTotal: data?.purchases_total ?? purchases.length };
}

// Ctrl+K (⌘K on Mac) search across sales and purchases. `canSales` / `canPurchases` only shape the
// hints; the server decides what each user may see.
export default function GlobalSearch({ canSales, canPurchases }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const [tab, setTab] = useState(canSales ? 'sales' : 'purchases');
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const reqId = useRef(0);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  const close = useCallback(() => { setOpen(false); }, []);

  // Open with Ctrl+K / ⌘K from anywhere in the dashboard; Esc closes
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(o => !o);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setActive(0);
    const t = setTimeout(() => inputRef.current?.select(), 0);
    return () => clearTimeout(t);
  }, [open]);

  // Search as you type (debounced); ignore replies to older searches
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (term.length < 2) { setData(null); setLoading(false); setError(''); return; }
    setLoading(true);
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      try {
        const d = await apiGet(`/search?q=${encodeURIComponent(term)}`);
        if (id !== reqId.current) return;
        setData(d); setError(''); setActive(0);
        // Stay on the chosen pill if it has matches, otherwise jump to the first pill that does
        setTab(cur => {
          const n = { sales: d?.sales_total || 0, purchases: d?.purchases_total || 0 };
          if (n[cur]) return cur;
          return ['sales', 'purchases'].find(k => d?.[k] != null && n[k]) || cur;
        });
      } catch (e) {
        if (id !== reqId.current) return;
        setError(e.message || 'Search failed'); setData(null);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, open]);

  const { sales, purchases, salesTotal, purchasesTotal } = toItems(data);
  // One pill per module the user may view; the pills work as tabs over the results
  const tabs = [
    canSales     && { key: 'sales',     label: 'Sales',     items: sales,     total: salesTotal },
    canPurchases && { key: 'purchases', label: 'Purchases', items: purchases, total: purchasesTotal },
  ].filter(Boolean);
  const current = tabs.find(t => t.key === tab) || tabs[0];
  const all = current?.items || [];
  const switchTab = (key) => { setTab(key); setActive(0); inputRef.current?.focus(); };
  const nextTab = (dir) => {
    if (tabs.length < 2) return;
    const i = tabs.findIndex(t => t.key === current.key);
    switchTab(tabs[(i + dir + tabs.length) % tabs.length].key);
  };

  const go = (item) => {
    if (!item) return;
    close();
    router.push(item.href);
  };

  const onInputKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (all.length ? (a + 1) % all.length : 0)); }
    else if (e.key === 'ArrowUp')   { e.preventDefault(); setActive(a => (all.length ? (a - 1 + all.length) % all.length : 0)); }
    else if (e.key === 'Enter')     { e.preventDefault(); go(all[active]); }
    else if (e.key === 'Tab' && tabs.length > 1) { e.preventDefault(); nextTab(e.shiftKey ? -1 : 1); }
  };

  // Keep the highlighted row in view while moving with the arrow keys
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const what = canSales && canPurchases ? 'sales and purchases' : canSales ? 'sales' : 'purchases';
  const term = q.trim();

  const renderRow = (item, idx) => (
    <button key={item.key} type="button" data-idx={idx} onMouseMove={() => setActive(idx)} onClick={() => go(item)}
      className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${idx === active ? 'bg-[#875A7B]/10' : 'hover:bg-gray-50'}`}>
      <span className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold ${item.kind === 'Sale' ? 'bg-violet-100 text-violet-700' : 'bg-emerald-100 text-emerald-700'}`}>
        {item.kind === 'Sale' ? 'S' : 'P'}
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-xs font-semibold text-[#875A7B] shrink-0"><Highlight text={item.code} q={term} /></span>
          <span className="text-sm font-semibold text-gray-900 truncate"><Highlight text={item.title} q={term} /></span>
          {item.type && <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-gray-100 text-gray-900">{TYPE_LABEL[item.type] || item.type}</span>}
          {item.archived && <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 ring-1 ring-amber-200">Archived</span>}
        </span>
        {item.meta.length > 0 && (
          <span className="block text-xs text-gray-900 truncate mt-0.5">
            {item.meta.map((m, i) => <span key={i}>{i > 0 && ' · '}<Highlight text={m} q={term} /></span>)}
          </span>
        )}
        {item.match && (
          <span className="flex flex-col items-start sm:flex-row sm:items-baseline gap-0.5 sm:gap-1.5 mt-1 min-w-0 text-xs">
            <span className="shrink-0 text-[10px] font-semibold text-[#875A7B] bg-[#875A7B]/10 px-1.5 py-px rounded">{item.match.label}</span>
            <span className="min-w-0 max-w-full line-clamp-2 text-gray-700 break-words"><Highlight text={item.match.text} q={term} /></span>
          </span>
        )}
      </span>
      {item.right.length > 0 && <span className="shrink-0 text-right text-xs text-gray-900 tabular-nums leading-tight">{item.right.map((r, i) => <span key={i} className={i === 0 ? 'block font-semibold text-gray-900' : 'block'}>{r}</span>)}</span>}
    </button>
  );

  const searched = term.length >= 2 && data && !error;
  const pills = (
    <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-100 shrink-0" role="tablist" aria-label="Search in">
      {tabs.map(t => {
        const on = t.key === current?.key;
        const hits = searched && t.total > 0;
        return (
          <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => switchTab(t.key)}
            className={`flex items-center gap-1.5 h-7 pl-3 ${searched ? 'pr-1' : 'pr-3'} rounded-full text-xs font-semibold transition ${
              on ? 'bg-[#875A7B] text-white shadow-sm'
                 : hits ? 'bg-[#875A7B]/10 text-[#875A7B] ring-1 ring-[#875A7B]/30 hover:bg-[#875A7B]/15'
                 : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
            {t.label}
            {searched && (
              <span className={`min-w-[1.25rem] h-5 px-1.5 rounded-full text-[11px] leading-5 text-center tabular-nums ${
                on ? 'bg-white/25 text-white' : hits ? 'bg-[#875A7B] text-white' : 'bg-white text-gray-500'}`}>
                {t.total.toLocaleString('en-IN')}
              </span>
            )}
          </button>
        );
      })}
      {tabs.length > 1 && <span className="hidden sm:inline ml-auto text-[11px] text-gray-500"><kbd className="font-semibold text-gray-700">Tab</kbd> switch</span>}
    </div>
  );

  return (
    <>
      {/* Header button */}
      {/* Just the magnifier below 1536px so it never crowds the menu; full "Search Ctrl K" on wide screens */}
      <button type="button" onClick={() => setOpen(true)} title={`Search ${what} (${isMac ? '⌘' : 'Ctrl'}+K)`} aria-label={`Search ${what}`}
        className="flex items-center justify-center gap-2 h-8 w-8 2xl:w-auto 2xl:px-2.5 rounded-md text-xs text-white/70 hover:text-white bg-white/10 hover:bg-white/15 transition shrink-0">
        <svg className="w-4 h-4 2xl:w-3.5 2xl:h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" strokeWidth="2" /><path strokeLinecap="round" strokeWidth="2" d="m20 20-3.5-3.5" /></svg>
        <span className="hidden 2xl:inline">Search</span>
        <kbd className="hidden 2xl:inline text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/15 text-white/80">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center sm:pt-[6vh] sm:px-4" role="dialog" aria-modal="true" aria-label={`Search ${what}`}>
          <div className="absolute inset-0 bg-gray-900/40" onMouseDown={close} />
          <div className="relative w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-[900px] flex flex-col bg-white sm:rounded-xl shadow-2xl ring-1 ring-black/5 overflow-hidden">
            <div className="flex items-center gap-3 px-4 border-b border-gray-100 shrink-0">
              <svg className="w-5 h-5 text-gray-900 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" strokeWidth="2" /><path strokeLinecap="round" strokeWidth="2" d="m20 20-3.5-3.5" /></svg>
              <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onInputKey}
                placeholder={`Search ${what}: any detail, name, cheque no, amount…`}
                className="flex-1 h-14 text-base text-gray-900 placeholder:text-gray-400 outline-none bg-transparent" />
              {loading && <span className="w-4 h-4 border-2 border-gray-200 border-t-[#875A7B] rounded-full animate-spin shrink-0" aria-label="Searching" />}
              <kbd className="hidden sm:inline text-[10px] font-semibold px-1.5 py-0.5 rounded border border-gray-200 text-gray-900 shrink-0">Esc</kbd>
              <button type="button" onClick={close} className="sm:hidden text-sm font-semibold text-[#875A7B] px-1 shrink-0">Close</button>
            </div>

            {pills}

            <div ref={listRef} className="flex-1 min-h-0 sm:min-h-[8rem] overflow-y-auto">
              {term.length < 2 ? (
                <div className="px-4 py-8 text-center text-sm text-gray-900">
                  Type at least 2 characters to search {what}.
                  <div className="mt-1 text-xs">Every field is searched: codes, customer, seller, broker, plot, payment details, cheque numbers, notes, comments, instalment and payment-log remarks, and exact amounts.</div>
                </div>
              ) : error ? (
                <div className="px-4 py-8 text-center text-sm text-red-600">{error}</div>
              ) : !data ? (
                <div className="px-4 py-8 text-center text-sm text-gray-900">Searching…</div>
              ) : all.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-gray-900">No {current?.label.toLowerCase()} match “{term}”.</div>
              ) : (
                <div className="py-1">{all.map((it, i) => renderRow(it, i))}</div>
              )}
            </div>

            <div className={`${searched && current && current.total > all.length ? 'flex' : 'hidden sm:flex'} items-center gap-4 px-4 py-2 border-t border-gray-100 bg-gray-50 text-[11px] text-gray-900 shrink-0`}>
              <span className="hidden sm:inline"><kbd className="font-semibold text-gray-900">↑ ↓</kbd> move</span>
              <span className="hidden sm:inline"><kbd className="font-semibold text-gray-900">Enter</kbd> open</span>
              <span className="hidden sm:inline"><kbd className="font-semibold text-gray-900">Esc</kbd> close</span>
              {searched && current && current.total > all.length && (
                <span className="ml-auto">Showing {all.length} of {current.total.toLocaleString('en-IN')} — type more to narrow down</span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
