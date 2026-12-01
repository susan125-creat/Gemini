import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Camera, ImageIcon, Plus, X } from 'lucide-react';
import type { Category, Necessity, PaymentMethod, Transaction, TxDraft, TxType } from '@/lib/types';
import { PAYMENT_METHODS, slotColor } from '@/lib/constants';
import { combineDateTime, toDateInput, toTimeInput } from '@/lib/dates';
import { formatRp, isValidAmount } from '@/lib/money';
import { errorMessage } from '@/lib/errors';
import { addTransaction, closeSheet, toast, updateTransaction, useApp } from '@/store/app';
import { useCategoryTree } from '@/hooks/useRoom';
import { useWallets, useWalletScope } from '@/hooks/useWallets';
import { Sheet } from '@/components/ui/Sheet';
import { AmountInput } from '@/components/ui/AmountInput';
import { Segmented } from '@/components/ui/Segmented';
import { Chip } from '@/components/ui/Chip';
import { Field, TextArea, TextInput } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { WalletSelect } from '@/components/wallet/WalletUI';
import { CategoryEditor } from './CategoryEditor';

const TITLES: Record<TxType, string> = { expense: 'Catat pengeluaran', income: 'Catat pendapatan', transfer: 'Transfer antar-wallet' };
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
  const online = useApp((s) => s.online);
  const allWallets = useApp((s) => s.wallets);
  const w = useWallets();
  const { defaultWallet } = useWalletScope();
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
  // Wallet: default = wallet aktif (jika bisa diisi), tetap bisa diganti
  const [walletId, setWalletId] = useState<string | null>(editing?.wallet_id ?? defaultWallet?.id ?? null);
  const pickDest = (src: string | null) => {
    const options = w.visible.filter((x) => x.active && x.id !== src);
    return (options.find((x) => x.kind === 'shared') ?? options[0])?.id ?? null;
  };
  const [destId, setDestId] = useState<string | null>(editing?.destination_wallet_id ?? pickDest(editing?.wallet_id ?? defaultWallet?.id ?? null));
  // Saat mengubah transaksi di wallet nonaktif, wallet itu tetap muncul di pilihan
  const sourceOptions = useMemo(() => {
    const list = [...w.writable];
    const cur = editing ? allWallets.find((x) => x.id === editing.wallet_id) : undefined;
    if (cur && !list.some((x) => x.id === cur.id)) list.push(cur);
    return list;
  }, [w.writable, allWallets, editing]);
  const destOptions = useMemo(() => {
    const list = w.visible.filter((x) => x.active);
    const cur = editing?.destination_wallet_id ? allWallets.find((x) => x.id === editing.destination_wallet_id) : undefined;
    if (cur && !list.some((x) => x.id === cur.id)) list.push(cur);
    return list;
  }, [w.visible, allWallets, editing]);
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
    if (!walletId) e.wallet = 'Pilih wallet.';
    if (type === 'transfer') {
      if (!walletId || !destId) e.transfer = 'Pilih wallet asal dan tujuan.';
      else if (walletId === destId) e.transfer = 'Wallet asal dan tujuan harus berbeda.';
    }
    if (!date) e.date = 'Isi tanggal.';
    return e;
  }, [amount, type, categoryId, necessity, walletId, destId, date]);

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
      wallet_id: walletId!,
      destination_wallet_id: type === 'transfer' ? destId : null,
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

      {sourceOptions.length === 0 ? (
        <p className="rounded-2xl bg-surface-2 p-4 text-[14px] text-ink-2">Belum ada wallet yang bisa kamu isi. Buat wallet baru dari menu pemilih wallet.</p>
      ) : type === 'transfer' ? (
        <Field label="Pindahkan uang" error={err('transfer')}>
          <div className="space-y-2">
            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-ink-3">Dari wallet</p>
              <WalletSelect id="tx-wallet-from" value={walletId} wallets={sourceOptions}
                onChange={(v) => { setWalletId(v); if (v === destId) setDestId(pickDest(v)); }} />
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-ink-3">Ke wallet</p>
              <WalletSelect id="tx-wallet-to" value={destId} wallets={destOptions} exclude={walletId} onChange={setDestId} />
            </div>
          </div>
          <p className="mt-2 text-[13px] text-ink-3">Transfer hanya memindahkan uang: saldo wallet asal berkurang, wallet tujuan bertambah. Tidak dihitung sebagai pendapatan atau pengeluaran.</p>
        </Field>
      ) : (
        <Field label={type === 'income' ? 'Masuk ke wallet' : 'Ambil dari wallet'} htmlFor="tx-wallet" error={err('wallet')}>
          <WalletSelect id="tx-wallet" value={walletId} wallets={sourceOptions} onChange={setWalletId} />
        </Field>
      )}

      {type !== 'transfer' && (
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
        <Button block size="lg" loading={busy} onClick={submit} disabled={sourceOptions.length === 0 || (type === 'transfer' && destOptions.length < 2)}>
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

