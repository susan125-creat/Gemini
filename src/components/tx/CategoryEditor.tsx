import { useEffect, useState } from 'react';
import clsx from 'clsx';
import type { Category, CategoryKind, Necessity } from '@/lib/types';
import { CATEGORY_EMOJIS, slotColor } from '@/lib/constants';
import { saveCategory, toast } from '@/store/app';
import { errorMessage } from '@/lib/errors';
import { Sheet } from '@/components/ui/Sheet';
import { Field, TextInput } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';

/** Buat / ubah kategori atau subkategori custom. */
export function CategoryEditor({
  open, onClose, kind, parent, category, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  kind: CategoryKind;
  parent?: Category | null;
  category?: Category | null;
  onSaved?: (c: Category) => void;
}) {
  const isSub = Boolean(parent ?? category?.parent_id);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🏷️');
  const [color, setColor] = useState(5);
  const [necessity, setNecessity] = useState<Necessity | 'none'>('none');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? '');
    setIcon(category?.icon ?? (kind === 'income' ? '💰' : '🏷️'));
    setColor(category?.color ?? 5);
    setNecessity(category?.default_necessity ?? parent?.default_necessity ?? 'none');
  }, [open, category, kind, parent]);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const saved = await saveCategory({
        id: category?.id,
        kind,
        parent_id: category ? category.parent_id : parent?.id ?? null,
        name: name.trim(),
        icon: isSub ? null : icon,
        color: isSub ? null : color,
        default_necessity: kind === 'expense' && necessity !== 'none' ? necessity : null,
        sort_order: category?.sort_order ?? 100,
        archived: category?.archived ?? false,
      });
      toast(category ? 'Kategori diperbarui' : 'Kategori dibuat', 'success');
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const title = category ? 'Ubah kategori' : isSub ? `Subkategori baru di ${parent?.name}` : kind === 'income' ? 'Sumber pendapatan baru' : 'Kategori baru';

  return (
    <Sheet open={open} onClose={onClose} title={title} labelledBy="cat-editor-title"
      footer={<Button block size="lg" loading={busy} disabled={!name.trim()} onClick={submit}>{category ? 'Simpan perubahan' : 'Buat kategori'}</Button>}>
      <div className="space-y-5 pt-1">
        <Field label="Nama" htmlFor="cat-name">
          <TextInput id="cat-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={isSub ? 'mis. Kopi' : 'mis. Anak, Hewan peliharaan'} autoFocus />
        </Field>
        {!isSub && (
          <>
            <Field label="Ikon">
              <div className="grid grid-cols-8 gap-1.5">
                {CATEGORY_EMOJIS.map((e) => (
                  <button key={e} type="button" onClick={() => setIcon(e)} aria-pressed={icon === e}
                    className={clsx('flex aspect-square items-center justify-center rounded-xl text-[20px] transition', icon === e ? 'bg-ink/10 ring-2 ring-ink' : 'hover:bg-surface-3')}>
                    {e}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Warna di grafik">
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5, 6].map((c) => (
                  <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Warna ${c}`} aria-pressed={color === c}
                    className={clsx('size-9 rounded-full transition', color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : '')}
                    style={{ background: slotColor(c) }} />
                ))}
              </div>
            </Field>
          </>
        )}
        {kind === 'expense' && (
          <Field label="Klasifikasi bawaan" hint="Dipilih otomatis saat mencatat, tetap bisa diubah.">
            <Segmented
              value={necessity}
              onChange={setNecessity}
              options={[{ value: 'none', label: 'Tanya' }, { value: 'need', label: 'Kebutuhan' }, { value: 'want', label: 'Keinginan' }]}
            />
          </Field>
        )}
      </div>
    </Sheet>
  );
}
