import { useState } from 'react';
import clsx from 'clsx';
import { Check, ChevronDown, Layers, Lock, Plus, Settings2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Wallet } from '@/lib/types';
import { slotColor } from '@/lib/constants';
import { formatRp } from '@/lib/money';
import { setActiveWallet, useApp } from '@/store/app';
import { useWalletBalances, useWallets, useWalletScope } from '@/hooks/useWallets';
import { Sheet } from '@/components/ui/Sheet';
import { WalletForm } from './WalletForm';

export function WalletIcon({ wallet, size = 40 }: { wallet: Pick<Wallet, 'icon' | 'color'> | null; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[14px]" style={{ width: size, height: size }} aria-hidden>
      <span className="absolute inset-0" style={{ background: wallet ? slotColor(wallet.color) : 'var(--surface-3)', opacity: wallet ? 0.18 : 1 }} />
      <span className="relative" style={{ fontSize: size * 0.48 }}>
        {wallet ? wallet.icon ?? '💰' : <Layers className="size-[18px] text-ink-2" />}
      </span>
    </span>
  );
}

export function ViewOnlyBadge({ className, onBrand }: { className?: string; onBrand?: boolean }) {
  return (
    <span className={clsx(
      'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide',
      onBrand ? 'bg-white/14 text-on-brand' : 'bg-surface-3 text-ink-2',
      className,
    )}>
      <Lock className="size-3" /> VIEW ONLY
    </span>
  );
}

export function SharedBadge({ className }: { className?: string }) {
  return <span className={clsx('whitespace-nowrap rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-bold text-ink-2', className)}>BERSAMA</span>;
}

/** Tombol "Wallet aktif" + sheet untuk berpindah wallet dengan satu ketukan. */
export function WalletSwitcher({ className, compact }: { className?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const { wallet, isAll, viewOnly } = useWalletScope();
  const balances = useWalletBalances();
  const { visible } = useWallets();
  const total = isAll ? visible.reduce((s, w) => s + (balances.get(w.id)?.balance ?? 0), 0) : balances.get(wallet!.id)?.balance ?? 0;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={clsx(
          'flex w-full items-center gap-3 rounded-[22px] border border-line bg-surface text-left transition hover:border-ink-3 active:scale-[0.99]',
          compact ? 'px-3 py-2.5' : 'px-4 py-3',
          className,
        )}
      >
        <WalletIcon wallet={wallet} size={compact ? 36 : 40} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="whitespace-nowrap text-[11.5px] font-semibold uppercase tracking-wide text-ink-3">Wallet aktif</span>
            {viewOnly && <ViewOnlyBadge className="!py-0 !text-[10px]" />}
          </span>
          <span className="block truncate text-[15px] font-bold">{wallet ? wallet.name : 'Semua wallet'}</span>
        </span>
        <span className="tnum shrink-0 text-[15px] font-bold">{formatRp(total)}</span>
        <ChevronDown className="size-4 shrink-0 text-ink-3" />
      </button>
      <WalletPickerSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function WalletPickerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const active = useApp((s) => s.activeWallet);
  const { groups, visible, inactive, role } = useWallets();
  const balances = useWalletBalances();
  const [formOpen, setFormOpen] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const totalAll = visible.reduce((s, w) => s + (balances.get(w.id)?.balance ?? 0), 0);

  const pick = (id: string) => {
    setActiveWallet(id);
    onClose();
  };

  const Row = ({ w }: { w: Wallet }) => {
    const r = role(w.id);
    return (
      <li>
        <button onClick={() => pick(w.id)} aria-pressed={active === w.id}
          className={clsx('flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-surface-2', active === w.id && 'bg-surface-2', !w.active && 'opacity-60')}>
          <WalletIcon wallet={w} size={40} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold">{w.name}</span>
            <span className="mt-0.5 flex items-center gap-1.5">
              <span className="tnum text-[13px] text-ink-2">{formatRp(balances.get(w.id)?.balance ?? 0)}</span>
              {r === 'viewer' && <ViewOnlyBadge />}
              {!w.active && <span className="text-[12px] text-ink-3">Nonaktif</span>}
            </span>
          </span>
          {active === w.id && <Check className="size-5 text-pos" />}
        </button>
      </li>
    );
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Pilih wallet" labelledBy="wallet-picker-title"
        footer={
          <div className="flex gap-2">
            <Link to="/pengaturan#wallet" onClick={onClose} className="inline-flex h-11 items-center gap-2 rounded-2xl px-4 text-[14px] font-semibold text-ink-2 hover:bg-surface-3">
              <Settings2 className="size-4" /> Kelola
            </Link>
            <button onClick={() => setFormOpen(true)} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-brand text-[15px] font-semibold text-on-brand transition hover:bg-brand-2 dark:bg-on-brand dark:text-brand">
              <Plus className="size-4" /> Tambah Wallet
            </button>
          </div>
        }>
        <div className="space-y-4 pt-1">
          <ul className="-mx-2">
            <li>
              <button onClick={() => pick('all')} aria-pressed={active === 'all'}
                className={clsx('flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-surface-2', active === 'all' && 'bg-surface-2')}>
                <WalletIcon wallet={null} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">Semua wallet</span>
                  <span className="block tnum text-[13px] text-ink-2">Total {formatRp(totalAll)}</span>
                </span>
                {active === 'all' && <Check className="size-5 text-pos" />}
              </button>
            </li>
          </ul>
          {groups.map((g) => (
            <section key={g.key}>
              <h3 className="mb-1 text-[12.5px] font-bold uppercase tracking-wide text-ink-3">{g.label}</h3>
              <ul className="-mx-2">{g.wallets.map((w) => <Row key={w.id} w={w} />)}</ul>
            </section>
          ))}
          {inactive.length > 0 && (
            <section>
              <button onClick={() => setShowInactive((v) => !v)} className="text-[13px] font-semibold text-ink-2 hover:text-ink">
                {showInactive ? 'Sembunyikan' : 'Lihat'} {inactive.length} wallet nonaktif
              </button>
              {showInactive && <ul className="-mx-2 mt-1">{inactive.map((w) => <Row key={w.id} w={w} />)}</ul>}
            </section>
          )}
        </div>
      </Sheet>
      <WalletForm open={formOpen} onClose={() => setFormOpen(false)} onSaved={(w) => { setActiveWallet(w.id); onClose(); }} />
    </>
  );
}

/** Dropdown pilih wallet di form (Masuk ke / Ambil dari / Ke wallet). */
export function WalletSelect({
  id, value, onChange, wallets, exclude, placeholder,
}: {
  id?: string;
  value: string | null;
  onChange: (id: string) => void;
  wallets: Wallet[];
  exclude?: string | null;
  placeholder?: string;
}) {
  const balances = useWalletBalances();
  const list = wallets.filter((w) => w.id !== exclude);
  const current = list.find((w) => w.id === value) ?? null;
  return (
    <div className="relative">
      <select
        id={id}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="block h-13 w-full appearance-none rounded-2xl border border-line bg-surface-2 py-3 pl-4 pr-10 text-[15px] font-semibold outline-none transition focus:border-ink-3 focus:bg-surface"
      >
        {!current && <option value="" disabled>{placeholder ?? 'Pilih wallet'}</option>}
        {list.map((w) => (
          <option key={w.id} value={w.id}>{w.icon ?? '💰'} {w.name} — {formatRp(balances.get(w.id)?.balance ?? 0)}</option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
    </div>
  );
}
