'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import usePermissions from '@/lib/usePermissions';
import { apiGet } from '@/lib/api';
import { UPLOADS_URL } from '@/lib/config';
import GlobalSearch from './_components/GlobalSearch';

function WaffleIcon() {
  const colors = ['#E74C3C', '#3498DB', '#F1C40F', '#2ECC71', '#9B59B6', '#1ABC9C', '#E67E22', '#34495E', '#E91E63'];
  return (
    <svg width="16" height="16" viewBox="0 0 16 16">
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <rect key={i} x={(i % 3) * 5.5} y={Math.floor(i / 3) * 5.5} width="4" height="4" rx="0.5" fill={colors[i]} />
      ))}
    </svg>
  );
}

function NavDropdown({ label, items, pathname, isVisible, isActive }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const visibleItems = items.filter((item) => isVisible(item.perm));
  if (visibleItems.length === 0) return null;

  const groupActive = visibleItems.some((item) => isActive(item.href, item.exact));

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 px-3 py-1 rounded text-sm transition-colors whitespace-nowrap"
        style={groupActive || open
          ? { backgroundColor: 'rgba(255,255,255,0.18)', color: '#fff', fontWeight: 500 }
          : { color: 'rgba(255,255,255,0.65)' }}
      >
        {label}
        <svg className="w-3 h-3 opacity-70" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 bg-white border border-gray-200 rounded-lg shadow-xl z-50 overflow-hidden min-w-[160px]">
          {visibleItems.map((item) => {
            const active = isActive(item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="block px-4 py-2.5 text-sm transition-colors whitespace-nowrap"
                style={active
                  ? { backgroundColor: '#f3eef6', color: '#714B67', fontWeight: 500 }
                  : { color: '#111827' }}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function DashboardLayout({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { me, can, loading: permLoading } = usePermissions();
  const [companyName, setCompanyName] = useState('');
  const [companyLogo, setCompanyLogo] = useState(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef(null);

  // Esc closes the mobile menu (links close it themselves when tapped)
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  useEffect(() => {
    apiGet('/settings').then((s) => {
      if (s.company_name) {
        setCompanyName(s.company_name);
        document.title = s.company_name;
      }
      if (s.company_logo) setCompanyLogo(`${UPLOADS_URL}${s.company_logo}`);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const singleItems = [
    { label: 'Dashboard', href: '/dashboard',           perm: 'DASHBOARD_VIEW', exact: true },
    { label: 'Purchases', href: '/dashboard/purchases', perm: 'PURCHASE_VIEW'  },
    { label: 'Inventory', href: '/dashboard/inventory', perm: 'INVENTORY_VIEW' },
    { label: 'Sales',     href: '/dashboard/sales',     perm: 'SALE_VIEW'      },
    { label: 'Projects',  href: '/dashboard/projects',  perm: 'PROJECT_VIEW'   },
    { label: 'Reports',   href: '/dashboard/reports',   perm: 'REPORTS_VIEW'   },
    { label: 'Notes',          href: '/dashboard/notes',          perm: 'NOTE_VIEW'      },
    { label: 'Layout Builder', href: '/dashboard/layout-builder', perm: 'LAYOUT_VIEW'    },
  ];

  const peopleItems = [
    { label: 'Customers', href: '/dashboard/customers', perm: 'CUSTOMER_VIEW' },
    { label: 'Brokers',   href: '/dashboard/brokers',   perm: 'BROKER_VIEW'   },
  ];

  const adminItems = [
    { label: 'Users',      href: '/dashboard/users',       perm: 'USER_VIEW'     },
    { label: 'Roles',      href: '/dashboard/roles',       perm: 'ROLE_VIEW'     },
    { label: 'Settings',   href: '/dashboard/settings',    perm: 'SETTINGS_VIEW' },
    { label: 'Audit Logs', href: '/dashboard/audit-logs',  perm: 'AUDIT_VIEW'    },
  ];

  const isVisible = (perm) => {
    if (!perm) return true;
    if (me?.is_system) return true;
    return can(perm);
  };

  const isActive = (href, exact) => exact ? pathname === href : pathname === href || pathname.startsWith(href + '/');
  const initials = me?.name ? me.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase() : '?';

  const handleLogout = () => {
    localStorage.removeItem('token');
    router.push('/login');
  };

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-white">
      <header className="flex items-center px-2 py-3 shrink-0 z-40 print:hidden" style={{ backgroundColor: '#1f2330' }}>
        {/* Menu button: below 1280px the links move into a side panel */}
        {!permLoading && (
          <button type="button" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen}
            className="xl:hidden flex items-center justify-center w-8 h-8 mr-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 transition shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
        )}
        <div className="flex items-center justify-center w-8 h-8 rounded shrink-0">
          {companyLogo
            ? <img src={companyLogo} alt={companyName} className="w-8 h-8 object-contain rounded"
                onError={() => setCompanyLogo(null)} />
            : <WaffleIcon />}
        </div>
        <div className="flex items-center gap-2 mx-2 min-w-0 flex-1 xl:flex-none xl:shrink-0">
          <span className="text-white font-semibold text-sm truncate xl:max-w-56">{companyName}</span>
        </div>
        <div className="hidden xl:block w-px h-5 bg-white/20 mr-2 shrink-0" />

        {!permLoading && (
          <nav className="hidden xl:flex items-center gap-0.5 flex-1 min-w-0">
            {singleItems.filter((item) => isVisible(item.perm)).map((item) => {
              const active = isActive(item.href, item.exact);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="shrink-0 px-3 py-1 rounded text-sm transition-colors whitespace-nowrap"
                  style={active ? { backgroundColor: 'rgba(255,255,255,0.18)', color: '#fff', fontWeight: 500 } : { color: 'rgba(255,255,255,0.65)' }}
                >
                  {item.label}
                </Link>
              );
            })}

            <NavDropdown label="People" items={peopleItems} pathname={pathname} isVisible={isVisible} isActive={isActive} />
            <NavDropdown label="Admin"  items={adminItems}  pathname={pathname} isVisible={isVisible} isActive={isActive} />
          </nav>
        )}

        {!permLoading && (isVisible('SALE_VIEW') || isVisible('PURCHASE_VIEW')) && (
          <div className="ml-2"><GlobalSearch canSales={isVisible('SALE_VIEW')} canPurchases={isVisible('PURCHASE_VIEW')} /></div>
        )}

        <div className="flex items-center gap-1 ml-2 shrink-0" ref={menuRef}>
          <span className="text-white/60 text-xs hidden lg:block px-1 max-w-32 truncate">{me?.name}</span>
          <div className="relative">
            <button
              onClick={() => setUserMenuOpen((v) => !v)}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold hover:ring-2 hover:ring-white/30 transition"
              style={{ backgroundColor: '#875A7B' }}
              aria-label="Open user menu"
            >
              {initials}
            </button>
            {userMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-52 bg-white border border-gray-200 rounded-lg shadow-xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
                  <p className="text-sm font-semibold text-gray-800 truncate">{me?.name}</p>
                  <p className="text-xs text-gray-900 truncate">{me?.email}</p>
                </div>
                <button onClick={handleLogout} className="w-full px-4 py-2.5 text-sm text-gray-900 hover:bg-gray-50 transition text-left">Logout</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Side panel menu for tablets and phones */}
      {mobileOpen && !permLoading && (
        <div className="xl:hidden fixed inset-0 z-[90] print:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-gray-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] flex flex-col shadow-2xl" style={{ backgroundColor: '#1f2330' }}>
            <div className="flex items-center gap-2 px-3 py-3 border-b border-white/10">
              <div className="flex items-center justify-center w-8 h-8 rounded shrink-0">
                {companyLogo ? <img src={companyLogo} alt={companyName} className="w-8 h-8 object-contain rounded" /> : <WaffleIcon />}
              </div>
              <span className="flex-1 min-w-0 text-white font-semibold text-sm truncate">{companyName}</span>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu"
                className="flex items-center justify-center w-8 h-8 rounded-md text-white/70 hover:text-white hover:bg-white/10 transition shrink-0">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeWidth={2} d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
              {[
                { title: null, items: singleItems },
                { title: 'People', items: peopleItems },
                { title: 'Admin', items: adminItems },
              ].map((group) => {
                const items = group.items.filter((item) => isVisible(item.perm));
                if (items.length === 0) return null;
                return (
                  <div key={group.title || 'main'}>
                    {group.title && <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-white/40">{group.title}</div>}
                    {items.map((item) => {
                      const active = isActive(item.href, item.exact);
                      return (
                        <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)}
                          className="block px-3 py-2.5 rounded-md text-sm transition-colors"
                          style={active ? { backgroundColor: 'rgba(255,255,255,0.18)', color: '#fff', fontWeight: 500 } : { color: 'rgba(255,255,255,0.75)' }}>
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
            <div className="flex items-center gap-3 px-3 py-3 border-t border-white/10">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0" style={{ backgroundColor: '#875A7B' }}>{initials}</div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white truncate">{me?.name}</p>
                <p className="text-xs text-white/50 truncate">{me?.email}</p>
              </div>
              <button type="button" onClick={handleLogout} className="text-xs font-semibold text-white/70 hover:text-white px-2 py-1 rounded hover:bg-white/10 transition">Logout</button>
            </div>
          </aside>
        </div>
      )}

      <main className="flex-1 overflow-y-auto bg-white">{children}</main>
    </div>
  );
}
