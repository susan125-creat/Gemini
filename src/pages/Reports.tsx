import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, BarChart3, ChevronLeft, ChevronRight, Download, Droplets, FileSpreadsheet, FileText, Lightbulb, Minus } from 'lucide-react';
import { useApp, toast } from '@/store/app';
import { bocorHalus, budgetUsage, compareSummaries, monthInsights, summarize } from '@/lib/analytics';
import { addMonths, fmt, fmtMonth, monthPeriod, periodFor, startOfMonth, toDateInput, type PeriodKey } from '@/lib/dates';
import { formatPct, formatRp } from '@/lib/money';
import { slotColor } from '@/lib/constants';
import { exportCSV, exportExcel, exportPDF } from '@/lib/exporters';
import { errorMessage } from '@/lib/errors';
import { Card, PageHeader, SectionHeader } from '@/components/ui/Section';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { HBarList, SplitBar } from '@/components/charts/Charts';
import { filterPeriod, live } from '@/lib/analytics';
import { Sheet } from '@/components/ui/Sheet';
import { Field, TextInput } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { useWalletScope } from '@/hooks/useWallets';
import { WalletSwitcher } from '@/components/wallet/WalletUI';

export function Reports() {
  const { txs: transactions, scope, wallet } = useWalletScope();
  const categories = useApp((s) => s.categories);
  const people = useApp((s) => s.people);
  const allBudgets = useApp((s) => s.budgets);
  const budgets = useMemo(() => allBudgets.filter((b) => scope.has(b.wallet_id)), [allBudgets, scope]);
  const room = useApp((s) => s.room);
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [exportOpen, setExportOpen] = useState(false);
  const isCurrent = month.getTime() === startOfMonth(new Date()).getTime();
  const prevMonth = addMonths(month, -1);

  const cur = useMemo(() => summarize(transactions, categories, monthPeriod(month)), [transactions, categories, month]);
  const prev = useMemo(() => summarize(transactions, categories, monthPeriod(prevMonth)), [transactions, categories, month]); // eslint-disable-line react-hooks/exhaustive-deps
  const usage = useMemo(() => budgetUsage(budgets, transactions, categories, monthPeriod(month)), [budgets, transactions, categories, month]);
  const insights = useMemo(
    () => monthInsights({ txs: transactions, categories, people, month, leakThreshold: room?.leak_threshold ?? 50000, budgets: usage }),
    [transactions, categories, people, month, room?.leak_threshold, usage],
  );
  const compare = useMemo(() => compareSummaries(cur, prev), [cur, prev]);
  const leak = useMemo(() => bocorHalus(transactions, categories, monthPeriod(month), room?.leak_threshold ?? 50000), [transactions, categories, month, room?.leak_threshold]);

  useEffect(() => {
    if (window.location.hash === '#bocor-halus') setTimeout(() => document.getElementById('bocor-halus')?.scrollIntoView({ behavior: 'smooth' }), 200);
  }, []);

  const biggestCat = cur.biggestExpense ? categories.find((c) => c.id === (cur.biggestExpense!.subcategory_id ?? cur.biggestExpense!.category_id)) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Laporan ${fmtMonth(month)}`}
        sub={`${wallet ? wallet.name : 'Semua wallet'} · ${isCurrent ? 'Bulan berjalan, diperbarui setiap ada transaksi baru' : `${fmt(month, 'd MMM')} – ${fmt(new Date(addMonths(month, 1).getTime() - 1), 'd MMM yyyy')}`}`}
        action={
          <div className="flex items-center gap-1">
            <IconButton label="Bulan sebelumnya" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft className="size-5" /></IconButton>
            <IconButton label="Bulan berikutnya" disabled={isCurrent} onClick={() => setMonth(addMonths(month, 1))} className="disabled:opacity-30"><ChevronRight className="size-5" /></IconButton>
            <Button size="sm" variant="outline" className="ml-1" onClick={() => setExportOpen(true)} icon={<Download className="size-4" />}>Ekspor</Button>
          </div>
        }
      />

      <WalletSwitcher compact />
      <p className="-mt-2 text-[12.5px] text-ink-3">Transfer antar-wallet tidak dihitung sebagai pendapatan atau pengeluaran.</p>

      <div className="flex gap-2 lg:hidden">
        <Link to="/statistik" className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-line bg-surface py-3 text-[14px] font-semibold"><BarChart3 className="size-4" /> Statistik & grafik</Link>
      </div>

      {cur.count === 0 ? (
        <Card><EmptyState title={`Belum ada transaksi di ${fmtMonth(month)}`} body="Laporan dan insight akan muncul setelah ada transaksi di bulan ini." /></Card>
      ) : (
        <>
          <Card className="p-5 sm:p-6">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
              <Stat label="Total pendapatan" value={formatRp(cur.income)} tone="pos" />
              <Stat label="Total pengeluaran" value={formatRp(cur.expense)} />
              <Stat label="Sisa" value={formatRp(cur.net)} tone={cur.net < 0 ? 'neg' : undefined} />
              <Stat label="Jumlah transaksi" value={String(cur.count)} />
              <Stat label="Kebutuhan" value={formatRp(cur.need)} dot="var(--need)" />
              <Stat label="Keinginan" value={formatRp(cur.want)} dot="var(--want)" />
              <Stat label="Kategori terbesar" value={cur.topCategory ? `${cur.topCategory.icon ?? ''} ${cur.topCategory.name}` : '—'} />
              <Stat label="Pengeluaran terbesar" value={cur.biggestExpense ? formatRp(cur.biggestExpense.amount) : '—'} sub={biggestCat?.name} />
            </dl>
            {cur.expense > 0 && (
              <div className="mt-6 border-t border-line pt-5">
                <SplitBar parts={[
                  { key: 'need', name: 'Kebutuhan', value: cur.need, color: 'var(--need)', textOn: 'light' },
                  { key: 'want', name: 'Keinginan', value: cur.want, color: 'var(--want)', textOn: 'dark' },
                ]} showLegend={false} />
              </div>
            )}
          </Card>

          {insights.length > 0 && (
            <Card className="p-5 sm:p-6">
              <SectionHeader title="Insight bulan ini" sub="Dihitung dari transaksi kalian, bukan perkiraan" />
              <ul className="mt-4 space-y-3">
                {insights.map((ins, i) => (
                  <li key={i} className="flex gap-3">
                    <span className={clsx('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full', ins.tone === 'good' ? 'bg-ok-soft text-pos' : ins.tone === 'warn' ? 'bg-warn-soft text-warn' : 'bg-surface-3 text-ink-2')}>
                      <Lightbulb className="size-3.5" />
                    </span>
                    <p className="text-[14.5px] leading-relaxed">{ins.text}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="p-5 sm:p-6">
              <SectionHeader title={`${fmt(month, 'MMMM')} vs ${fmt(prevMonth, 'MMMM')}`} sub={prev.count ? 'Perubahan dibanding bulan sebelumnya' : 'Belum ada data bulan sebelumnya untuk dibandingkan'} />
              <table className="mt-4 w-full text-[14px]">
                <thead className="sr-only"><tr><th>Item</th><th>Bulan ini</th><th>Perubahan</th></tr></thead>
                <tbody>
                  {compare.slice(0, 11).map((r, i) => (
                    <Fragment key={r.key}>
                    {i === 5 && <tr><td colSpan={3} className="pb-1 pt-4 text-[12.5px] font-semibold text-ink-3">Per kategori</td></tr>}
                    <tr className={clsx('border-line', i > 0 && i !== 5 && 'border-t')}>
                      <td className="py-2.5 pr-2 font-medium">{r.icon ? `${r.icon} ` : ''}{r.label}</td>
                      <td className="tnum py-2.5 pr-3 text-right text-ink-2">{formatRp(r.current)}</td>
                      <td className="w-[86px] py-2.5 text-right"><Change row={r} /></td>
                    </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card className="p-5 sm:p-6">
              <SectionHeader title="Pengeluaran per kategori" sub={formatRp(cur.expense)} />
              <div className="mt-4">
                {cur.categories.length ? (
                  <HBarList items={cur.categories.map((c) => ({ ...c, color: slotColor(c.color) }))} />
                ) : <p className="text-[14px] text-ink-2">Belum ada pengeluaran.</p>}
              </div>
            </Card>
          </div>

          <Card className="scroll-mt-20 p-5 sm:p-6">
            <div id="bocor-halus" className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-[16px] font-bold"><Droplets className="size-[18px] text-warn" /> Bocor halus</h2>
                <p className="mt-0.5 text-[13px] text-ink-2">Transaksi kecil ≤ {formatRp(leak.threshold)} yang sering terjadi dan diam-diam menumpuk.</p>
              </div>
              <div className="text-right">
                <p className="tnum text-[20px] font-bold">{formatRp(leak.totalSmall)}</p>
                <p className="text-[12.5px] text-ink-2">{leak.countSmall} transaksi kecil, {formatPct(leak.shareOfExpense)} dari pengeluaran</p>
              </div>
            </div>
            {leak.groups.length === 0 ? (
              <p className="mt-4 rounded-2xl bg-ok-soft px-4 py-3 text-[14px] text-pos">Tidak ada pola pengeluaran kecil yang berulang bulan ini. Mantap!</p>
            ) : (
              <>
                <p className="mt-4 rounded-2xl bg-warn-soft px-4 py-3 text-[14px] font-medium text-warn">
                  ⚠️ Pengeluaran kecil untuk {leak.groups[0].name} sudah mencapai {formatRp(leak.groups[0].total)} bulan ini.
                </p>
                <ul className="mt-4 divide-y divide-line">
                  {leak.groups.map((g, i) => (
                    <li key={g.id} className="flex items-center gap-3 py-3">
                      <span className="w-5 text-center text-[13px] font-bold text-ink-3">{i + 1}</span>
                      <span className="text-[18px]" aria-hidden>{g.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{g.name}</span>
                        <span className="block text-[12.5px] text-ink-2">{g.count} kali, rata-rata {formatRp(g.average)}</span>
                      </span>
                      <span className="tnum text-right font-bold">{formatRp(g.total)}<span className="block text-[12px] font-medium text-ink-3">{formatPct(g.shareOfExpense)} pengeluaran</span></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </>
      )}
      <ExportSheet open={exportOpen} onClose={() => setExportOpen(false)} initialMonth={month} />
    </div>
  );
}

function Stat({ label, value, tone, dot, sub }: { label: string; value: string; tone?: 'pos' | 'neg'; dot?: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">{dot && <span className="size-2 rounded-full" style={{ background: dot }} />}{label}</dt>
      <dd className={clsx('mt-1 truncate tnum text-[18px] font-bold tracking-tight', tone === 'pos' && 'text-pos', tone === 'neg' && 'text-neg')}>{value}</dd>
      {sub && <dd className="truncate text-[12.5px] text-ink-3">{sub}</dd>}
    </div>
  );
}

function Change({ row }: { row: ReturnType<typeof compareSummaries>[number] }) {
  if (row.change === null) return <span className="text-[13px] text-ink-3">{row.current ? 'baru' : '—'}</span>;
  const up = row.change > 0;
  const flat = Math.abs(row.change) < 0.5;
  const good = flat ? null : up === row.upIsGood;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={clsx('inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 tnum text-[13px] font-bold', good === null ? 'text-ink-2' : good ? 'bg-ok-soft text-pos' : 'bg-danger-soft text-danger')}>
      <Icon className="size-3.5" aria-hidden />
      {up ? '+' : flat ? '' : '−'}{formatPct(Math.abs(row.change))}
    </span>
  );
}

export function ExportSheet({ open, onClose, initialMonth }: { open: boolean; onClose: () => void; initialMonth?: Date }) {
  const { txs: transactions, wallet } = useWalletScope();
  const categories = useApp((s) => s.categories);
  const people = useApp((s) => s.people);
  const wallets = useApp((s) => s.wallets);
  const room = useApp((s) => s.room);
  const [mode, setMode] = useState<'month' | 'custom' | 'all'>('month');
  const [from, setFrom] = useState(toDateInput(initialMonth ?? startOfMonth(new Date())));
  const [to, setTo] = useState(toDateInput(new Date()));
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialMonth) {
      setFrom(toDateInput(initialMonth));
      setTo(toDateInput(new Date(Math.min(addMonths(initialMonth, 1).getTime() - 1, Date.now()))));
    }
  }, [open, initialMonth]);

  const period = mode === 'all' ? null : mode === 'month' ? monthPeriod(initialMonth ?? new Date()) : periodFor('custom' as PeriodKey, { from, to });
  const label = mode === 'all' ? 'semua waktu' : mode === 'month' ? fmtMonth(initialMonth ?? new Date()) : `${fmt(`${from}T00:00:00`, 'd MMM yyyy')} – ${fmt(`${to}T00:00:00`, 'd MMM yyyy')}`;
  const list = filterPeriod(live(transactions), period);

  const run = async (kind: 'csv' | 'xlsx' | 'pdf') => {
    setBusy(kind);
    try {
      const ctx = { roomName: room?.name ?? 'DUIT KITA', categories, people, wallets, period, periodLabel: `${label} · ${wallet ? wallet.name : 'semua wallet'}` };
      if (kind === 'csv') exportCSV(list, ctx);
      else if (kind === 'xlsx') await exportExcel(list, ctx);
      else await exportPDF(list, ctx);
      toast('File ekspor dibuat', 'success');
    } catch (e) {
      toast(errorMessage(e, 'Gagal membuat file ekspor.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Ekspor transaksi" labelledBy="export-title">
      <div className="space-y-5 pt-1">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'month', label: 'Bulan ini' }, { value: 'custom', label: 'Pilih tanggal' }, { value: 'all', label: 'Semua' }]} />
        {mode === 'custom' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Dari" htmlFor="exp-from"><TextInput id="exp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Sampai" htmlFor="exp-to"><TextInput id="exp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
        )}
        <p className="text-[14px] text-ink-2"><b className="text-ink">{list.length} transaksi</b> di {wallet ? wallet.name : 'semua wallet'} pada periode {label}. Berisi tanggal, jam, wallet, pengguna, jenis, kategori, subkategori, kebutuhan/keinginan, nominal, metode pembayaran, dan catatan. Ganti wallet aktif untuk mengekspor wallet lain.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button variant="outline" loading={busy === 'csv'} disabled={!list.length} onClick={() => run('csv')} icon={<FileText className="size-4" />}>CSV</Button>
          <Button variant="outline" loading={busy === 'xlsx'} disabled={!list.length} onClick={() => run('xlsx')} icon={<FileSpreadsheet className="size-4" />}>Excel</Button>
          <Button variant="outline" loading={busy === 'pdf'} disabled={!list.length} onClick={() => run('pdf')} icon={<FileText className="size-4" />}>PDF</Button>
        </div>
      </div>
    </Sheet>
  );
}
