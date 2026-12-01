import { useMemo, useState } from 'react';
import { useApp } from '@/store/app';
import { useWalletScope } from '@/hooks/useWallets';
import { WalletSwitcher } from '@/components/wallet/WalletUI';
import { categoryBreakdown, dailySpending, filterPeriod, live, timeSeries, totals, type Granularity } from '@/lib/analytics';
import { addDays, fmt, monthPeriod, startOfDay } from '@/lib/dates';
import { formatRp } from '@/lib/money';
import { slotColor } from '@/lib/constants';
import { PageHeader, Card } from '@/components/ui/Section';
import { Segmented } from '@/components/ui/Segmented';
import { BarChart, ChartCard, HBarList, LineChart, SplitBar } from '@/components/charts/Charts';
import { EmptyState } from '@/components/ui/EmptyState';

const COUNT: Record<Granularity, number> = { week: 12, month: 12, year: 6 };
const RANGE_LABEL: Record<Granularity, string> = { week: '12 minggu terakhir', month: '12 bulan terakhir', year: 'per tahun' };

export function Stats() {
  const all = useApp((s) => s.transactions);
  const { txs: transactions, scope, wallet } = useWalletScope();
  const categories = useApp((s) => s.categories);
  const [g, setG] = useState<Granularity>('month');
  const now = new Date();

  // Saldo berjalan memperhitungkan transfer masuk/keluar wallet yang dipilih
  const buckets = useMemo(() => timeSeries(all, g, COUNT[g], now, scope).map((b) => {
    const t = totals(filterPeriod(live(transactions), { start: b.start, end: b.end }));
    return { ...b, income: t.income, expense: t.expense, need: t.need, want: t.want, net: t.net };
  }), [all, transactions, scope, g]); // eslint-disable-line react-hooks/exhaustive-deps
  const range = buckets.length ? { start: buckets[0].start, end: buckets[buckets.length - 1].end } : monthPeriod(now);
  const inRange = useMemo(() => filterPeriod(live(transactions), range), [transactions, range.start.getTime(), range.end.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useMemo(() => totals(inRange), [inRange]);
  const cats = useMemo(() => categoryBreakdown(inRange, categories, 'top'), [inRange, categories]);
  const dailyPeriod = g === 'week' ? { start: addDays(startOfDay(now), -27), end: addDays(startOfDay(now), 1) } : monthPeriod(now);
  const daily = useMemo(() => dailySpending(transactions, dailyPeriod, now), [transactions, g]); // eslint-disable-line react-hooks/exhaustive-deps
  const dailyAvg = daily.length ? Math.round(daily.reduce((s, d) => s + d.amount, 0) / daily.length) : 0;

  const tip = (b: (typeof buckets)[number]) =>
    g === 'week' ? `Minggu ${fmt(b.start, 'd MMM')} – ${fmt(addDays(b.end, -1), 'd MMM yyyy')}` : g === 'month' ? fmt(b.start, 'MMMM yyyy') : fmt(b.start, 'yyyy');

  return (
    <div className="space-y-5">
      <PageHeader title="Statistik" sub={`Semua grafik dihitung langsung dari transaksi ${wallet ? wallet.name : 'semua wallet'}`} />
      <WalletSwitcher compact />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented className="w-full max-w-sm" ariaLabel="Rentang waktu" value={g} onChange={setG}
          options={[{ value: 'week', label: 'Mingguan' }, { value: 'month', label: 'Bulanan' }, { value: 'year', label: 'Tahunan' }]} />
        <p className="text-[13px] text-ink-2">{RANGE_LABEL[g]}: masuk <b className="tnum text-pos">{formatRp(t.income)}</b>, keluar <b className="tnum text-ink">{formatRp(t.expense)}</b></p>
      </div>

      {transactions.length === 0 ? (
        <Card><EmptyState title="Belum ada data untuk grafik" body="Grafik akan muncul setelah kalian mencatat transaksi." /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <ChartCard
            className="lg:col-span-2"
            title="Cash flow"
            sub={`Pendapatan vs pengeluaran, ${RANGE_LABEL[g]}`}
            table={{ head: ['Periode', 'Pendapatan', 'Pengeluaran', 'Selisih'], rows: buckets.map((b) => [tip(b), formatRp(b.income), formatRp(b.expense), formatRp(b.net)]) }}
          >
            <BarChart
              ariaLabel="Grafik pendapatan dan pengeluaran"
              series={[{ key: 'income', name: 'Pendapatan', color: 'var(--income)' }, { key: 'expense', name: 'Pengeluaran', color: 'var(--expense)' }]}
              data={buckets.map((b) => ({ label: b.label, tooltipLabel: tip(b), values: [b.income, b.expense] }))}
              height={240}
            />
          </ChartCard>

          <ChartCard
            title="Perkembangan saldo"
            sub="Saldo di akhir setiap periode"
            table={{ head: ['Periode', 'Saldo akhir'], rows: buckets.map((b) => [tip(b), formatRp(b.balanceEnd)]) }}
          >
            <LineChart ariaLabel="Grafik perkembangan saldo" name="Saldo" color="var(--income)" data={buckets.map((b) => ({ label: b.label, tooltipLabel: tip(b), value: b.balanceEnd }))} />
          </ChartCard>

          <ChartCard
            title="Kebutuhan vs keinginan"
            sub={RANGE_LABEL[g]}
            table={{ head: ['Periode', 'Kebutuhan', 'Keinginan'], rows: buckets.map((b) => [tip(b), formatRp(b.need), formatRp(b.want)]) }}
          >
            <div className="mb-4">
              <SplitBar parts={[
                { key: 'need', name: 'Kebutuhan', value: t.need, color: 'var(--need)', textOn: 'light' },
                { key: 'want', name: 'Keinginan', value: t.want, color: 'var(--want)', textOn: 'dark' },
              ]} showLegend={false} />
            </div>
            <BarChart
              ariaLabel="Grafik kebutuhan dan keinginan"
              mode="stacked"
              series={[{ key: 'need', name: 'Kebutuhan', color: 'var(--need)' }, { key: 'want', name: 'Keinginan', color: 'var(--want)' }]}
              data={buckets.map((b) => ({ label: b.label, tooltipLabel: tip(b), values: [b.need, b.want] }))}
              height={180}
            />
          </ChartCard>

          <ChartCard
            title="Pengeluaran per kategori"
            sub={RANGE_LABEL[g]}
            table={{ head: ['Kategori', 'Nominal', 'Porsi'], rows: cats.map((c) => [c.name, formatRp(c.amount), `${Math.round(c.share)}%`]) }}
          >
            {cats.length ? <HBarList items={cats.map((c) => ({ ...c, color: slotColor(c.color) }))} /> : <p className="text-[14px] text-ink-2">Belum ada pengeluaran.</p>}
          </ChartCard>

          <ChartCard
            title="Pengeluaran harian"
            sub={`${g === 'week' ? '28 hari terakhir' : fmt(now, 'MMMM yyyy')}, rata-rata ${formatRp(dailyAvg)} per hari`}
            table={{ head: ['Tanggal', 'Pengeluaran'], rows: daily.map((d) => [fmt(d.date, 'EEEE, d MMM'), formatRp(d.amount)]) }}
          >
            <BarChart
              ariaLabel="Grafik pengeluaran harian"
              series={[{ key: 'expense', name: 'Pengeluaran', color: 'var(--expense)' }]}
              data={daily.map((d) => ({ label: d.label, tooltipLabel: fmt(d.date, 'EEEE, d MMMM'), values: [d.amount] }))}
              height={200}
              showLegend={false}
            />
          </ChartCard>
        </div>
      )}
    </div>
  );
}
