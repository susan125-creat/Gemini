import { memo, useMemo } from 'react';
import clsx from 'clsx';
import { ArrowLeftRight, CloudOff } from 'lucide-react';
import type { Category, Person, Transaction, Wallet } from '@/lib/types';
import { dayHeading, fmtTime, toDateInput } from '@/lib/dates';
import { formatRp } from '@/lib/money';
import { slotColor, NECESSITY_LABEL } from '@/lib/constants';
import { transferDirection, type WalletScope } from '@/lib/wallets';
import { TxAmount } from '@/components/ui/Money';
import { openDetail } from '@/store/app';

export function CategoryTile({ icon, color, size = 42, transfer }: { icon?: string | null; color?: number | null; size?: number; transfer?: boolean }) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[14px]"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <span className="absolute inset-0" style={{ background: transfer ? 'var(--surface-3)' : slotColor(color), opacity: transfer ? 1 : 0.16 }} />
      <span className="relative" style={{ fontSize: size * 0.46 }}>
        {transfer ? <ArrowLeftRight className="size-[18px] text-ink-2" /> : icon ?? '💳'}
      </span>
    </span>
  );
}

export interface TxLookups {
  categories: Map<string, Category>;
  people: Map<string, Person>;
  wallets?: Map<string, Wallet>;
}

export const walletName = (id: string | null | undefined, l: TxLookups) =>
  (id && l.wallets?.get(id)?.name) || 'wallet lain';

/** Judul transaksi. Transfer ditulis relatif terhadap wallet yang sedang dilihat. */
export function txTitle(t: Transaction, l: TxLookups, scope?: WalletScope | null): string {
  if (t.type === 'transfer') {
    const from = walletName(t.source_wallet_id ?? t.wallet_id, l);
    const to = walletName(t.destination_wallet_id, l);
    const dir = transferDirection(t, scope ?? null);
    if (dir === 'out') return `Transfer ke ${to}`;
    if (dir === 'in') return `Transfer dari ${from}`;
    return `${from} → ${to}`;
  }
  const sub = t.subcategory_id ? l.categories.get(t.subcategory_id) : undefined;
  const cat = t.category_id ? l.categories.get(t.category_id) : undefined;
  return sub?.name ?? cat?.name ?? 'Transaksi';
}

export function txIcon(t: Transaction, l: TxLookups) {
  const cat = t.category_id ? l.categories.get(t.category_id) : undefined;
  return { icon: cat?.icon ?? null, color: cat?.color ?? null };
}

export const TxRow = memo(function TxRow({ t, l, showDate, balanceAfter, scope }: { t: Transaction; l: TxLookups; showDate?: boolean; balanceAfter?: number; scope?: WalletScope | null }) {
  const { icon, color } = txIcon(t, l);
  const who = l.people.get(t.person_id)?.name ?? '—';
  const title = txTitle(t, l, scope);
  // Saat melihat beberapa wallet sekaligus, tampilkan wallet transaksi
  const wallet = t.type !== 'transfer' && (!scope || scope.size > 1) ? l.wallets?.get(t.wallet_id) : undefined;
  const desc = [wallet ? `${wallet.icon ?? ''} ${wallet.name}`.trim() : null, t.note || t.reason].filter(Boolean).join(' · ');
  return (
    <li>
      <button
        onClick={() => openDetail(t.id)}
        className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors hover:bg-surface-2 active:bg-surface-3"
      >
        <CategoryTile icon={icon} color={color} transfer={t.type === 'transfer'} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold">{title}</span>
            {t._pending && <CloudOff className="size-3.5 shrink-0 text-ink-3" aria-label="Menunggu sinkronisasi" />}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-2">
            <span className="tnum">{showDate ? `${t.occurred_at.slice(8, 10)}/${t.occurred_at.slice(5, 7)} ` : ''}{fmtTime(t.occurred_at)}</span>
            {t.necessity && (
              <span
                className={clsx('rounded-md px-1.5 py-px text-[11px] font-bold', t.necessity === 'need' ? 'text-need' : 'text-warn')}
                style={{ background: t.necessity === 'need' ? 'color-mix(in srgb, var(--need) 12%, transparent)' : 'var(--warn-soft)' }}
              >
                {NECESSITY_LABEL[t.necessity]}
              </span>
            )}
            <span className="truncate">{desc ? desc : `oleh ${who}`}</span>
          </span>
        </span>
        <span className="flex flex-col items-end">
          <TxAmount type={t.type} amount={t.amount} className="text-[15px]" direction={t.type === 'transfer' ? transferDirection(t, scope ?? null) : undefined} />
          {balanceAfter !== undefined ? (
            <span className="mt-0.5 tnum text-[11.5px] text-ink-3">saldo {formatRp(balanceAfter)}</span>
          ) : desc ? (
            <span className="mt-0.5 text-[11.5px] text-ink-3">{who}</span>
          ) : null}
        </span>
      </button>
    </li>
  );
});

/** Timeline transaksi dikelompokkan per hari, dengan total pengeluaran harian. */
export function TxTimeline({ txs, l, limit, scope }: { txs: Transaction[]; l: TxLookups; limit?: number; scope?: WalletScope | null }) {
  const groups = useMemo(() => {
    const list = limit ? txs.slice(0, limit) : txs;
    const map = new Map<string, Transaction[]>();
    for (const t of list) {
      const k = toDateInput(new Date(t.occurred_at));
      const arr = map.get(k);
      if (arr) arr.push(t);
      else map.set(k, [t]);
    }
    return [...map.entries()];
  }, [txs, limit]);

  return (
    <div className="space-y-5">
      {groups.map(([day, items]) => {
        const spent = items.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
        const earned = items.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
        return (
          <section key={day} aria-label={dayHeading(items[0].occurred_at)}>
            <div className="sticky top-0 z-[1] -mx-2 flex items-baseline justify-between bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] px-2 py-1.5 backdrop-blur">
              <h3 className="text-[13px] font-bold text-ink-2">{dayHeading(items[0].occurred_at)}</h3>
              <p className="tnum text-[12.5px] text-ink-3">
                {earned > 0 && <span className="mr-2 text-pos">+{formatRp(earned)}</span>}
                {spent > 0 && <span>−{formatRp(spent)}</span>}
              </p>
            </div>
            <ul className="-mx-2">{items.map((t) => <TxRow key={t.id} t={t} l={l} scope={scope} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}
