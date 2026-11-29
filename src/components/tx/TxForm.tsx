import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Camera, ImageIcon, Plus, X } from 'lucide-react';
import type { Category, Necessity, PaymentMethod, Transaction, TxDraft, TxType } from '@/lib/types';
import { PAYMENT_METHODS, slotColor } from '@/lib/constants';
import { combineDateTime, toDateInput, toTimeInput } from '@/lib/dates';
import { formatRp, isValidAmount } from '@/lib/money';
import { errorMessage } from '@/lib/errors';
import { addTransaction, closeSheet, toast, updateTransaction, useApp } from '@/store/app';
import { useCategoryTree, useMe } from '@/hooks/useRoom';
import { Sheet } from '@/components/ui/Sheet';
import { AmountInput } from '@/components/ui/AmountInput';
import { Segmented } from '@/components/ui/Segmented';
import { Chip } from '@/components/ui/Chip';
import { Field, TextArea, TextInput } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { CategoryEditor } from './CategoryEditor';

const TITLES: Record<TxType, string> = { expense: 'Catat pengeluaran', income: 'Catat pendapatan', transfer: 'Transfer internal' };
const SAVE: Record<TxType, string> = { expense: 'Simpan pengeluaran', income: 'Simpan pendapatan', transfer: 'Simpan transfer' };

export function TxFormSheet() {
  const sheet = useApp((s) => s.sheet);
  const transactions = useApp((s) => s.transactions);
  const open = sheet?.kind === 'add' || sheet?.kind === 'edit';
  const editing = sheet?.kind === 'edit' ? transactions.find((t) => t.id === sheet.id) ?? null : null;
  const initialType: TxType = sheet?.kind === 'add' ? sheet.type : editing?.type ?? 'expense';
  return (
    <Sheet open={open} onClose={closeSheet} title={editing ? 'Ubah transaksi' : TITLES[initialType]} labelledBy="txform-title">
      {open && <TxForm key={sheet?.kind === 'edit' ? sheet.id : `add-${initialType}`} initialType={initialType} editing={editing} />}
    </Sheet>
  );
}

function TxForm({ initialType, editing }: { initialType: TxType; editing: Transaction | null }) {
  const people = useApp((s) => s.people);
  const online = useApp((s) => s.online);
  const { person: mePerson } = useMe();
  const expenseTree = useCategoryTree('expense');
  const incomeTree = useCategoryTree('income');

  const now = new Date();
  const [type, setType] = useState<TxType>(initialType);
  const [amount, setAmount] = useState(editing?.amount ?? 0);
  const [categoryId, setCategoryId] = useState<string | null>(editing?.category_id ?? null);
  const [subId, setSubId] = useState<string | null>(editing?.subcategory_id ?? null);
  const [necessity, setNecessity] = useState<Necessity | null>(editing?.necessity ?? null);
  const [necessityTouched, setNecessityTouched] = useState(Boolean(editing));
  const [reason, setReason] = useState(editing?.reason ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [method, setMethod] = useState<PaymentMethod | null>(editing?.payment_method ?? (initialType === 'income' ? 'bank' : 'cash'));
  const [date, setDate] = useState(toDateInput(editing ? new Date(editing.occurred_at) : now));
  const [time, setTime] = useState(toTimeInput(editing ? new Date(editing.occurred_at) : now));
  const [fromId, setFromId] = useState<string | null>(editing?.from_person_id ?? mePerson?.id ?? null);
  const [toId, setToId] = useState<string | null>(editing?.to_person_id ?? people.find((p) => p.id !== mePerson?.id)?.id ?? null);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [catEditor, setCatEditor] = useState<{ parent: Category | null } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const tree = type === 'income' ? incomeTree : expenseTree;
  const selected = tree.find((t) => t.parent.id === categoryId);

  // Klasifikasi otomatis dari subkategori/kategori (bisa diubah manual)
  useEffect(() => {
    if (type !== 'expense' || necessityTouched) return;
    const sub = selected?.children.find((c) => c.id === subId);
    const auto = sub?.default_necessity ?? selected?.parent.default_necessity ?? null;
    if (auto) setNecessity(auto);
  }, [type, subId, selected, necessityTouched]);

  useEffect(() => {
    if (!receipt) return setReceiptPreview(null);
    const url = URL.createObjectURL(receipt);
    setReceiptPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [receipt]);

  const switchType = (t: TxType) => {
    setType(t);
    setCategoryId(null);
    setSubId(null);
    setNecessity(null);
    setNecessityTouched(false);
    setMethod(t === 'income' ? 'bank' : 'cash');
  };

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (!isValidAmount(amount)) e.amount = 'Isi nominal lebih dari Rp0.';
    if (type !== 'transfer' && !categoryId) e.category = type === 'income' ? 'Pilih sumber pendapatan.' : 'Pilih kategori.';
    if (type === 'expense' && !necessity) e.necessity = 'Pilih Kebutuhan atau Keinginan.';
    if (type === 'transfer') {
      if (!fromId || !toId) e.transfer = 'Pilih pengirim dan penerima.';
      else if (fromId === toId) e.transfer = 'Pengirim dan penerima harus berbeda.';
    }
    if (!date) e.date = 'Isi tanggal.';
    return e;
  }, [amount, type, categoryId, necessity, fromId, toId, date]);

  const submit = async () => {
    setTried(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    const draft: TxDraft = {
      type,
      amount,
      category_id: type === 'transfer' ? null : categoryId,
      subcategory_id: type === 'transfer' ? null : subId,
      necessity: type === 'expense' ? necessity : null,
      reason: type === 'expense' ? reason.trim() || null : null,
      note: note.trim() || null,
      payment_method: method,
      occurred_at: combineDateTime(date, time),
      from_person_id: type === 'transfer' ? fromId : null,
      to_person_id: type === 'transfer' ? toId : null,
      receipt_path: removeReceipt ? null : editing?.receipt_path ?? null,
    };
    try {
      if (editing) {
        await updateTransaction(editing.id, draft, receipt);
        toast(navigator.onLine ? 'Perubahan disimpan' : 'Perubahan disimpan offline — akan disinkronkan', 'success');
      } else {
        await addTransaction(draft, receipt);
        toast(navigator.onLine ? `${type === 'income' ? 'Pendapatan' : type === 'expense' ? 'Pengeluaran' : 'Transfer'} ${formatRp(amount)} disimpan` : 'Disimpan offline — otomatis tersinkron saat online', 'success');
      }
      closeSheet();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const err = (k: string) => (tried ? errors[k] : undefined);

  return (
    <div className="space-y-5 pt-1">
      {!editing && (
        <Segmented
          ariaLabel="Jenis transaksi"
          value={type}
          onChange={switchType}
          options={[
            { value: 'expense', label: 'Pengeluaran' },
            { value: 'income', label: 'Pendapatan' },
            { value: 'transfer', label: 'Transfer' },
          ]}
        />
      )}

      <div>
        <AmountInput value={amount} onChange={setAmount} autoFocus={!editing} id="tx-amount" tone={type === 'income' ? 'income' : 'ink'} />
        {err('amount') && <p className="mt-1.5 text-[13px] font-medium text-danger">{err('amount')}</p>}
      </div>

      {type === 'transfer' ? (
        <Field label="Dari siapa ke siapa" error={err('transfer')}>
          {people.length < 2 ? (
            <p className="rounded-2xl bg-surface-2 p-4 text-[14px] text-ink-2">Transfer internal butuh minimal dua orang di ruang ini. Ajak pasanganmu bergabung dulu lewat kode ruang.</p>
          ) : (
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <PersonPick label="Dari" people={people} value={fromId} onChange={setFromId} />
              <span className="pt-6 text-ink-3" aria-hidden>→</span>
              <PersonPick label="Ke" people={people} value={toId} onChange={setToId} />
            </div>
          )}
          <p className="mt-2 text-[13px] text-ink-3">Transfer antar kalian tidak dihitung sebagai pengeluaran, jadi saldo bersama tetap akurat.</p>
        </Field>
      ) : (
        <Field label={type === 'income' ? 'Sumber' : 'Kategori'} error={err('category')}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {tree.map(({ parent }) => {
              const active = parent.id === categoryId;
              return (
                <button
                  key={parent.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => { setCategoryId(parent.id); setSubId(null); setNecessityTouched(false); }}
                  className={clsx(
                    'flex flex-col items-center gap-1 rounded-2xl border px-1 py-2.5 text-center transition active:scale-95',
                    active ? 'border-ink bg-surface shadow-[0_0_0_1px_var(--ink)]' : 'border-line bg-surface-2 hover:border-ink-3',
                  )}
                >
                  <span className="relative flex size-9 items-center justify-center rounded-xl" aria-hidden>
                    <span className="absolute inset-0 rounded-xl" style={{ background: slotColor(parent.color), opacity: 0.16 }} />
                    <span className="relative text-[19px]">{parent.icon ?? '🏷️'}</span>
                  </span>
                  <span className="w-full truncate text-[12.5px] font-semibold">{parent.name}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setCatEditor({ parent: null })}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-line-2 px-1 py-2.5 text-ink-2 transition hover:border-ink-3 hover:text-ink"
            >
              <Plus className="size-5" />
              <span className="text-[12.5px] font-semibold">Baru</span>
            </button>
          </div>
        </Field>
      )}

      {selected && type === 'expense' && (
        <Field label="Subkategori" optional>
          <div className="flex flex-wrap gap-2">
            {selected.children.map((c) => (
              <Chip key={c.id} active={subId === c.id} onClick={() => { setSubId(subId === c.id ? null : c.id); setNecessityTouched(false); }}>
                {c.name}
              </Chip>
            ))}
            <Chip onClick={() => setCatEditor({ parent: selected.parent })} icon={<Plus className="size-3.5" />}>Tambah</Chip>
          </div>
        </Field>
      )}

      {type === 'expense' && (
        <Field label="Klasifikasi" error={err('necessity')}>
          <div className="grid grid-cols-2 gap-2">
            {(['need', 'want'] as const).map((n) => {
              const active = necessity === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={active}
                  onClick={() => { setNecessity(n); setNecessityTouched(true); }}
                  className={clsx(
                    'flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition active:scale-[0.98]',
                    active ? 'border-transparent text-ink' : 'border-line bg-surface-2 text-ink-2 hover:border-ink-3',
                  )}
                  style={active ? { background: n === 'need' ? 'color-mix(in srgb, var(--need) 14%, var(--surface))' : 'color-mix(in srgb, var(--want) 22%, var(--surface))', boxShadow: `inset 0 0 0 2px var(--${n})` } : undefined}
                >
                  <span className="size-3 rounded-full" style={{ background: `var(--${n})` }} />
                  <span>
                    <span className="block text-[15px] font-bold">{n === 'need' ? 'Kebutuhan' : 'Keinginan'}</span>
                    <span className="block text-[12px] text-ink-2">{n === 'need' ? 'Harus dibayar' : 'Bisa ditunda'}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Field>
      )}

      {type === 'expense' && (
        <Field label="Alasan pengeluaran" htmlFor="tx-reason" optional>
          <TextInput id="tx-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Kenapa perlu? mis. lembur, hujan, ulang tahun" />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Tanggal" htmlFor="tx-date" error={err('date')}>
          <TextInput id="tx-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} max={toDateInput(new Date(Date.now() + 366 * 864e5))} />
        </Field>
        <Field label="Jam" htmlFor="tx-time">
          <TextInput id="tx-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>

      <Field label="Metode pembayaran">
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
          {PAYMENT_METHODS.map((p) => (
            <Chip key={p.value} active={method === p.value} onClick={() => setMethod(p.value)}>{p.label}</Chip>
          ))}
        </div>
      </Field>

      <Field label="Catatan" htmlFor="tx-note" optional>
        <TextArea id="tx-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={type === 'income' ? 'mis. Gaji November' : 'mis. Martabak depan kos'} />
      </Field>

      {type === 'expense' && (
        <Field label="Foto struk" optional hint={!online ? 'Foto struk hanya bisa diunggah saat online.' : undefined}>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { setReceipt(e.target.files?.[0] ?? null); setRemoveReceipt(false); }} />
          {receiptPreview || (editing?.receipt_path && !removeReceipt) ? (
            <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-2.5">
              {receiptPreview ? <img src={receiptPreview} alt="Pratinjau struk" className="size-14 rounded-xl object-cover" /> : <span className="flex size-14 items-center justify-center rounded-xl bg-surface-3"><ImageIcon className="size-6 text-ink-3" /></span>}
              <span className="flex-1 text-[14px] font-medium">{receipt ? receipt.name : 'Struk tersimpan'}</span>
              <button type="button" onClick={() => { setReceipt(null); setRemoveReceipt(true); if (fileRef.current) fileRef.current.value = ''; }} className="rounded-full p-2 text-ink-2 hover:bg-surface-3" aria-label="Hapus foto struk">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <button type="button" disabled={!online} onClick={() => fileRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-2 py-3.5 text-[14px] font-semibold text-ink-2 transition hover:border-ink-3 hover:text-ink disabled:opacity-50">
              <Camera className="size-[18px]" /> Ambil atau pilih foto
            </button>
          )}
        </Field>
      )}

      <div className="sticky bottom-0 -mx-5 border-t border-line bg-surface px-5 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:px-6">
        <Button block size="lg" loading={busy} onClick={submit} disabled={type === 'transfer' && people.length < 2}>
          {editing ? 'Simpan perubahan' : SAVE[type]}
        </Button>
      </div>

      <CategoryEditor
        open={catEditor !== null}
        onClose={() => setCatEditor(null)}
        kind={type === 'income' ? 'income' : 'expense'}
        parent={catEditor?.parent ?? null}
        onSaved={(c) => {
          if (c.parent_id) { setCategoryId(c.parent_id); setSubId(c.id); }
          else { setCategoryId(c.id); setSubId(null); }
          setNecessityTouched(false);
        }}
      />
    </div>
  );
}

function PersonPick({ label, people, value, onChange }: { label: string; people: { id: string; name: string; avatar: string | null; color: number; avatar_path: string | null }[]; value: string | null; onChange: (v: string) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-[12px] font-semibold text-ink-3">{label}</p>
      <div className="space-y-1.5">
        {people.map((p) => (
          <button key={p.id} type="button" onClick={() => onChange(p.id)} aria-pressed={value === p.id}
            className={clsx('flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[14px] font-semibold transition', value === p.id ? 'border-ink bg-surface' : 'border-line bg-surface-2 text-ink-2')}>
            <Avatar person={p} size={26} />
            <span className="truncate">{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
