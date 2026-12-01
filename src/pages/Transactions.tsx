import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { openAdd, useApp } from '@/store/app';
import { useLookups } from '@/hooks/useRoom';
import { useWalletScope } from '@/hooks/useWallets';
import { WalletSwitcher } from '@/components/wallet/WalletUI';
import { live, searchTransactions, totals } from '@/lib/analytics';
import { periodFor, inPeriod, toDateInput, startOfMonth, type PeriodKey } from '@/lib/dates';
import { paymentLabel } from '@/lib/constants';
import { formatRp } from '@/lib/money';
import { PageHeader, Card } from '@/components/ui/Section';
import { Chip } from '@/components/ui/Chip';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TxTimeline } from '@/components/tx/TxList';
import { inputClass } from '@/components/ui/Field';

type TypeFilter = 'all' | 'income' | 'expense' | 'need' | 'want' | 'transfer';

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'Semua' },
  { value: 'income', label: 'Pendapatan' },
  { value: 'expense', label: 'Pengeluaran' },
  { value: 'need', label: 'Kebutuhan' },
  { value: 'want', label: 'Keinginan' },
  { value: 'transfer', label: 'Transfer' },
];
const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: 'all', label: 'Semua waktu' },
  { value: 'today', label: 'Hari ini' },
  { value: 'week', label: 'Minggu ini' },
  { value: 'month', label: 'Bulan ini' },
  { value: 'year', label: 'Tahun ini' },
  { value: 'custom', label: 'Pilih tanggal' },
];

export function Transactions() {
  const { txs: transactions, scope, wallet, viewOnly } = useWalletScope();
  const categories = useApp((s) => s.categories);
  const people = useApp((s) => s.people);
  const wallets = useApp((s) => s.wallets);
  const l = useLookups();
  const [q, setQ] = useState('');
  const [type, setType] = useState<TypeFilter>('all');
  const [periodKey, setPeriodKey] = useState<PeriodKey>('all');
  const [personId, setPersonId] = useState<string>('all');
  const [custom, setCustom] = useState({ from: toDateInput(startOfMonth(new Date())), to: toDateInput(new Date()) });
  const [limit, setLimit] = useState(120);

  const filtered = useMemo(() => {
    const p = periodFor(periodKey, custom);
    let list = live(transactions).filter((t) => inPeriod(t.occurred_at, p));
    if (type === 'income' || type === 'expense' || type === 'transfer') list = list.filter((t) => t.type === type);
    if (type === 'need' || type === 'want') list = list.filter((t) => t.necessity === type);
    if (personId !== 'all') list = list.filter((t) => t.person_id === personId || t.from_person_id === personId || t.to_person_id === personId);
    return searchTransactions(list, q, { categories, people, wallets, paymentLabel });
  }, [transactions, categories, people, wallets, q, type, periodKey, custom, personId]);

  const sum = useMemo(() => totals(filtered), [filtered]);

  return (
    <div>
      <PageHeader title="Transaksi" sub={`${transactions.length} transaksi${wallet ? ` di ${wallet.name}` : ' di semua wallet'}`} action={viewOnly ? undefined : <div className="hidden lg:block"><Button onClick={() => openAdd('expense')}>+ Tambah transaksi</Button></div>} />
      <WalletSwitcher compact className="mb-3" />

      <div className="sticky top-14 z-20 -mx-4 space-y-3 bg-[color-mix(in_srgb,var(--paper)_92%,transparent)] px-4 pb-3 pt-1 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-14 lg:-mx-10 lg:px-10">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari: Gojek, Jajan, Rp50.000, Alya…"
            aria-label="Cari transaksi"
            className={`${inputClass} bg-surface pl-11 pr-10`}
          />
          {q && <button onClick={() => setQ('')} aria-label="Hapus pencarian" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-3 hover:text-ink"><X className="size-4" /></button>}
        </label>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="group" aria-label="Filter jenis">
          {TYPE_FILTERS.map((f) => <Chip key={f.value} active={type === f.value} onClick={() => setType(f.value)}>{f.label}</Chip>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Periode" value={periodKey} onChange={(e) => setPeriodKey(e.target.value as PeriodKey)} className="h-9 rounded-full border border-line bg-surface px-3.5 text-[13.5px] font-semibold">
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          {people.length > 1 && (
            <select aria-label="Pengguna" value={personId} onChange={(e) => setPersonId(e.target.value)} className="h-9 rounded-full border border-line bg-surface px-3.5 text-[13.5px] font-semibold">
              <option value="all">Semua orang</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          {periodKey === 'custom' && (
            <span className="flex items-center gap-1.5 text-[13px]">
              <input type="date" aria-label="Dari tanggal" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="h-9 rounded-full border border-line bg-surface px-3" />
              <span className="text-ink-3">s/d</span>
              <input type="date" aria-label="Sampai tanggal" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="h-9 rounded-full border border-line bg-surface px-3" />
            </span>
          )}
        </div>
      </div>

      {filtered.length > 0 && (
        <div className="mb-4 mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
          <span>{filtered.length} transaksi</span>
          {sum.income > 0 && <span>Masuk <b className="tnum text-pos">{formatRp(sum.income)}</b></span>}
          {sum.expense > 0 && <span>Keluar <b className="tnum text-ink">{formatRp(sum.expense)}</b></span>}
        </div>
      )}

      <Card className="p-4 sm:p-5">
        {transactions.length === 0 ? (
          <EmptyState title="Belum ada transaksi." body={viewOnly ? undefined : 'Yuk mulai catat keuangan pertama kalian.'} action={viewOnly ? undefined : <Button onClick={() => openAdd('expense')}>+ Tambah Transaksi</Button>} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Search className="size-8 text-ink-3" />} title="Tidak ada transaksi yang cocok" body="Coba kata kunci lain atau ubah filter periode." />
        ) : (
          <>
            <TxTimeline txs={filtered} l={l} limit={limit} scope={scope} />
            {filtered.length > limit && (
              <div className="mt-4 text-center"><Button variant="secondary" onClick={() => setLimit(limit + 200)}>Tampilkan lebih banyak</Button></div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
