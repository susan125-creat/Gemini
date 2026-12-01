import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { openAdd, useApp } from '@/store/app';
import { useLookups } from '@/hooks/useRoom';
import { useWalletScope } from '@/hooks/useWallets';
import { balance, filterPeriod, live, totals } from '@/lib/analytics';
import { signedAmount, type WalletScope } from '@/lib/wallets';
import { WalletSwitcher } from '@/components/wallet/WalletUI';
import { addDays, dayPeriod, fmt, isToday, startOfDay, toDateInput } from '@/lib/dates';
import { formatRp } from '@/lib/money';
import { Card } from '@/components/ui/Section';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TxRow } from '@/components/tx/TxList';

export function Today() {
  const all = useApp((s) => s.transactions);
  const { txs: transactions, scope, viewOnly } = useWalletScope();
  const l = useLookups();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const period = dayPeriod(day);

  const data = useMemo(() => {
    const items = filterPeriod(live(transactions), period).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    const opening = balance(all, period.start, scope);
    let running = opening;
    const rows = items.map((t) => {
      running += signedAmount(t, scope);
      return { t, after: running };
    });
    return { rows, opening, closing: running, totals: totals(items) };
  }, [all, transactions, scope, period.start.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps

  const incomes = data.rows.filter((r) => r.t.type === 'income');
  const expenses = data.rows.filter((r) => r.t.type === 'expense');
  const transfers = data.rows.filter((r) => r.t.type === 'transfer');

  return (
    <div className="pt-3 lg:pt-2">
      <header className="flex items-center justify-between gap-3 pb-5 lg:pt-6">
        <div>
          <p className="text-[14px] font-semibold text-ink-2">{isToday(day) ? 'Hari ini' : fmt(day, 'EEEE')}</p>
          <h1 className="text-[26px] font-extrabold tracking-tight lg:text-[30px]">{fmt(day, 'd MMMM yyyy')}</h1>
        </div>
        <div className="flex items-center gap-1">
          <IconButton label="Hari sebelumnya" onClick={() => setDay(addDays(day, -1))}><ChevronLeft className="size-5" /></IconButton>
          <input
            type="date"
            aria-label="Pilih tanggal"
            value={toDateInput(day)}
            max={toDateInput(new Date())}
            onChange={(e) => e.target.value && setDay(startOfDay(new Date(`${e.target.value}T00:00:00`)))}
            className="h-10 w-10 cursor-pointer rounded-full bg-transparent text-transparent [&::-webkit-calendar-picker-indicator]:m-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60"
          />
          <IconButton label="Hari berikutnya" disabled={isToday(day)} onClick={() => setDay(addDays(day, 1))} className="disabled:opacity-30"><ChevronRight className="size-5" /></IconButton>
        </div>
      </header>

      <WalletSwitcher compact className="mb-5" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5 lg:order-2">
          <Card className="grid grid-cols-2 gap-4 p-5 lg:grid-cols-1">
            <div>
              <p className="text-[12.5px] font-medium text-ink-2">Pendapatan</p>
              <p className="mt-0.5 tnum text-[20px] font-bold text-pos">+{formatRp(data.totals.income)}</p>
            </div>
            <div>
              <p className="text-[12.5px] font-medium text-ink-2">Total pengeluaran</p>
              <p className="mt-0.5 tnum text-[20px] font-bold">−{formatRp(data.totals.expense)}</p>
            </div>
            <div className="col-span-2 border-t border-line pt-4 lg:col-span-1">
              <p className="text-[12.5px] font-medium text-ink-2">Saldo akhir hari</p>
              <p className="mt-0.5 tnum text-[20px] font-bold">{formatRp(data.closing)}</p>
              <p className="mt-0.5 text-[12.5px] text-ink-3">Saldo awal {formatRp(data.opening)}</p>
            </div>
          </Card>
        </div>

        <div className="space-y-5 lg:order-1">
          {data.rows.length === 0 ? (
            <Card>
              <EmptyState
                title={isToday(day) ? 'Belum ada transaksi hari ini.' : 'Tidak ada transaksi di tanggal ini.'}
                body={isToday(day) ? 'Catat pengeluaran sekecil apa pun agar laporan kalian akurat.' : undefined}
                action={isToday(day) && !viewOnly ? <Button onClick={() => openAdd('expense')}>+ Tambah Transaksi</Button> : undefined}
              />
            </Card>
          ) : (
            <>
              {incomes.length > 0 && <DayGroup title="Pendapatan" rows={incomes} l={l} scope={scope} />}
              {expenses.length > 0 && <DayGroup title="Pengeluaran" rows={expenses} l={l} total={data.totals.expense} scope={scope} />}
              {transfers.length > 0 && <DayGroup title="Transfer antar-wallet" rows={transfers} l={l} scope={scope} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DayGroup({ title, rows, l, total, scope }: { title: string; rows: { t: import('@/lib/types').Transaction; after: number }[]; l: ReturnType<typeof useLookups>; total?: number; scope: WalletScope }) {
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[16px] font-bold">{title}</h2>
        {total !== undefined && <p className="tnum text-[14px] font-semibold text-ink-2">Total {formatRp(total)}</p>}
      </div>
      <ul className="-mx-2 mt-2">
        {rows.map(({ t, after }) => <TxRow key={t.id} t={t} l={l} balanceAfter={after} scope={scope} />)}
      </ul>
    </Card>
  );
}
