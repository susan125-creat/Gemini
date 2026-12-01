import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import {
  Activity as ActivityIcon, BarChart3, Bell, CalendarDays, CloudOff, FileText, Home, List, Plus,
  RefreshCw, Settings, Target, User,
} from 'lucide-react';
import { markNotificationsRead, openAdd, resync, useApp } from '@/store/app';
import { useMe } from '@/hooks/useRoom';
import { useWalletScope } from '@/hooks/useWallets';
import { relativeTime } from '@/lib/dates';
import { Wordmark } from '@/components/ui/Logo';
import { Avatar, AvatarPair } from '@/components/ui/Avatar';
import { Sheet } from '@/components/ui/Sheet';
import { IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

const NAV = [
  { to: '/', label: 'Dashboard', icon: Home, end: true },
  { to: '/transaksi', label: 'Transaksi', icon: List },
  { to: '/hari-ini', label: 'Hari ini', icon: CalendarDays },
  { to: '/budget', label: 'Budget', icon: Target },
  { to: '/laporan', label: 'Laporan', icon: FileText },
  { to: '/statistik', label: 'Statistik', icon: BarChart3 },
  { to: '/aktivitas', label: 'Activity Log', icon: ActivityIcon },
  { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
];

const MOBILE_NAV = [
  { to: '/', label: 'Dashboard', icon: Home, end: true },
  { to: '/transaksi', label: 'Transaksi', icon: List },
  { to: '/budget', label: 'Budget', icon: Target },
  { to: '/laporan', label: 'Laporan', icon: FileText },
  { to: '/profil', label: 'Profil', icon: User },
];

export function SyncStatus({ compact }: { compact?: boolean }) {
  const online = useApp((s) => s.online);
  const realtime = useApp((s) => s.realtime);
  const pending = useApp((s) => s.pending);
  const lastSync = useApp((s) => s.lastSync);
  const [spin, setSpin] = useState(false);
  let label = 'Tersinkron';
  let dot = 'var(--income)';
  if (!online) { label = pending ? `Offline · ${pending} menunggu` : 'Offline'; dot = 'var(--ink-3)'; }
  else if (pending) { label = `Menyinkronkan ${pending}`; dot = 'var(--want)'; }
  else if (realtime === 'connecting') { label = 'Menghubungkan'; dot = 'var(--want)'; }
  else if (realtime === 'error') { label = 'Realtime terputus'; dot = 'var(--want)'; }
  return (
    <button
      onClick={async () => { setSpin(true); await resync('manual'); setSpin(false); }}
      title={lastSync ? `Sinkron terakhir ${relativeTime(lastSync)}. Ketuk untuk memperbarui.` : 'Perbarui data'}
      className={clsx('inline-flex items-center gap-2 rounded-full text-[12.5px] font-semibold text-ink-2 transition hover:text-ink', compact ? 'px-2 py-1' : 'px-3 py-1.5 hover:bg-surface-3')}
    >
      {!online ? <CloudOff className="size-3.5" /> : spin ? <RefreshCw className="size-3.5 animate-spin" /> : (
        <span className="relative flex size-2">
          {realtime === 'live' && !pending && <span className="absolute inline-flex size-full animate-ping rounded-full opacity-40" style={{ background: dot, animationDuration: '2.5s' }} />}
          <span className="relative inline-flex size-2 rounded-full" style={{ background: dot }} />
        </span>
      )}
      {(!compact || !online || pending > 0) && <span>{label}</span>}
    </button>
  );
}

function NotificationsButton() {
  const notifications = useApp((s) => s.notifications);
  const [open, setOpen] = useState(false);
  const unread = notifications.filter((n) => !n.read).length;
  return (
    <>
      <IconButton label={unread ? `Notifikasi (${unread} baru)` : 'Notifikasi'} onClick={() => { setOpen(true); }} className="relative">
        <Bell className="size-[20px]" />
        {unread > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-[var(--expense)] ring-2 ring-paper" />}
      </IconButton>
      <Sheet open={open} onClose={() => { setOpen(false); markNotificationsRead(); }} title="Notifikasi" labelledBy="notif-title">
        {notifications.length === 0 ? (
          <EmptyState title="Belum ada notifikasi" body="Kamu akan diberi tahu saat pasanganmu mencatat transaksi, budget hampir habis, atau tagihan jatuh tempo." />
        ) : (
          <ul className="-mx-2 pb-2">
            {notifications.map((n) => (
              <li key={n.id} className={clsx('flex gap-3 rounded-2xl px-2 py-3', !n.read && 'bg-surface-2')}>
                <span className="text-[18px] leading-6" aria-hidden>{n.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] leading-snug">{n.text}</p>
                  <p className="mt-0.5 text-[12px] text-ink-3">{relativeTime(n.at)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}

function Sidebar() {
  const room = useApp((s) => s.room);
  const people = useApp((s) => s.people);
  const { person, device } = useMe();
  const { viewOnly } = useWalletScope();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r border-line bg-paper px-4 py-6 lg:flex">
      <div className="px-2"><Wordmark /></div>
      <div className="mt-6 rounded-2xl border border-line bg-surface p-3">
        <div className="flex items-center gap-2.5">
          <AvatarPair people={people} size={28} />
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-bold">{room?.name}</p>
            <p className="text-[12px] text-ink-3">{people.length} orang</p>
          </div>
        </div>
      </div>
      {!viewOnly && (
        <button
          onClick={() => openAdd('expense')}
          className="mt-4 flex h-12 items-center justify-center gap-2 rounded-2xl bg-brand text-[15px] font-semibold text-on-brand transition hover:bg-brand-2 active:scale-[0.98] dark:bg-on-brand dark:text-brand"
        >
          <Plus className="size-5" /> Catat transaksi
        </button>
      )}
      <nav className="mt-5 flex-1 space-y-0.5" aria-label="Navigasi utama">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => clsx(
              'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14.5px] font-semibold transition-colors',
              isActive ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-line' : 'text-ink-2 hover:bg-surface-3 hover:text-ink',
            )}
          >
            <Icon className="size-[18px]" />
            {label}
          </NavLink>
        ))}
      </nav>
      <NavLink to="/profil" className={({ isActive }) => clsx('flex items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-surface-3', isActive && 'bg-surface ring-1 ring-line')}>
        <Avatar person={person} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-bold">{person?.name}</span>
          <span className="block truncate text-[12px] text-ink-3">{device?.device_name}</span>
        </span>
      </NavLink>
    </aside>
  );
}

function MobileTopBar() {
  const room = useApp((s) => s.room);
  const people = useApp((s) => s.people);
  return (
    <header className="sticky top-0 z-30 border-b border-transparent bg-[color-mix(in_srgb,var(--paper)_88%,transparent)] pt-safe backdrop-blur-md lg:hidden">
      <div className="flex h-14 items-center gap-2 px-4">
        <NavLink to="/profil" className="flex min-w-0 flex-1 items-center gap-2.5" aria-label="Profil dan ruang">
          <AvatarPair people={people} size={30} />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-bold leading-tight">{room?.name}</span>
            <span className="block"><SyncStatus compact /></span>
          </span>
        </NavLink>
        <NotificationsButton />
      </div>
    </header>
  );
}

function BottomNav() {
  return (
    <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[color-mix(in_srgb,var(--surface)_94%,transparent)] pb-safe backdrop-blur-md lg:hidden">
      <div className="mx-auto flex h-16 max-w-xl items-stretch">
        {MOBILE_NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => clsx('flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors', isActive ? 'text-ink' : 'text-ink-3')}
          >
            {({ isActive }) => (
              <>
                <span className={clsx('flex h-7 w-12 items-center justify-center rounded-full transition-colors', isActive && 'bg-brand-soft')}>
                  <Icon className="size-[20px]" strokeWidth={isActive ? 2.4 : 2} />
                </span>
                {label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

function Fab() {
  const { pathname } = useLocation();
  const { viewOnly } = useWalletScope();
  // Di wallet VIEW ONLY tidak ada tombol tambah transaksi
  if (pathname === '/profil' || pathname === '/pengaturan' || viewOnly) return null;
  return (
    <button
      onClick={() => openAdd('expense')}
      aria-label="Catat transaksi"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-30 flex size-14 items-center justify-center rounded-[20px] bg-brand text-on-brand shadow-pop transition active:scale-95 dark:bg-on-brand dark:text-brand lg:hidden"
    >
      <Plus className="size-6" strokeWidth={2.5} />
    </button>
  );
}

function DesktopTopBar() {
  return (
    <div className="sticky top-0 z-20 hidden h-14 items-center justify-end gap-2 bg-[color-mix(in_srgb,var(--paper)_88%,transparent)] px-10 backdrop-blur-md lg:flex">
      <SyncStatus />
      <NotificationsButton />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const online = useApp((s) => s.online);
  const fromCache = useApp((s) => s.fromCache);
  return (
    <div className="min-h-dvh overflow-x-clip">
      <Sidebar />
      <div className="lg:pl-[264px]">
        <MobileTopBar />
        <DesktopTopBar />
        {!online && (
          <div className="mx-4 mt-2 flex items-center gap-2 rounded-2xl bg-surface-3 px-4 py-2.5 text-[13px] font-medium text-ink-2 lg:mx-10">
            <CloudOff className="size-4 shrink-0" />
            Kamu sedang offline. Transaksi baru tetap disimpan dan otomatis tersinkron saat internet kembali.
          </div>
        )}
        {online && fromCache && (
          <div className="mx-4 mt-2 rounded-2xl bg-surface-3 px-4 py-2 text-[13px] text-ink-2 lg:mx-10">Memuat data terbaru…</div>
        )}
        <main className="mx-auto w-full max-w-[1120px] px-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-10 lg:pb-16">{children}</main>
      </div>
      <BottomNav />
      <Fab />
    </div>
  );
}
