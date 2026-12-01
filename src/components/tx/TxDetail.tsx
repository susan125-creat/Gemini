import { useEffect, useState } from 'react';
import { Pencil, Trash2, CloudOff, Lock } from 'lucide-react';
import type { Activity } from '@/lib/types';
import { NECESSITY_LABEL, TX_TYPE_LABEL, paymentLabel } from '@/lib/constants';
import { fmt, fmtDateTime, fmtLongDate } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { closeSheet, deleteTransaction, fetchEntityHistory, openEdit, signedImageUrl, toast, useApp } from '@/store/app';
import { useLookups, useMe } from '@/hooks/useRoom';
import { useWalletScope } from '@/hooks/useWallets';
import { canModifyTx } from '@/lib/wallets';
import { changeLines, describeActivity } from '@/lib/activityText';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { BigMoney } from '@/components/ui/Money';
import { confirmDialog } from '@/components/ui/Confirm';
import { CategoryTile, txIcon, txTitle, walletName } from './TxList';
import { formatRp } from '@/lib/money';

export function TxDetailSheet() {
  const sheet = useApp((s) => s.sheet);
  const detailId = sheet?.kind === 'detail' ? sheet.id : null;
  const tx = useApp((s) => (detailId ? s.transactions.find((t) => t.id === detailId) : undefined));
  const open = sheet?.kind === 'detail';
  return (
    <Sheet open={open} onClose={closeSheet} title="Detail transaksi" labelledBy="txdetail-title">
      {open && tx ? <Detail key={tx.id} id={tx.id} /> : open ? <p className="py-8 text-center text-ink-2">Transaksi ini sudah dihapus.</p> : null}
    </Sheet>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-[13.5px] text-ink-2">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">{children}</dd>
    </div>
  );
}

function Detail({ id }: { id: string }) {
  const t = useApp((s) => s.transactions.find((x) => x.id === id))!;
  const devices = useApp((s) => s.devices);
  const access = useApp((s) => s.walletAccess);
  const { person: me } = useMe();
  const { scope } = useWalletScope();
  const l = useLookups();
  const editable = canModifyTx(t, access, me?.id);
  const [history, setHistory] = useState<Activity[] | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!t._pending) fetchEntityHistory(t.id).then((h) => alive && setHistory(h)).catch(() => alive && setHistory([]));
    else setHistory([]);
    return () => { alive = false; };
  }, [t.id, t.version, t._pending]);

  useEffect(() => {
    let alive = true;
    if (t.receipt_path) signedImageUrl(t.receipt_path).then((u) => alive && setReceiptUrl(u));
    else setReceiptUrl(null);
    return () => { alive = false; };
  }, [t.receipt_path]);

  const cat = t.category_id ? l.categories.get(t.category_id) : undefined;
  const sub = t.subcategory_id ? l.categories.get(t.subcategory_id) : undefined;
  const who = l.people.get(t.person_id);
  const device = devices.find((d) => d.device_id === t.created_by);
  const { icon, color } = txIcon(t, l);

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Hapus transaksi ini?',
      body: <>Transaksi {formatRp(t.amount)} — {txTitle(t, l)} akan dihapus dari saldo dan laporan. Penghapusan tetap tercatat di Activity Log.</>,
      confirmLabel: 'Hapus transaksi',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteTransaction(t.id);
      toast('Transaksi dihapus');
      closeSheet();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-1">
      <div className="flex items-center gap-3">
        <CategoryTile icon={icon} color={color} transfer={t.type === 'transfer'} size={48} />
        <div className="min-w-0">
          <p className="truncate text-[16px] font-bold">{txTitle(t, l, scope)}</p>
          <p className="text-[13px] text-ink-2">{TX_TYPE_LABEL[t.type]}</p>
        </div>
      </div>
      <p className="mt-4 text-[40px] leading-none">
        <BigMoney value={t.type === 'expense' ? -t.amount : t.amount} signed={t.type === 'income'} className={t.type === 'income' ? 'text-pos' : ''} />
      </p>
      {t._pending && (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn">
          <CloudOff className="size-4" /> Belum tersinkron. Akan dikirim otomatis saat online.
        </p>
      )}

      <dl className="mt-4 divide-y divide-line border-y border-line">
        {t.type !== 'transfer' && <Row label="Kategori">{cat ? `${cat.icon ?? ''} ${cat.name}` : '—'}</Row>}
        {t.type === 'expense' && <Row label="Subkategori">{sub?.name ?? '—'}</Row>}
        {t.type === 'expense' && <Row label="Klasifikasi">{t.necessity ? NECESSITY_LABEL[t.necessity] : '—'}</Row>}
        {t.type !== 'transfer' && <Row label={t.type === 'income' ? 'Masuk ke wallet' : 'Dari wallet'}>{l.wallets.get(t.wallet_id)?.icon} {walletName(t.wallet_id, l)}</Row>}
        {t.type === 'transfer' && <Row label="Dari">{l.wallets.get(t.source_wallet_id ?? t.wallet_id)?.icon} {walletName(t.source_wallet_id ?? t.wallet_id, l)}</Row>}
        {t.type === 'transfer' && <Row label="Ke">{l.wallets.get(t.destination_wallet_id ?? '')?.icon} {walletName(t.destination_wallet_id, l)}</Row>}
        {t.type === 'transfer' && t.transfer_id && <Row label="ID transfer"><span className="font-mono text-[12px] font-medium text-ink-2">{t.transfer_id.slice(0, 8).toUpperCase()}</span></Row>}
        {t.type === 'expense' && <Row label="Alasan">{t.reason ?? '—'}</Row>}
        <Row label="Tanggal">{fmtLongDate(t.occurred_at)}</Row>
        <Row label="Jam">{fmt(t.occurred_at, 'HH.mm')}</Row>
        <Row label="Metode pembayaran">{paymentLabel(t.payment_method)}</Row>
        <Row label="Catatan"><span className="whitespace-pre-wrap">{t.note ?? '—'}</span></Row>
        <Row label="Dicatat oleh">{who?.name ?? '—'}{device ? <span className="block text-[12px] font-medium text-ink-3">{device.device_name}</span> : null}</Row>
        <Row label="Dicatat pada">{fmtDateTime(t.created_at)}</Row>
      </dl>

      {t.receipt_path && (
        <div className="mt-5">
          <p className="mb-2 text-[13px] font-semibold text-ink-2">Foto struk</p>
          {receiptUrl ? (
            <a href={receiptUrl} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-2xl border border-line">
              <img src={receiptUrl} alt="Foto struk" className="max-h-80 w-full object-contain" loading="lazy" />
            </a>
          ) : <div className="h-32 animate-pulse rounded-2xl bg-surface-3" />}
        </div>
      )}

      <div className="mt-6">
        <p className="mb-2 text-[13px] font-semibold text-ink-2">Riwayat perubahan</p>
        {history === null ? (
          <div className="h-12 animate-pulse rounded-2xl bg-surface-3" />
        ) : history.length === 0 ? (
          <p className="text-[13.5px] text-ink-3">{t._pending ? 'Riwayat muncul setelah tersinkron.' : 'Belum ada riwayat.'}</p>
        ) : (
          <ol className="relative space-y-3 border-l border-line pl-4">
            {history.map((h) => {
              const d = describeActivity(h, l);
              const lines = h.action === 'transaction.updated' ? changeLines(h, l) : [];
              return (
                <li key={h.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-ink-3" />
                  <p className="text-[13.5px] font-medium">{d.text}</p>
                  {lines.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-[12.5px] text-ink-2">
                      {lines.map((x) => <li key={x.field}>{x.label}: <span className="line-through opacity-70">{x.from}</span> → <span className="font-semibold text-ink">{x.to}</span></li>)}
                    </ul>
                  )}
                  <p className="mt-0.5 text-[12px] text-ink-3">{fmtDateTime(h.created_at)}</p>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {editable ? (
        <div className="sticky bottom-0 -mx-5 mt-6 flex gap-2 border-t border-line bg-surface px-5 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:px-6">
          <Button variant="danger" onClick={remove} loading={busy} icon={<Trash2 className="size-4" />}>Hapus</Button>
          <Button className="flex-1" onClick={() => openEdit(t.id)} icon={<Pencil className="size-4" />}>Ubah transaksi</Button>
        </div>
      ) : (
        <p className="mt-6 flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-3 text-[13.5px] text-ink-2">
          <Lock className="size-4 shrink-0" />
          {l.wallets.get(t.wallet_id)?.kind === 'shared'
            ? 'Di wallet bersama, transaksi hanya bisa diubah oleh orang yang mencatatnya.'
            : 'VIEW ONLY — transaksi ini ada di wallet milik orang lain.'}
        </p>
      )}
    </div>
  );
}
