import { useEffect, useState } from 'react';
import clsx from 'clsx';
import type { Wallet, WalletKind } from '@/lib/types';
import { slotColor } from '@/lib/constants';
import { WALLET_ICONS } from '@/lib/wallets';
import { errorMessage } from '@/lib/errors';
import { saveWallet, toast, useApp } from '@/store/app';
import { useMe } from '@/hooks/useRoom';
import { Sheet } from '@/components/ui/Sheet';
import { Field, TextArea, TextInput } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Toggle } from '@/components/ui/Toggle';

/**
 * Tambah / ubah wallet. Jenis & pemilik hanya bisa dipilih saat membuat wallet
 * (setelah itu terkunci, supaya hak akses tidak berubah diam-diam).
 */
export function WalletForm({
  open, onClose, wallet, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  wallet?: Wallet | null;
  onSaved?: (w: Wallet) => void;
}) {
  const people = useApp((s) => s.people);
  const { person } = useMe();
  const others = people.filter((p) => p.id !== person?.id);
  const [name, setName] = useState('');
  const [owner, setOwner] = useState<string>('me');
  const [icon, setIcon] = useState('💰');
  const [color, setColor] = useState(1);
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(wallet?.name ?? '');
    setOwner(wallet ? (wallet.kind === 'shared' ? 'shared' : wallet.owner_person_id === person?.id ? 'me' : wallet.owner_person_id ?? 'me') : 'me');
    setIcon(wallet?.icon ?? '💰');
    setColor(wallet?.color ?? 1);
    setDescription(wallet?.description ?? '');
    setActive(wallet?.active ?? true);
  }, [open, wallet, person?.id]);

  const kind: WalletKind = owner === 'shared' ? 'shared' : 'personal';

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const saved = await saveWallet({
        id: wallet?.id,
        name: name.trim(),
        icon,
        color,
        description: description.trim() || null,
        active,
        kind,
        owner_person_id: kind === 'personal' ? (owner === 'me' ? person?.id ?? null : owner) : null,
      });
      toast(wallet ? 'Wallet diperbarui' : `Wallet ${saved.name} dibuat`, 'success');
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const ownerOptions = [
    { value: 'me', label: 'Saya' },
    ...others.map((p) => ({ value: p.id, label: p.name })),
    { value: 'shared', label: 'Bersama' },
  ];

  return (
    <Sheet open={open} onClose={onClose} title={wallet ? 'Ubah wallet' : 'Tambah wallet'} labelledBy="wallet-form-title"
      footer={<Button block size="lg" loading={busy} disabled={!name.trim()} onClick={submit}>{wallet ? 'Simpan perubahan' : 'Buat wallet'}</Button>}>
      <div className="space-y-5 pt-1">
        <Field label="Nama wallet" htmlFor="wallet-name">
          <TextInput id="wallet-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="mis. Dana Liburan, Dana Darurat, Cash" autoFocus={!wallet} />
        </Field>

        {wallet ? (
          <div className="rounded-2xl bg-surface-2 px-4 py-3 text-[13.5px] text-ink-2">
            {wallet.kind === 'shared'
              ? 'Wallet bersama: semua orang di ruang bisa melihat, menambah, dan transfer ke wallet ini.'
              : `Wallet pribadi milik ${people.find((p) => p.id === wallet.owner_person_id)?.name ?? '—'}. Orang lain hanya bisa melihat (VIEW ONLY).`}
          </div>
        ) : (
          <>
            <Field label="Pemilik">
              <Segmented value={owner} onChange={setOwner} options={ownerOptions} />
            </Field>
            <Field label="Jenis wallet">
              <Segmented<WalletKind>
                value={kind}
                onChange={(k) => setOwner(k === 'shared' ? 'shared' : 'me')}
                options={[{ value: 'personal', label: 'Pribadi' }, { value: 'shared', label: 'Bersama' }]}
              />
              <p className="mt-2 text-[13px] text-ink-3">
                {kind === 'shared'
                  ? 'Semua orang di ruang bisa menambah uang, mencatat, dan transfer. Setiap transaksi tetap mencatat siapa yang mengisinya.'
                  : 'Hanya pemilik yang bisa menambah, mengubah, dan menghapus transaksi. Orang lain hanya bisa melihat (VIEW ONLY).'}
              </p>
            </Field>
          </>
        )}

        <Field label="Ikon">
          <div className="grid grid-cols-10 gap-1.5">
            {WALLET_ICONS.map((e) => (
              <button key={e} type="button" onClick={() => setIcon(e)} aria-pressed={icon === e}
                className={clsx('flex aspect-square items-center justify-center rounded-xl text-[19px] transition', icon === e ? 'bg-ink/10 ring-2 ring-ink' : 'hover:bg-surface-3')}>
                {e}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Warna">
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5, 6].map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Warna ${c}`} aria-pressed={color === c}
                className={clsx('size-9 rounded-full transition', color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : '')}
                style={{ background: slotColor(c) }} />
            ))}
          </div>
        </Field>
        <Field label="Deskripsi" htmlFor="wallet-desc" optional>
          <TextArea id="wallet-desc" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} placeholder="mis. Target liburan ke Bali akhir tahun" />
        </Field>
        {wallet && (
          <Toggle checked={active} onChange={setActive} label="Wallet aktif" hint="Wallet nonaktif disembunyikan dari pilihan saat mencatat. Transaksi lamanya tetap aman." />
        )}
      </div>
    </Sheet>
  );
}
