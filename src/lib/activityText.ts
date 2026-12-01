/** Mengubah baris activity_log menjadi kalimat yang mudah dibaca. */
import type { Activity, Category, Person, Wallet } from './types';
import { formatRp } from './money';
import { NECESSITY_LABEL, paymentLabel } from './constants';
import { fmtDateTime } from './dates';
import type { PaymentMethod } from './types';

export interface Lookups {
  categories: Map<string, Category>;
  people: Map<string, Person>;
  wallets?: Map<string, Wallet>;
}

type Snap = Record<string, unknown> | null;

const TYPE_WORD: Record<string, string> = { income: 'pendapatan', expense: 'pengeluaran', transfer: 'transfer' };

const wName = (id: unknown, l: Lookups) => (id ? l.wallets?.get(String(id))?.name : undefined);

function txLabel(s: Snap, l: Lookups): string {
  if (!s) return 'transaksi';
  if (s.type === 'transfer') {
    const to = wName(s.destination_wallet_id, l) ?? l.people.get(String(s.to_person_id))?.name;
    return to ? `transfer ke ${to}` : 'transfer';
  }
  const sub = s.subcategory_id ? l.categories.get(String(s.subcategory_id))?.name : undefined;
  const cat = s.category_id ? l.categories.get(String(s.category_id))?.name : undefined;
  return sub ?? cat ?? TYPE_WORD[String(s.type)] ?? 'transaksi';
}

const FIELD_LABEL: Record<string, string> = {
  amount: 'Nominal',
  category_id: 'Kategori',
  subcategory_id: 'Subkategori',
  necessity: 'Klasifikasi',
  reason: 'Alasan',
  note: 'Catatan',
  payment_method: 'Metode',
  occurred_at: 'Waktu',
  type: 'Jenis',
  from_person_id: 'Dari',
  to_person_id: 'Ke',
  wallet_id: 'Wallet',
  destination_wallet_id: 'Ke wallet',
  receipt_path: 'Foto struk',
  description: 'Deskripsi',
  name: 'Nama',
  frequency: 'Frekuensi',
  next_due: 'Jatuh tempo',
  active: 'Status',
  auto_post: 'Catat otomatis',
  archived: 'Arsip',
  icon: 'Ikon',
  color: 'Warna',
  default_necessity: 'Klasifikasi bawaan',
  start_date: 'Mulai',
};

export function formatFieldValue(field: string, value: unknown, l: Lookups): string {
  if (value === null || value === undefined || value === '') return '—';
  switch (field) {
    case 'amount':
      return formatRp(Number(value));
    case 'category_id':
    case 'subcategory_id':
      return l.categories.get(String(value))?.name ?? '—';
    case 'from_person_id':
    case 'to_person_id':
      return l.people.get(String(value))?.name ?? '—';
    case 'wallet_id':
    case 'destination_wallet_id':
      return wName(value, l) ?? '—';
    case 'necessity':
    case 'default_necessity':
      return NECESSITY_LABEL[value as 'need' | 'want'] ?? String(value);
    case 'payment_method':
      return paymentLabel(value as PaymentMethod);
    case 'occurred_at':
      return fmtDateTime(String(value));
    case 'receipt_path':
      return value ? 'Ada' : '—';
    case 'type':
      return TYPE_WORD[String(value)] ?? String(value);
    case 'active':
    case 'auto_post':
    case 'archived':
      return value ? 'Ya' : 'Tidak';
    default:
      return String(value);
  }
}

export interface ChangeLine {
  field: string;
  label: string;
  from: string;
  to: string;
}

export function changeLines(a: Activity, l: Lookups): ChangeLine[] {
  const changed = (a.meta?.changed ?? {}) as Record<string, [unknown, unknown]>;
  return Object.entries(changed)
    .filter(([k]) => FIELD_LABEL[k] && k !== 'person_id')
    .map(([k, [from, to]]) => ({
      field: k,
      label: FIELD_LABEL[k],
      from: formatFieldValue(k, from, l),
      to: formatFieldValue(k, to, l),
    }));
}

export interface Described {
  icon: string;
  text: string;
  /** Kategori aktivitas untuk filter */
  group: 'transaction' | 'budget' | 'device' | 'room' | 'other';
}

export function describeActivity(a: Activity, l: Lookups): Described {
  const who = a.actor_name ?? 'Seseorang';
  const after = a.after as Snap;
  const before = a.before as Snap;
  switch (a.action) {
    case 'transaction.created': {
      const t = String(after?.type);
      const icon = t === 'income' ? '💰' : t === 'transfer' ? '🔁' : '💸';
      if (t === 'transfer') {
        const from = wName(after?.wallet_id, l);
        const to = wName(after?.destination_wallet_id, l) ?? l.people.get(String(after?.to_person_id))?.name ?? '?';
        return { icon, group: 'transaction', text: `${who} mentransfer ${formatRp(Number(after?.amount))}${from ? ` dari ${from}` : ''} ke ${to}.` };
      }
      const w = wName(after?.wallet_id, l);
      return { icon, group: 'transaction', text: `${who} menambahkan ${TYPE_WORD[t]} ${formatRp(Number(after?.amount))} — ${txLabel(after, l)}${w ? ` (${w})` : ''}.` };
    }
    case 'transaction.updated': {
      const lines = changeLines(a, l);
      const amt = lines.find((x) => x.field === 'amount');
      const label = txLabel(after, l);
      if (amt && lines.length === 1) return { icon: '✏️', group: 'transaction', text: `${who} mengubah ${label} ${amt.from} → ${amt.to}.` };
      return { icon: '✏️', group: 'transaction', text: `${who} mengubah ${label}${lines.length ? ` (${lines.map((x) => x.label.toLowerCase()).join(', ')})` : ''}.` };
    }
    case 'transaction.deleted':
      return { icon: '🗑️', group: 'transaction', text: `${who} menghapus ${TYPE_WORD[String(before?.type)] ?? 'transaksi'} ${formatRp(Number(before?.amount))} — ${txLabel(before, l)}.` };
    case 'transaction.restored':
      return { icon: '↩️', group: 'transaction', text: `${who} memulihkan ${txLabel(after, l)} ${formatRp(Number(after?.amount))}.` };
    case 'budget.created':
    case 'budget.updated':
    case 'budget.deleted': {
      const s = (after ?? before) as Snap;
      const cat = s?.category_id ? l.categories.get(String(s.category_id))?.name : 'Total pengeluaran';
      const verb = a.action === 'budget.created' ? 'membuat' : a.action === 'budget.updated' ? 'mengubah' : 'menghapus';
      const amount = a.action === 'budget.updated'
        ? `${formatRp(Number(before?.amount))} → ${formatRp(Number(after?.amount))}`
        : formatRp(Number(s?.amount));
      return { icon: '🎯', group: 'budget', text: `${who} ${verb} budget ${cat ?? ''} ${amount}.` };
    }
    case 'recurring.created':
    case 'recurring.updated':
    case 'recurring.deleted': {
      const s = (after ?? before) as Snap;
      const verb = a.action === 'recurring.created' ? 'menambahkan' : a.action === 'recurring.updated' ? 'mengubah' : 'menghapus';
      return { icon: '📅', group: 'budget', text: `${who} ${verb} tagihan rutin ${String(s?.name ?? '')}.` };
    }
    case 'wallet.created':
      return { icon: '👛', group: 'other', text: `${who} membuat wallet ${String(after?.name ?? '')}.` };
    case 'wallet.updated':
      return { icon: '👛', group: 'other', text: `${who} ${after?.active === false && before?.active !== false ? 'menonaktifkan' : 'mengubah'} wallet ${String(after?.name ?? '')}.` };
    case 'wallet.access_changed':
      return { icon: '🔒', group: 'other', text: `${who} ${after?.visible ? 'mengizinkan' : 'menyembunyikan'} wallet ${String(after?.name ?? '')} ${after?.visible ? 'dilihat oleh' : 'dari'} ${String(after?.person ?? '')}.` };
    case 'category.created':
      return { icon: '🏷️', group: 'other', text: `${who} membuat kategori ${String(after?.name ?? '')}.` };
    case 'category.updated':
      return { icon: '🏷️', group: 'other', text: `${who} ${after?.archived && !before?.archived ? 'mengarsipkan' : 'mengubah'} kategori ${String(after?.name ?? '')}.` };
    case 'device.joined':
      return { icon: '📱', group: 'device', text: `${who} bergabung dengan perangkat ${String(after?.device_name ?? '')}.` };
    case 'device.left':
      return { icon: '👋', group: 'device', text: `${who} keluar dari ruang (${String(before?.device_name ?? '')}).` };
    case 'device.revoked':
      return { icon: '⛔️', group: 'device', text: `${who} mencabut akses perangkat ${String(before?.device_name ?? '')}.` };
    case 'device.renamed':
      return { icon: '📝', group: 'device', text: `${who} mengganti nama perangkat ${String(before?.device_name ?? '')} → ${String(after?.device_name ?? '')}.` };
    case 'device.role_changed':
      return { icon: '🛡️', group: 'device', text: `${who} menjadikan ${String(after?.device_name ?? '')} ${after?.role === 'admin' ? 'admin' : 'anggota'}.` };
    case 'room.created':
      return { icon: '✨', group: 'room', text: `${who} membuat ruang ${String(after?.name ?? '')}.` };
    case 'room.code_rotated':
      return { icon: '🔑', group: 'room', text: `${who} membuat kode akses baru.` };
    case 'data.restored': {
      const m = a.meta ?? {};
      return { icon: '🗂️', group: 'room', text: `${who} memulihkan data dari backup (${Number(m.transactions ?? 0)} transaksi baru).` };
    }
    default:
      return { icon: '•', group: 'other', text: `${who}: ${a.action}` };
  }
}
