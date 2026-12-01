import { useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CalendarClock, ChevronRight, Copy, Droplets, Lock, Share2, Target } from 'lucide-react';
import { openAdd, payRecurring, setActiveWallet, toast, useApp } from '@/store/app';
import { useLookups, useMe } from '@/hooks/useRoom';
import { useWalletBalances, useWallets, useWalletScope } from '@/hooks/useWallets';
import { balance, bocorHalus, budgetUsage, summarize } from '@/lib/analytics';
import { addDays, fmt, monthPeriod, toDateInput } from '@/lib/dates';
import { formatRp } from '@/lib/money';
import { errorMessage } from '@/lib/errors';
import { BigMoney } from '@/components/ui/Money';
import { Card, SectionHeader } from '@/components/ui/Section';
import { SplitBar } from '@/components/charts/Charts';
import { Meter } from '@/components/ui/Progress';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TxTimeline } from '@/components/tx/TxList';
import { ViewOnlyBadge, WalletIcon, WalletSwitcher } from '@/components/wallet/WalletUI';
import { copyCode, shareCode } from './Onboarding';

export function Dashboard() {
  const allTransactions = useApp((s) => s.transactions);
  const categories = useApp((s) => s.categories);
  const allBudgets = useApp((s) => s.budgets);
  const people = useApp((s) => s.people);
  const room = useApp((s) => s.room);
  const { person } = useMe();
  const l = useLookups();
  const { txs: transactions, scope, wallet, viewOnly } = useWalletScope();
  const budgets = useMemo(() => allBudgets.filter((b) => scope.has(b.wallet_id)), [allBudgets, scope]);
  const [params, setParams] = useSearchParams();

  // Pintasan PWA: /?tambah=expense
  useEffect(() => {
    const t = params.get('tambah');
    if (t === 'expense' || t === 'income' || t === 'transfer') {
      openAdd(t);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const now = new Date();
  const period = monthPeriod(now);
  const total = useMemo(() => balance(allTransactions, undefined, scope), [allTransactions, scope]);
  const month = useMemo(() => summarize(transactions, categories, period), [transactions, categories, period.start.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const usage = useMemo(() => budgetUsage(budgets, transactions, categories, period), [budgets, transactions, categories, period.start.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const leak = useMemo(() => bocorHalus(transactions, categories, period, room?.leak_threshold ?? 50000), [transactions, categories, room?.leak_threshold, period.start.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const empty = transactions.length === 0;
  const hour = now.getHours();
  const greet = hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam';

  return (
    <div className="space-y-5 pt-3 lg:pt-2">
      <div className="hidden items-end justify-between lg:flex">
        <div>
          <p className="text-[14px] text-ink-2">{fmt(now, 'EEEE, d MMMM yyyy')}</p>
          <h1 className="mt-0.5 text-[30px] font-extrabold tracking-tight">{greet}, {person?.name}</h1>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <WalletSwitcher />
          <BalanceCard total={total} income={month.income} expense={month.expense} title={wallet ? `Saldo ${wallet.name}` : 'Total semua wallet'} viewOnly={viewOnly} />
          {viewOnly ? (
            <p className="flex items-center gap-2.5 rounded-[22px] border border-line bg-surface px-4 py-3.5 text-[13.5px] text-ink-2">
              <Lock className="size-4 shrink-0" />
              Kamu hanya bisa melihat wallet ini. Saldo, transaksi, grafik, dan laporannya tetap bisa dibuka.
            </p>
          ) : (
            <QuickActions />
          )}
          {people.length < 2 && <InviteCard />}
          {empty ? (
            <Card>
              <EmptyState
                title={wallet ? `Belum ada transaksi di ${wallet.name}.` : 'Belum ada transaksi.'}
                body={viewOnly ? undefined : 'Yuk mulai catat keuangan pertama kalian.'}
                action={viewOnly ? undefined : <Button onClick={() => openAdd('expense')}>+ Tambah Transaksi</Button>}
              />
            </Card>
          ) : (
            <>
              <MonthStats income={month.income} expense={month.expense} net={month.net} need={month.need} want={month.want} />
              <DueBills />
              <Card className="p-5">
                <SectionHeader
                  title="Transaksi terbaru"
                  action={<Link to="/transaksi" className="inline-flex items-center gap-0.5 text-[13.5px] font-semibold text-ink-2 hover:text-ink">Lihat semua <ChevronRight className="size-4" /></Link>}
                />
                <div className="mt-3"><TxTimeline txs={transactions} l={l} limit={8} scope={scope} /></div>
                <Link to="/hari-ini" className="mt-3 flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3 text-[14px] font-semibold transition hover:bg-surface-3">
                  <span>Ringkasan hari ini</span>
                  <ChevronRight className="size-4 text-ink-3" />
                </Link>
              </Card>
            </>
          )}
        </div>

        <div className="space-y-5">
          <WalletSummary />
        {!empty && (
          <>
            <Card className="p-5">
              <SectionHeader title="Kebutuhan vs keinginan" sub={`Pengeluaran ${fmt(now, 'MMMM')}`} />
              <div className="mt-4">
                <SplitBar parts={[
                  { key: 'need', name: 'Kebutuhan', value: month.need, color: 'var(--need)', textOn: 'light' },
                  { key: 'want', name: 'Keinginan', value: month.want, color: 'var(--want)', textOn: 'dark' },
                ]} />
              </div>
            </Card>
            <BudgetGlance usage={usage} />
            {leak.groups.length > 0 && <LeakCard leak={leak} />}
          </>
        )}
        </div>
      </div>
    </div>
  );
}

/**
 * Semua wallet: dipisah per pemilik (saya / pasangan / bersama). Total aset hanya
 * informasi tambahan — bukan satu saldo yang bebas dipakai.
 */
function WalletSummary() {
  const { groups } = useWallets();
  const balances = useWalletBalances();
  const active = useApp((s) => s.activeWallet);
  const { role } = useWallets();
  if (!groups.length) return null;
  const sum = (ids: string[]) => ids.reduce((s, id) => s + (balances.get(id)?.balance ?? 0), 0);
  const all = groups.flatMap((g) => g.wallets);
  const totalLabel: Record<string, string> = { mine: 'Total uang saya', partner: 'Total uang pasangan', shared: 'Total tabungan bersama' };
  return (
    <Card className="p-5">
      <SectionHeader title="Semua wallet" sub="Uang pribadi tetap pribadi, uang bersama di wallet bersama" />
      <dl className="mt-4 space-y-2.5">
        {groups.map((g) => (
          <div key={g.key} className="flex items-baseline justify-between gap-3">
            <dt className="text-[13.5px] text-ink-2">{g.key === 'partner' && g.label !== 'Wallet pasangan' ? `Total ${g.label.replace(/^Wallet /, 'uang ')}` : totalLabel[g.key]}</dt>
            <dd className="tnum text-[15px] font-bold">{formatRp(sum(g.wallets.map((w) => w.id)))}</dd>
          </div>
        ))}
      </dl>
      <ul className="-mx-2 mt-4 border-t border-line pt-2">
        {all.map((w) => {
          const b = balances.get(w.id)?.balance ?? 0;
          return (
            <li key={w.id}>
              <button onClick={() => setActiveWallet(w.id)} aria-pressed={active === w.id}
                className={`flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition hover:bg-surface-2 ${active === w.id ? 'bg-surface-2' : ''}`}>
                <WalletIcon wallet={w} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[14.5px] font-semibold">{w.name}</span>
                    {role(w.id) === 'viewer' && <ViewOnlyBadge />}
                  </span>
                </span>
                <span className={`tnum text-[14.5px] font-bold ${b < 0 ? 'text-neg' : ''}`}>{formatRp(b)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-3">
        <span className="text-[13px] text-ink-3">Total aset seluruh wallet</span>
        <span className="tnum text-[14px] font-semibold text-ink-2">{formatRp(sum(all.map((w) => w.id)))}</span>
      </div>
    </Card>
  );
}

function BalanceCard({ total, income, expense, title, viewOnly }: { total: number; income: number; expense: number; title: string; viewOnly?: boolean }) {
  const now = new Date();
  return (
    <section aria-label="Saldo" className="relative overflow-hidden rounded-[28px] bg-brand p-6 text-on-brand sm:p-7">
      <svg className="pointer-events-none absolute -right-20 -top-12 h-60 w-[22rem] opacity-[0.06]" viewBox="0 0 58 40" aria-hidden>
        <circle cx="20" cy="20" r="18" fill="currentColor" />
        <circle cx="38" cy="20" r="16.5" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      <p className="relative flex items-center gap-2 text-[14px] font-medium text-on-brand-2">
        <span className="truncate">{title}</span>
        {viewOnly && <ViewOnlyBadge onBrand />}
      </p>
      <p className="relative mt-1.5 text-[44px] leading-none sm:text-[56px]">
        <BigMoney value={total} />
      </p>
      <div className="relative mt-6 grid grid-cols-2 gap-3 border-t border-white/12 pt-4">
        <div>
          <p className="flex items-center gap-1.5 text-[12.5px] text-on-brand-2"><ArrowDownLeft className="size-3.5" /> Pendapatan {fmt(now, 'MMM')}</p>
          <p className="mt-0.5 tnum text-[17px] font-bold">{formatRp(income)}</p>
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-[12.5px] text-on-brand-2"><ArrowUpRight className="size-3.5" /> Pengeluaran {fmt(now, 'MMM')}</p>
          <p className="mt-0.5 tnum text-[17px] font-bold">{formatRp(expense)}</p>
        </div>
      </div>
    </section>
  );
}

function QuickActions() {
  const navigate = useNavigate();
  const actions = [
    { label: 'Pendapatan', sign: '+', onClick: () => openAdd('income'), icon: <ArrowDownLeft className="size-5" />, tint: 'var(--income)' },
    { label: 'Pengeluaran', sign: '−', onClick: () => openAdd('expense'), icon: <ArrowUpRight className="size-5" />, tint: 'var(--expense)' },
    { label: 'Transfer', onClick: () => openAdd('transfer'), icon: <ArrowLeftRight className="size-5" />, tint: 'var(--need)' },
    { label: 'Budget', onClick: () => navigate('/budget?baru=1'), icon: <Target className="size-5" />, tint: 'var(--want)' },
  ];
  return (
    <div className="grid grid-cols-4 gap-2 sm:gap-3">
      {actions.map((a) => (
        <button
          key={a.label}
          onClick={a.onClick}
          className="flex flex-col items-center gap-2 rounded-[22px] border border-line bg-surface px-1 py-4 transition hover:border-ink-3 active:scale-[0.97] sm:flex-row sm:justify-center sm:gap-2.5 sm:py-4"
        >
          <span className="relative flex size-10 items-center justify-center rounded-2xl">
            <span className="absolute inset-0 rounded-2xl opacity-[0.14]" style={{ background: a.tint }} />
            <span className="relative" style={{ color: a.tint }}>{a.icon}</span>
          </span>
          <span className="text-[12.5px] font-bold sm:text-[14px]">{a.sign && <span aria-hidden className="hidden sm:inline">{a.sign} </span>}{a.label}</span>
        </button>
      ))}
    </div>
  );
}

function MonthStats({ income, expense, net, need, want }: { income: number; expense: number; net: number; need: number; want: number }) {
  const items = [
    { label: 'Pendapatan', value: income, cls: 'text-pos' },
    { label: 'Pengeluaran', value: expense, cls: '' },
    { label: 'Sisa', value: net, cls: net < 0 ? 'text-neg' : '' },
    { label: 'Kebutuhan', value: need, cls: '', dot: 'var(--need)' },
    { label: 'Keinginan', value: want, cls: '', dot: 'var(--want)' },
  ];
  return (
    <Card className="p-5">
      <SectionHeader title="Bulan ini" sub={fmt(new Date(), 'MMMM yyyy')} />
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 xl:grid-cols-5">
      {items.map((s, i) => (
        <div key={s.label} className={i === 2 ? 'col-span-2 sm:col-span-1' : ''}>
          <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
            {s.dot && <span className="size-2 rounded-full" style={{ background: s.dot }} />}
            {s.label}
          </p>
          <p className={`mt-1 tnum text-[18px] font-bold tracking-tight ${s.cls}`}>{formatRp(s.value)}</p>
        </div>
      ))}
      </div>
    </Card>
  );
}

function DueBills() {
  const recurring = useApp((s) => s.recurring);
  const soon = toDateInput(addDays(new Date(), 7));
  const today = toDateInput(new Date());
  const due = recurring.filter((r) => r.active && !r.auto_post && r.next_due <= soon);
  if (!due.length) return null;
  return (
    <Card className="p-5">
      <SectionHeader title="Tagihan mendatang" action={<Link to="/budget?tab=rutin" className="text-[13.5px] font-semibold text-ink-2 hover:text-ink">Kelola</Link>} />
      <ul className="mt-3 divide-y divide-line">
        {due.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-3">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-surface-3"><CalendarClock className="size-5 text-ink-2" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold">{r.name}</span>
              <span className={`block text-[12.5px] ${r.next_due < today ? 'font-semibold text-danger' : r.next_due === today ? 'font-semibold text-warn' : 'text-ink-2'}`}>
                {r.next_due < today ? 'Terlambat — ' : r.next_due === today ? 'Hari ini — ' : ''}{fmt(`${r.next_due}T00:00:00`, 'd MMM')}, {formatRp(r.amount)}
              </span>
            </span>
            <Button size="sm" variant="secondary" onClick={async () => {
              try { await payRecurring(r.id); toast(`${r.name} dicatat`, 'success'); } catch (e) { toast(errorMessage(e), 'error'); }
            }}>Catat</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function BudgetGlance({ usage }: { usage: ReturnType<typeof budgetUsage> }) {
  return (
    <Card className="p-5">
      <SectionHeader title="Budget bulan ini" action={<Link to="/budget" className="text-[13.5px] font-semibold text-ink-2 hover:text-ink">{usage.length ? 'Semua' : 'Atur'}</Link>} />
      {usage.length === 0 ? (
        <p className="mt-3 text-[14px] text-ink-2">Belum ada budget. Tentukan batas bulanan untuk kategori yang sering bikin boros.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {[...usage].sort((a, b) => b.pct - a.pct).slice(0, 4).map((u) => (
            <li key={u.budget.id}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13.5px]">
                <span className="truncate font-semibold">{u.icon} {u.label}</span>
                <span className={`tnum shrink-0 font-semibold ${u.state === 'over' ? 'text-danger' : u.state === 'warn' ? 'text-warn' : 'text-ink-2'}`}>
                  {u.state === 'over' ? `Lewat ${formatRp(-u.remaining)}` : `Sisa ${formatRp(u.remaining)}`}
                </span>
              </div>
              <Meter pct={u.pct} state={u.state} label={`Budget ${u.label}`} thin />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LeakCard({ leak }: { leak: ReturnType<typeof bocorHalus> }) {
  const g = leak.groups[0];
  return (
    <Card className="p-5">
      <div className="flex items-center gap-2">
        <Droplets className="size-[18px] text-warn" />
        <h2 className="text-[16px] font-bold tracking-tight">Bocor halus</h2>
      </div>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
        ⚠️ Pengeluaran kecil untuk <span className="font-semibold text-ink">{g.name}</span> sudah mencapai <span className="font-semibold text-ink">{formatRp(g.total)}</span> bulan ini ({g.count} transaksi).
      </p>
      <Link to="/laporan#bocor-halus" className="mt-3 inline-flex items-center gap-0.5 text-[13.5px] font-semibold text-ink-2 hover:text-ink">Lihat analisis <ChevronRight className="size-4" /></Link>
    </Card>
  );
}

function InviteCard() {
  const code = useApp((s) => s.accessCode);
  const room = useApp((s) => s.room);
  if (!code || !room) return null;
  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold">Ajak pasanganmu bergabung</p>
        <p className="mt-0.5 text-[13.5px] text-ink-2">Kirim kode <span className="font-bold tracking-wide text-ink">{code}</span> agar transaksi kalian tersinkron.</p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => copyCode(code)} icon={<Copy className="size-4" />}>Salin</Button>
        <Button size="sm" onClick={() => shareCode(room.name, code)} icon={<Share2 className="size-4" />}>Bagikan</Button>
      </div>
    </Card>
  );
}
