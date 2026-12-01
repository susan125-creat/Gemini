/**
 * Semua angka di dashboard, laporan, dan grafik dihitung dari daftar transaksi
 * yang dimuat dari database — tidak ada saldo yang disimpan manual.
 *
 * Aturan:
 *  - Saldo = total pendapatan − total pengeluaran.
 *  - Transfer internal TIDAK dihitung sebagai pendapatan/pengeluaran ruang
 *    (hanya memindahkan uang antar orang), sehingga tidak double count.
 *  - Semua nominal integer Rupiah.
 */
import {
  addDays, addMonths, addWeeks, addYears, differenceInCalendarDays, format, getDay,
  startOfDay, startOfMonth, startOfWeek, startOfYear,
} from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import type { Budget, Category, Person, Transaction, Wallet } from './types';
import { inPeriod, type Period } from './dates';
import { formatPct, formatRp, pctChange, percent } from './money';
import { signedAmount, type WalletScope } from './wallets';

export const live = (txs: Transaction[]) => txs.filter((t) => !t.deleted_at);

export function filterPeriod(txs: Transaction[], p: Period | null): Transaction[] {
  return p ? txs.filter((t) => inPeriod(t.occurred_at, p)) : txs;
}

export interface Totals {
  income: number;
  expense: number;
  net: number;
  need: number;
  want: number;
  transfer: number;
  count: number;
  expenseCount: number;
  incomeCount: number;
}

export function totals(txs: Transaction[]): Totals {
  const t: Totals = { income: 0, expense: 0, net: 0, need: 0, want: 0, transfer: 0, count: 0, expenseCount: 0, incomeCount: 0 };
  for (const x of txs) {
    if (x.deleted_at) continue;
    t.count++;
    if (x.type === 'income') {
      t.income += x.amount;
      t.incomeCount++;
    } else if (x.type === 'expense') {
      t.expense += x.amount;
      t.expenseCount++;
      if (x.necessity === 'need') t.need += x.amount;
      else if (x.necessity === 'want') t.want += x.amount;
    } else if (x.type === 'transfer') {
      t.transfer += x.amount;
    }
  }
  t.net = t.income - t.expense;
  return t;
}

/**
 * Saldo (semua waktu, atau sampai tanggal tertentu).
 * Dengan scope: saldo gabungan wallet dalam scope — transfer masuk/keluar
 * scope ikut dihitung, transfer antar wallet di dalam scope saling meniadakan.
 * Tanpa scope: saldo seluruh ruang (transfer tidak mengubah apa pun).
 */
export function balance(txs: Transaction[], until?: Date, scope: WalletScope | null = null): number {
  let b = 0;
  const limit = until?.getTime();
  for (const x of txs) {
    if (x.deleted_at) continue;
    if (limit !== undefined && new Date(x.occurred_at).getTime() >= limit) continue;
    b += signedAmount(x, scope);
  }
  return b;
}

export interface PersonBalance {
  person: Person;
  income: number;
  expense: number;
  transferIn: number;
  transferOut: number;
  balance: number;
}

/** Saldo per orang: transfer internal memindahkan saldo dari satu orang ke orang lain. */
export function personBalances(txs: Transaction[], people: Person[]): PersonBalance[] {
  const map = new Map<string, PersonBalance>();
  for (const p of people) map.set(p.id, { person: p, income: 0, expense: 0, transferIn: 0, transferOut: 0, balance: 0 });
  for (const x of txs) {
    if (x.deleted_at) continue;
    if (x.type === 'income') {
      const r = map.get(x.person_id);
      if (r) r.income += x.amount;
    } else if (x.type === 'expense') {
      const r = map.get(x.person_id);
      if (r) r.expense += x.amount;
    } else if (x.type === 'transfer') {
      const from = x.from_person_id ? map.get(x.from_person_id) : undefined;
      const to = x.to_person_id ? map.get(x.to_person_id) : undefined;
      if (from) from.transferOut += x.amount;
      if (to) to.transferIn += x.amount;
    }
  }
  for (const r of map.values()) r.balance = r.income - r.expense + r.transferIn - r.transferOut;
  return [...map.values()];
}

export interface CategorySlice {
  id: string;
  name: string;
  icon: string | null;
  color: number | null;
  amount: number;
  count: number;
  share: number; // 0..100
}

/** Pengeluaran per kategori utama (level = 'top') atau per subkategori (level = 'sub'). */
export function categoryBreakdown(
  txs: Transaction[],
  categories: Category[],
  level: 'top' | 'sub' = 'top',
  type: 'expense' | 'income' = 'expense',
): CategorySlice[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const acc = new Map<string, CategorySlice>();
  let total = 0;
  for (const x of txs) {
    if (x.deleted_at || x.type !== type) continue;
    const key = level === 'sub' ? x.subcategory_id ?? x.category_id : x.category_id;
    if (!key) continue;
    const cat = byId.get(key);
    const parent = cat?.parent_id ? byId.get(cat.parent_id) : cat;
    let slice = acc.get(key);
    if (!slice) {
      slice = {
        id: key,
        name: cat?.name ?? 'Tanpa kategori',
        icon: cat?.icon ?? parent?.icon ?? null,
        color: parent?.color ?? null,
        amount: 0,
        count: 0,
        share: 0,
      };
      acc.set(key, slice);
    }
    slice.amount += x.amount;
    slice.count++;
    total += x.amount;
  }
  const out = [...acc.values()].sort((a, b) => b.amount - a.amount);
  for (const s of out) s.share = percent(s.amount, total);
  return out;
}

export interface MonthSummary extends Totals {
  period: Period;
  topCategory: CategorySlice | null;
  biggestExpense: Transaction | null;
  categories: CategorySlice[];
  subcategories: CategorySlice[];
}

export function summarize(txs: Transaction[], categories: Category[], period: Period): MonthSummary {
  const inP = filterPeriod(live(txs), period);
  const t = totals(inP);
  const cats = categoryBreakdown(inP, categories, 'top');
  const subs = categoryBreakdown(inP, categories, 'sub');
  let biggest: Transaction | null = null;
  for (const x of inP) if (x.type === 'expense' && (!biggest || x.amount > biggest.amount)) biggest = x;
  return { ...t, period, topCategory: cats[0] ?? null, biggestExpense: biggest, categories: cats, subcategories: subs };
}

// ---------------------------------------------------------------------------
// Bocor halus: transaksi kecil yang sering terjadi
// ---------------------------------------------------------------------------

export interface LeakGroup {
  id: string;
  name: string;
  icon: string | null;
  color: number | null;
  total: number;
  count: number;
  average: number;
  shareOfExpense: number;
}

export interface LeakReport {
  threshold: number;
  totalSmall: number;
  countSmall: number;
  shareOfExpense: number;
  groups: LeakGroup[];
}

export function bocorHalus(txs: Transaction[], categories: Category[], period: Period, threshold: number): LeakReport {
  const inP = filterPeriod(live(txs), period).filter((t) => t.type === 'expense');
  const expenseTotal = inP.reduce((s, t) => s + t.amount, 0);
  const small = inP.filter((t) => t.amount <= threshold);
  const slices = categoryBreakdown(small, categories, 'sub');
  const groups: LeakGroup[] = slices
    .filter((s) => s.count >= 3)
    .map((s) => ({
      id: s.id, name: s.name, icon: s.icon, color: s.color, total: s.amount, count: s.count,
      average: Math.round(s.amount / s.count), shareOfExpense: percent(s.amount, expenseTotal),
    }))
    .sort((a, b) => b.total - a.total || b.count - a.count);
  const totalSmall = small.reduce((s, t) => s + t.amount, 0);
  return { threshold, totalSmall, countSmall: small.length, shareOfExpense: percent(totalSmall, expenseTotal), groups };
}

// ---------------------------------------------------------------------------
// Perbandingan bulanan
// ---------------------------------------------------------------------------

export interface CompareRow {
  key: string;
  label: string;
  icon?: string | null;
  current: number;
  previous: number;
  change: number | null; // persen
  /** true jika naik itu kabar baik (pendapatan), false jika kabar buruk (pengeluaran) */
  upIsGood: boolean;
}

export function compareSummaries(cur: MonthSummary, prev: MonthSummary): CompareRow[] {
  const rows: CompareRow[] = [
    { key: 'income', label: 'Pendapatan', current: cur.income, previous: prev.income, change: pctChange(cur.income, prev.income), upIsGood: true },
    { key: 'expense', label: 'Pengeluaran', current: cur.expense, previous: prev.expense, change: pctChange(cur.expense, prev.expense), upIsGood: false },
    { key: 'net', label: 'Sisa', current: cur.net, previous: prev.net, change: pctChange(cur.net, prev.net), upIsGood: true },
    { key: 'need', label: 'Kebutuhan', current: cur.need, previous: prev.need, change: pctChange(cur.need, prev.need), upIsGood: false },
    { key: 'want', label: 'Keinginan', current: cur.want, previous: prev.want, change: pctChange(cur.want, prev.want), upIsGood: false },
  ];
  const ids = new Set([...cur.categories.map((c) => c.id), ...prev.categories.map((c) => c.id)]);
  const catRows: CompareRow[] = [];
  for (const id of ids) {
    const c = cur.categories.find((x) => x.id === id);
    const p = prev.categories.find((x) => x.id === id);
    const meta = c ?? p!;
    catRows.push({
      key: `cat:${id}`, label: meta.name, icon: meta.icon, current: c?.amount ?? 0, previous: p?.amount ?? 0,
      change: pctChange(c?.amount ?? 0, p?.amount ?? 0), upIsGood: false,
    });
  }
  catRows.sort((a, b) => b.current - a.current || b.previous - a.previous);
  return [...rows, ...catRows];
}

// ---------------------------------------------------------------------------
// Insight berbasis data
// ---------------------------------------------------------------------------

export interface Insight {
  tone: 'good' | 'neutral' | 'warn';
  text: string;
}

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export function monthInsights(opts: {
  txs: Transaction[];
  categories: Category[];
  people: Person[];
  month: Date;
  now?: Date;
  leakThreshold: number;
  budgets?: BudgetUsage[];
}): Insight[] {
  const { txs, categories, people, month, leakThreshold, budgets = [] } = opts;
  const now = opts.now ?? new Date();
  const monthStart = startOfMonth(month);
  const monthEnd = addMonths(monthStart, 1);
  const prevStart = addMonths(monthStart, -1);
  const isCurrent = now >= monthStart && now < monthEnd;
  const out: Insight[] = [];

  const cur = summarize(txs, categories, { start: monthStart, end: monthEnd });
  if (cur.count === 0) return out;

  // 1. Perbandingan pengeluaran dengan bulan lalu (adil: periode yang sama bila bulan berjalan)
  let prevPeriodEnd = monthStart;
  let curForCompare = cur.expense;
  if (isCurrent) {
    const daysIn = differenceInCalendarDays(now, monthStart) + 1;
    prevPeriodEnd = addDays(prevStart, daysIn);
    if (prevPeriodEnd > monthStart) prevPeriodEnd = monthStart;
    curForCompare = totals(filterPeriod(live(txs), { start: monthStart, end: addDays(startOfDay(now), 1) })).expense;
  }
  const prevExpense = totals(filterPeriod(live(txs), { start: prevStart, end: prevPeriodEnd })).expense;
  const chg = pctChange(curForCompare, prevExpense);
  if (chg !== null && Math.abs(chg) >= 1) {
    const when = isCurrent ? 'dibanding periode yang sama bulan lalu' : 'dibanding bulan sebelumnya';
    out.push({
      tone: chg < 0 ? 'good' : 'warn',
      text: `Pengeluaran bulan ini ${formatPct(Math.abs(chg))} lebih ${chg < 0 ? 'rendah' : 'tinggi'} ${when}.`,
    });
  } else if (chg !== null) {
    out.push({ tone: 'neutral', text: 'Pengeluaran bulan ini hampir sama dengan bulan sebelumnya.' });
  }

  // 2. Kategori terbesar
  if (cur.topCategory && cur.expense > 0) {
    out.push({
      tone: 'neutral',
      text: `Kategori ${cur.topCategory.name} menjadi pengeluaran terbesar bulan ini (${formatPct(cur.topCategory.share)} dari total).`,
    });
  }

  // 3. Porsi keinginan
  if (cur.expense > 0) {
    const wantShare = percent(cur.want, cur.expense);
    out.push({
      tone: wantShare > 30 ? 'warn' : 'good',
      text: `Pengeluaran Keinginan mencapai ${formatPct(wantShare)} dari total pengeluaran${wantShare > 30 ? ', di atas batas 30% yang umum disarankan' : ''}.`,
    });
  }

  // 4. Tingkat menabung
  if (cur.income > 0) {
    if (cur.net >= 0) {
      out.push({ tone: 'good', text: `Kalian menyisakan ${formatPct(percent(cur.net, cur.income))} dari pendapatan bulan ini (${formatRp(cur.net)}).` });
    } else {
      out.push({ tone: 'warn', text: `Pengeluaran melebihi pendapatan bulan ini sebesar ${formatRp(-cur.net)}.` });
    }
  }

  // 5. Pengeluaran terbesar
  if (cur.biggestExpense) {
    const b = cur.biggestExpense;
    const cat = categories.find((c) => c.id === (b.subcategory_id ?? b.category_id));
    out.push({
      tone: 'neutral',
      text: `Pengeluaran terbesar ${formatRp(b.amount)}${cat ? ` untuk ${cat.name}` : ''} pada ${format(new Date(b.occurred_at), 'd MMMM', { locale: localeId })}.`,
    });
  }

  // 6. Hari paling boros (butuh data cukup)
  const expenses = filterPeriod(live(txs), cur.period).filter((t) => t.type === 'expense');
  if (expenses.length >= 10) {
    const byDow = new Array(7).fill(0);
    for (const e of expenses) byDow[getDay(new Date(e.occurred_at))] += e.amount;
    const max = Math.max(...byDow);
    const dow = byDow.indexOf(max);
    out.push({ tone: 'neutral', text: `Hari ${DAY_NAMES[dow]} adalah hari dengan total pengeluaran tertinggi bulan ini.` });
  }

  // 7. Bocor halus
  const leak = bocorHalus(txs, categories, cur.period, leakThreshold);
  if (leak.groups.length > 0) {
    const g = leak.groups[0];
    out.push({
      tone: 'warn',
      text: `Pengeluaran kecil untuk ${g.name} sudah ${g.count} kali dengan total ${formatRp(g.total)} bulan ini.`,
    });
  }

  // 8. Budget
  const over = budgets.filter((b) => b.state === 'over');
  if (over.length > 0) {
    out.push({ tone: 'warn', text: `${over.length} budget terlampaui: ${over.map((b) => b.label).join(', ')}.` });
  } else if (budgets.length > 0) {
    out.push({ tone: 'good', text: 'Semua budget bulan ini masih dalam batas.' });
  }

  // 9. Siapa yang paling banyak mencatat pengeluaran
  if (people.length > 1 && expenses.length >= 5) {
    const byPerson = new Map<string, number>();
    for (const e of expenses) byPerson.set(e.person_id, (byPerson.get(e.person_id) ?? 0) + e.amount);
    const [topId, topAmt] = [...byPerson.entries()].sort((a, b) => b[1] - a[1])[0];
    const person = people.find((p) => p.id === topId);
    if (person) {
      out.push({ tone: 'neutral', text: `${person.name} mencatat ${formatPct(percent(topAmt, cur.expense))} dari pengeluaran bulan ini.` });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

export interface BudgetUsage {
  budget: Budget;
  label: string;
  icon: string | null;
  color: number | null;
  spent: number;
  remaining: number;
  pct: number;
  state: 'ok' | 'warn' | 'over';
}

export function budgetUsage(budgets: Budget[], txs: Transaction[], categories: Category[], period: Period): BudgetUsage[] {
  const exp = filterPeriod(live(txs), period).filter((t) => t.type === 'expense');
  const byId = new Map(categories.map((c) => [c.id, c]));
  return budgets
    .map((b) => {
      const cat = b.category_id ? byId.get(b.category_id) : undefined;
      const parent = cat?.parent_id ? byId.get(cat.parent_id) : cat;
      const spent = exp
        .filter((t) => !b.wallet_id || t.wallet_id === b.wallet_id)
        .filter((t) => !b.category_id || t.category_id === b.category_id || t.subcategory_id === b.category_id)
        .reduce((s, t) => s + t.amount, 0);
      const pct = percent(spent, b.amount);
      return {
        budget: b,
        label: cat ? cat.name : 'Total pengeluaran',
        icon: cat?.icon ?? parent?.icon ?? null,
        color: parent?.color ?? null,
        spent,
        remaining: b.amount - spent,
        pct,
        state: (pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok') as BudgetUsage['state'],
      };
    })
    .sort((a, b) => (a.budget.category_id === null ? -1 : b.budget.category_id === null ? 1 : b.pct - a.pct));
}

// ---------------------------------------------------------------------------
// Deret waktu untuk grafik
// ---------------------------------------------------------------------------

export type Granularity = 'week' | 'month' | 'year';

export interface Bucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
  income: number;
  expense: number;
  need: number;
  want: number;
  net: number;
  balanceEnd: number;
}

export function timeSeries(txs: Transaction[], granularity: Granularity, count: number, now = new Date(), scope: WalletScope | null = null): Bucket[] {
  const lv = live(txs);
  const startOf = granularity === 'week' ? (d: Date) => startOfWeek(d, { weekStartsOn: 1 })
    : granularity === 'month' ? startOfMonth : startOfYear;
  const add = granularity === 'week' ? addWeeks : granularity === 'month' ? addMonths : addYears;
  const label = (d: Date) =>
    granularity === 'week' ? format(d, 'd MMM', { locale: localeId })
      : granularity === 'month' ? format(d, 'MMM yy', { locale: localeId })
        : format(d, 'yyyy');

  let first = add(startOf(now), -(count - 1));
  if (granularity === 'year' && lv.length) {
    const earliest = lv.reduce((m, t) => (t.occurred_at < m ? t.occurred_at : m), lv[0].occurred_at);
    const e = startOfYear(new Date(earliest));
    if (e > first) first = e;
  }
  const buckets: Bucket[] = [];
  for (let s = first; s <= now; s = add(s, 1)) {
    const end = add(s, 1);
    buckets.push({ key: s.toISOString(), label: label(s), start: s, end, income: 0, expense: 0, need: 0, want: 0, net: 0, balanceEnd: 0 });
  }
  if (!buckets.length) return buckets;
  let running = balance(lv, buckets[0].start, scope);
  for (const b of buckets) {
    const inB = filterPeriod(lv, { start: b.start, end: b.end });
    const t = totals(inB);
    b.income = t.income;
    b.expense = t.expense;
    b.need = t.need;
    b.want = t.want;
    b.net = t.net;
    running += inB.reduce((s, x) => s + signedAmount(x, scope), 0);
    b.balanceEnd = running;
  }
  return buckets;
}

export interface DayPoint {
  date: Date;
  label: string;
  amount: number;
}

export function dailySpending(txs: Transaction[], period: Period, now = new Date()): DayPoint[] {
  const exp = filterPeriod(live(txs), period).filter((t) => t.type === 'expense');
  const days: DayPoint[] = [];
  const last = period.end < now ? period.end : addDays(startOfDay(now), 1);
  for (let d = period.start; d < last; d = addDays(d, 1)) {
    days.push({ date: d, label: format(d, 'd', { locale: localeId }), amount: 0 });
  }
  for (const e of exp) {
    const idx = differenceInCalendarDays(new Date(e.occurred_at), period.start);
    if (idx >= 0 && idx < days.length) days[idx].amount += e.amount;
  }
  return days;
}

// ---------------------------------------------------------------------------
// Pencarian
// ---------------------------------------------------------------------------

export function searchTransactions(
  txs: Transaction[],
  query: string,
  ctx: { categories: Category[]; people: Person[]; wallets?: Wallet[]; paymentLabel: (v: Transaction['payment_method']) => string },
): Transaction[] {
  const q = query.trim().toLowerCase();
  if (!q) return txs;
  const digits = q.replace(/[^\d]/g, '');
  const looksLikeAmount = /^(rp\.?\s*)?[\d.,\s]+$/i.test(q) && digits.length > 0;
  const catName = new Map(ctx.categories.map((c) => [c.id, c.name.toLowerCase()]));
  const personName = new Map(ctx.people.map((p) => [p.id, p.name.toLowerCase()]));
  const walletName = new Map((ctx.wallets ?? []).map((w) => [w.id, w.name.toLowerCase()]));
  return txs.filter((t) => {
    if (looksLikeAmount) {
      return String(t.amount) === digits || String(t.amount).startsWith(digits) && digits.length >= 4;
    }
    const hay = [
      t.note, t.reason,
      t.category_id && catName.get(t.category_id),
      t.subcategory_id && catName.get(t.subcategory_id),
      personName.get(t.person_id),
      t.from_person_id && personName.get(t.from_person_id),
      t.to_person_id && personName.get(t.to_person_id),
      walletName.get(t.wallet_id),
      t.destination_wallet_id && walletName.get(t.destination_wallet_id),
      ctx.paymentLabel(t.payment_method).toLowerCase(),
      t.type === 'income' ? 'pendapatan' : t.type === 'expense' ? 'pengeluaran' : 'transfer',
      t.necessity === 'need' ? 'kebutuhan' : t.necessity === 'want' ? 'keinginan' : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}
