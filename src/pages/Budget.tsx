import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Budget as BudgetRow, Necessity, PaymentMethod, Recurring } from '@/lib/types';
import { deleteBudget, deleteRecurring, payRecurring, saveBudget, saveRecurring, toast, useApp } from '@/store/app';
import { useCategoryTree } from '@/hooks/useRoom';
import { budgetUsage, type BudgetUsage } from '@/lib/analytics';
import { addMonths, fmt, fmtMonth, monthPeriod, startOfMonth, toDateInput } from '@/lib/dates';
import { formatPct, formatRp, isValidAmount } from '@/lib/money';
import { FREQUENCY_LABEL, PAYMENT_METHODS, paymentLabel } from '@/lib/constants';
import { errorMessage } from '@/lib/errors';
import { Card, PageHeader } from '@/components/ui/Section';
import { Segmented } from '@/components/ui/Segmented';
import { Button, IconButton } from '@/components/ui/Button';
import { Meter } from '@/components/ui/Progress';
import { Sheet } from '@/components/ui/Sheet';
import { Field, TextInput } from '@/components/ui/Field';
import { AmountInput } from '@/components/ui/AmountInput';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { confirmDialog } from '@/components/ui/Confirm';
import { Toggle } from '@/components/ui/Toggle';
import { useWallets, useWalletScope } from '@/hooks/useWallets';
import { WalletSelect, WalletSwitcher } from '@/components/wallet/WalletUI';

export { Toggle };

export function Budget() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'rutin' ? 'rutin' : 'budget';
  return (
    <div>
      <PageHeader title={tab === 'budget' ? 'Budget' : 'Tagihan rutin'} sub={tab === 'budget' ? 'Batas pengeluaran bulanan per kategori' : 'Internet, kos, listrik, cicilan, langganan'} />
      <Segmented
        className="mb-5 max-w-sm"
        value={tab}
        onChange={(v) => setParams(v === 'rutin' ? { tab: 'rutin' } : {}, { replace: true })}
        options={[{ value: 'budget', label: 'Budget bulanan' }, { value: 'rutin', label: 'Tagihan rutin' }]}
      />
      <WalletSwitcher compact className="mb-5" />
      {tab === 'budget' ? <BudgetTab /> : <RecurringTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

function BudgetTab() {
  const allBudgets = useApp((s) => s.budgets);
  const transactions = useApp((s) => s.transactions);
  const categories = useApp((s) => s.categories);
  const { scope, wallet, isAll } = useWalletScope();
  const { canWrite, writable, visible } = useWallets();
  const walletName = new Map(visible.map((w) => [w.id, `${w.icon ?? ''} ${w.name}`.trim()]));
  const budgets = useMemo(() => allBudgets.filter((b) => scope.has(b.wallet_id)), [allBudgets, scope]);
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [editing, setEditing] = useState<BudgetRow | 'new' | null>(null);
  const usage = useMemo(() => budgetUsage(budgets, transactions, categories, monthPeriod(month)), [budgets, transactions, categories, month]);
  const canAdd = wallet ? canWrite(wallet.id) : writable.length > 0;
  const isCurrent = month.getTime() === startOfMonth(new Date()).getTime();

  useEffect(() => {
    if (params.get('baru')) {
      if (canAdd) setEditing('new');
      setParams({}, { replace: true });
    }
  }, [params, setParams, canAdd]);

  const totalsList = usage.filter((u) => u.budget.category_id === null);
  const cats = usage.filter((u) => u.budget.category_id !== null);
  const sub = (u: BudgetUsage) => (isAll ? walletName.get(u.budget.wallet_id) : undefined);
  const editFor = (u: BudgetUsage) => (canWrite(u.budget.wallet_id) ? () => setEditing(u.budget) : undefined);
  const over = cats.filter((u) => u.state === 'over').length;
  const warn = cats.filter((u) => u.state === 'warn').length;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <IconButton label="Bulan sebelumnya" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft className="size-5" /></IconButton>
          <p className="min-w-[9.5rem] text-center text-[15px] font-bold">{fmtMonth(month)}</p>
          <IconButton label="Bulan berikutnya" disabled={isCurrent} onClick={() => setMonth(addMonths(month, 1))} className="disabled:opacity-30"><ChevronRight className="size-5" /></IconButton>
        </div>
        {canAdd && <Button size="sm" onClick={() => setEditing('new')} icon={<Plus className="size-4" />}>Budget baru</Button>}
      </div>

      {(over > 0 || warn > 0) && isCurrent && (
        <div className={clsx('flex items-start gap-3 rounded-2xl px-4 py-3 text-[14px] font-medium', over ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn')} role="status">
          <AlertTriangle className="mt-0.5 size-[18px] shrink-0" />
          <span>
            {over > 0 && `${over} budget sudah terlampaui. `}
            {warn > 0 && `${warn} budget sudah di atas 80%.`}
          </span>
        </div>
      )}

      {usage.length === 0 ? (
        <Card>
          <EmptyState
            title={wallet ? `Belum ada budget untuk ${wallet.name}` : 'Belum ada budget'}
            body={canAdd ? 'Setiap wallet punya budget sendiri, misalnya Makan Rp1.000.000 atau Jajan Rp500.000. Kamu akan diberi peringatan saat mencapai 80% dan 100%.' : 'Kamu hanya bisa melihat wallet ini.'}
            action={canAdd ? <Button onClick={() => setEditing('new')}>Buat budget pertama</Button> : undefined} />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {totalsList.map((u) => <BudgetCard key={u.budget.id} u={u} sub={sub(u)} onEdit={editFor(u)} wide />)}
          {cats.map((u) => <BudgetCard key={u.budget.id} u={u} sub={sub(u)} onEdit={editFor(u)} />)}
        </div>
      )}

      <BudgetForm editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function BudgetCard({ u, onEdit, wide, sub }: { u: BudgetUsage; onEdit?: () => void; wide?: boolean; sub?: string }) {
  return (
    <Card className={clsx('p-5', wide && 'md:col-span-2')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[16px] font-bold">
            <span aria-hidden>{u.icon ?? '🎯'}</span>
            <span className="truncate">{u.label}</span>
          </p>
          <p className="mt-0.5 text-[13px] text-ink-2">{sub ? `${sub} · ` : ''}Budget {formatRp(u.budget.amount)} per bulan</p>
        </div>
        <div className="flex items-center gap-1">
          {u.state !== 'ok' && (
            <span className={clsx('whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-bold', u.state === 'over' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn')}>
              {u.state === 'over' ? '⛔ Terlampaui' : '⚠️ Hampir habis'}
            </span>
          )}
          {onEdit && <IconButton label={`Ubah budget ${u.label}`} onClick={onEdit}><Pencil className="size-4" /></IconButton>}
        </div>
      </div>
      <div className="mt-4"><Meter pct={u.pct} state={u.state} label={`Pemakaian budget ${u.label}`} /></div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
        <div><dt className="text-ink-3">Terpakai</dt><dd className="tnum font-bold">{formatRp(u.spent)}</dd></div>
        <div><dt className="text-ink-3">{u.remaining < 0 ? 'Over budget' : 'Sisa'}</dt><dd className={clsx('tnum font-bold', u.remaining < 0 && 'text-danger')}>{formatRp(Math.abs(u.remaining))}</dd></div>
        <div className="text-right"><dt className="text-ink-3">Pemakaian</dt><dd className="tnum font-bold">{formatPct(u.pct)}</dd></div>
      </dl>
    </Card>
  );
}

function BudgetForm({ editing, onClose }: { editing: BudgetRow | 'new' | null; onClose: () => void }) {
  const tree = useCategoryTree('expense');
  const budgets = useApp((s) => s.budgets);
  const { writable } = useWallets();
  const { defaultWallet } = useWalletScope();
  const [walletId, setWalletId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string>('');
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState(false);
  const isEdit = editing && editing !== 'new';

  useEffect(() => {
    if (!editing) return;
    if (editing === 'new') {
      setWalletId(defaultWallet?.id ?? null);
      setCategoryId(tree[0]?.parent.id ?? '');
      setAmount(0);
    } else {
      setWalletId(editing.wallet_id);
      setCategoryId(editing.category_id ?? 'total');
      setAmount(editing.amount);
    }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Satu kategori hanya boleh punya satu budget per wallet
  const taken = new Set(budgets.filter((b) => b.wallet_id === walletId && (!isEdit || b.id !== (editing as BudgetRow).id)).map((b) => b.category_id ?? 'total'));

  const save = async () => {
    if (!isValidAmount(amount) || !categoryId || !walletId) return;
    setBusy(true);
    try {
      await saveBudget(walletId, categoryId === 'total' ? null : categoryId, amount, isEdit ? (editing as BudgetRow).id : undefined);
      toast('Budget disimpan', 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!isEdit) return;
    if (!(await confirmDialog({ title: 'Hapus budget ini?', body: 'Transaksi tidak terpengaruh. Penghapusan tercatat di Activity Log.', confirmLabel: 'Hapus budget', tone: 'danger' }))) return;
    try {
      await deleteBudget((editing as BudgetRow).id);
      toast('Budget dihapus');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  return (
    <Sheet open={editing !== null} onClose={onClose} title={isEdit ? 'Ubah budget' : 'Budget baru'} labelledBy="budget-form-title"
      footer={
        <div className="flex gap-2">
          {isEdit && <Button variant="danger" onClick={remove} icon={<Trash2 className="size-4" />}>Hapus</Button>}
          <Button className="flex-1" size="lg" loading={busy} disabled={!isValidAmount(amount) || !categoryId || !walletId || taken.has(categoryId)} onClick={save}>Simpan budget</Button>
        </div>
      }>
      <div className="space-y-5 pt-1">
        <Field label="Wallet" htmlFor="budget-wallet">
          <WalletSelect id="budget-wallet" value={walletId} wallets={writable} onChange={setWalletId} />
        </Field>
        <Field label="Kategori" htmlFor="budget-cat" error={taken.has(categoryId) ? 'Kategori ini sudah punya budget di wallet ini.' : undefined}>
          <select id="budget-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="block h-12 w-full rounded-2xl border border-line bg-surface-2 px-4 text-[15px] font-medium">
            <option value="total">🎯 Total semua pengeluaran</option>
            {tree.map(({ parent, children }) => (
              <optgroup key={parent.id} label={`${parent.icon ?? ''} ${parent.name}`}>
                <option value={parent.id}>{parent.name} (semua)</option>
                {children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Batas per bulan">
          <AmountInput value={amount} onChange={setAmount} autoFocus={!isEdit} />
        </Field>
        <p className="text-[13px] text-ink-2">Kalian akan mendapat peringatan saat pemakaian mencapai 80% dan saat melewati 100%.</p>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Tagihan rutin
// ---------------------------------------------------------------------------

function RecurringTab() {
  const allRecurring = useApp((s) => s.recurring);
  const categories = useApp((s) => s.categories);
  const { scope, wallet, isAll } = useWalletScope();
  const { canWrite, writable, visible } = useWallets();
  const recurring = useMemo(() => allRecurring.filter((r) => scope.has(r.wallet_id)), [allRecurring, scope]);
  const canAdd = wallet ? canWrite(wallet.id) : writable.length > 0;
  const [editing, setEditing] = useState<Recurring | 'new' | null>(null);
  const today = toDateInput(new Date());
  const monthlyTotal = recurring.filter((r) => r.active && r.type === 'expense').reduce((s, r) => s + (r.frequency === 'monthly' ? r.amount : r.frequency === 'weekly' ? Math.round((r.amount * 52) / 12) : Math.round(r.amount / 12)), 0);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[14px] text-ink-2">Perkiraan tagihan aktif per bulan: <b className="tnum text-ink">{formatRp(monthlyTotal)}</b></p>
        {canAdd && <Button size="sm" onClick={() => setEditing('new')} icon={<Plus className="size-4" />}>Tagihan baru</Button>}
      </div>
      {recurring.length === 0 ? (
        <Card>
          <EmptyState icon={<CalendarClock className="size-8 text-ink-3" />} title="Belum ada tagihan rutin" body={canAdd ? 'Tambahkan Internet, kos, listrik, cicilan, atau langganan. Kalian akan diingatkan sehari sebelum jatuh tempo.' : 'Kamu hanya bisa melihat wallet ini.'} action={canAdd ? <Button onClick={() => setEditing('new')}>Tambah tagihan</Button> : undefined} />
        </Card>
      ) : (
        <Card className="divide-y divide-line">
          {recurring.map((r) => {
            const cat = categories.find((c) => c.id === (r.subcategory_id ?? r.category_id));
            const late = r.active && r.next_due < today;
            return (
              <div key={r.id} className={clsx('flex flex-wrap items-center gap-3 p-4 sm:p-5', !r.active && 'opacity-55')}>
                <span className="flex size-11 items-center justify-center rounded-2xl bg-surface-3 text-[20px]" aria-hidden>{categories.find((c) => c.id === r.category_id)?.icon ?? '📅'}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-bold">{r.name}</p>
                  <p className="text-[12.5px] text-ink-2">
                    {isAll ? `${visible.find((w) => w.id === r.wallet_id)?.name ?? ''} · ` : ''}{FREQUENCY_LABEL[r.frequency]}{cat ? `, ${cat.name}` : ''}{r.auto_post ? ', dicatat otomatis' : ''}
                  </p>
                  <p className={clsx('text-[12.5px]', late ? 'font-semibold text-danger' : 'text-ink-3')}>
                    {r.active ? `${late ? 'Terlambat sejak' : 'Jatuh tempo'} ${fmt(`${r.next_due}T00:00:00`, 'd MMM yyyy')}` : 'Nonaktif'}
                  </p>
                </div>
                <p className="tnum text-[15px] font-bold">{formatRp(r.amount)}</p>
                {canWrite(r.wallet_id) && <div className="flex w-full gap-2 sm:w-auto">
                  {r.active && !r.auto_post && (
                    <Button size="sm" variant="secondary" className="flex-1 sm:flex-none" onClick={async () => {
                      try { await payRecurring(r.id); toast(`${r.name} ${formatRp(r.amount)} dicatat`, 'success'); } catch (e) { toast(errorMessage(e), 'error'); }
                    }}>Catat dibayar</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)} icon={<Pencil className="size-4" />}>Ubah</Button>
                </div>}
              </div>
            );
          })}
        </Card>
      )}
      <RecurringForm editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function RecurringForm({ editing, onClose }: { editing: Recurring | 'new' | null; onClose: () => void }) {
  const expenseTree = useCategoryTree('expense');
  const incomeTree = useCategoryTree('income');
  const { writable } = useWallets();
  const { defaultWallet } = useWalletScope();
  const isEdit = editing && editing !== 'new';
  const [walletId, setWalletId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [subId, setSubId] = useState('');
  const [necessity, setNecessity] = useState<Necessity>('need');
  const [method, setMethod] = useState<PaymentMethod>('bank');
  const [frequency, setFrequency] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [nextDue, setNextDue] = useState(toDateInput(new Date()));
  const [autoPost, setAutoPost] = useState(false);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editing) return;
    if (editing === 'new') {
      const keb = expenseTree.find((t) => t.parent.name === 'Kebutuhan') ?? expenseTree[0];
      setWalletId(defaultWallet?.id ?? null);
      setName(''); setType('expense'); setAmount(0); setCategoryId(keb?.parent.id ?? ''); setSubId('');
      setNecessity('need'); setMethod('bank'); setFrequency('monthly'); setNextDue(toDateInput(new Date())); setAutoPost(false); setActive(true);
    } else {
      setWalletId(editing.wallet_id);
      setName(editing.name); setType(editing.type); setAmount(editing.amount); setCategoryId(editing.category_id ?? '');
      setSubId(editing.subcategory_id ?? ''); setNecessity(editing.necessity ?? 'need'); setMethod(editing.payment_method ?? 'bank');
      setFrequency(editing.frequency); setNextDue(editing.next_due); setAutoPost(editing.auto_post); setActive(editing.active);
    }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const tree = type === 'income' ? incomeTree : expenseTree;
  const children = tree.find((t) => t.parent.id === categoryId)?.children ?? [];
  const valid = name.trim() && isValidAmount(amount) && categoryId && nextDue && walletId;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      await saveRecurring({
        id: isEdit ? (editing as Recurring).id : undefined,
        wallet_id: walletId!,
        name: name.trim(), type, amount, category_id: categoryId, subcategory_id: type === 'expense' && subId ? subId : null,
        necessity: type === 'expense' ? necessity : null, payment_method: method, frequency,
        start_date: isEdit ? (editing as Recurring).start_date : nextDue, next_due: nextDue, auto_post: autoPost, active,
      });
      toast('Tagihan rutin disimpan', 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!isEdit) return;
    if (!(await confirmDialog({ title: `Hapus ${(editing as Recurring).name}?`, body: 'Transaksi yang sudah tercatat tetap ada.', confirmLabel: 'Hapus tagihan', tone: 'danger' }))) return;
    try { await deleteRecurring((editing as Recurring).id); toast('Tagihan rutin dihapus'); onClose(); } catch (e) { toast(errorMessage(e), 'error'); }
  };

  return (
    <Sheet open={editing !== null} onClose={onClose} title={isEdit ? 'Ubah tagihan rutin' : 'Tagihan rutin baru'} labelledBy="rec-form-title"
      footer={
        <div className="flex gap-2">
          {isEdit && <Button variant="danger" onClick={remove} icon={<Trash2 className="size-4" />}>Hapus</Button>}
          <Button className="flex-1" size="lg" loading={busy} disabled={!valid} onClick={save}>Simpan</Button>
        </div>
      }>
      <div className="space-y-5 pt-1">
        <Field label="Nama" htmlFor="rec-name">
          <TextInput id="rec-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Internet, Kos, Netflix, Cicilan motor" />
        </Field>
        <Field label={type === 'income' ? 'Masuk ke wallet' : 'Dibayar dari wallet'} htmlFor="rec-wallet">
          <WalletSelect id="rec-wallet" value={walletId} wallets={writable} onChange={setWalletId} />
        </Field>
        <Segmented value={type} onChange={(v) => { setType(v); setCategoryId((v === 'income' ? incomeTree : expenseTree)[0]?.parent.id ?? ''); setSubId(''); }}
          options={[{ value: 'expense', label: 'Pengeluaran' }, { value: 'income', label: 'Pendapatan' }]} />
        <Field label="Nominal"><AmountInput value={amount} onChange={setAmount} quick={false} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kategori" htmlFor="rec-cat">
            <select id="rec-cat" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubId(''); }} className="block h-12 w-full rounded-2xl border border-line bg-surface-2 px-3 text-[15px]">
              {tree.map((t) => <option key={t.parent.id} value={t.parent.id}>{t.parent.icon} {t.parent.name}</option>)}
            </select>
          </Field>
          {type === 'expense' && (
            <Field label="Subkategori" htmlFor="rec-sub">
              <select id="rec-sub" value={subId} onChange={(e) => setSubId(e.target.value)} className="block h-12 w-full rounded-2xl border border-line bg-surface-2 px-3 text-[15px]">
                <option value="">—</option>
                {children.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          )}
        </div>
        {type === 'expense' && (
          <Field label="Klasifikasi">
            <Segmented value={necessity} onChange={setNecessity} options={[{ value: 'need', label: 'Kebutuhan' }, { value: 'want', label: 'Keinginan' }]} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Frekuensi" htmlFor="rec-freq">
            <select id="rec-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as typeof frequency)} className="block h-12 w-full rounded-2xl border border-line bg-surface-2 px-3 text-[15px]">
              <option value="weekly">Mingguan</option>
              <option value="monthly">Bulanan</option>
              <option value="yearly">Tahunan</option>
            </select>
          </Field>
          <Field label={isEdit ? 'Jatuh tempo berikutnya' : 'Jatuh tempo pertama'} htmlFor="rec-due">
            <TextInput id="rec-due" type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
          </Field>
        </div>
        <Field label="Metode pembayaran">
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHODS.map((p) => <Chip key={p.value} active={method === p.value} onClick={() => setMethod(p.value)}>{paymentLabel(p.value)}</Chip>)}
          </div>
        </Field>
        <Toggle checked={autoPost} onChange={setAutoPost} label="Catat otomatis saat jatuh tempo" hint="Transaksi dibuat otomatis ketika aplikasi dibuka pada/ setelah tanggal jatuh tempo. Jika mati, kalian akan diingatkan dan bisa menekan “Catat dibayar”." />
        <Toggle checked={active} onChange={setActive} label="Aktif" />
      </div>
    </Sheet>
  );
}

