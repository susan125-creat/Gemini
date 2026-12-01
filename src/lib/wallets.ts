/**
 * Wallet: saldo per wallet, cakupan (scope) data, dan hak akses.
 *
 * Aturan perhitungan:
 *  - Pendapatan menambah saldo wallet tujuan (wallet_id).
 *  - Pengeluaran mengurangi saldo wallet sumber (wallet_id).
 *  - Transfer mengurangi wallet sumber dan menambah wallet tujuan. Transfer
 *    BUKAN pendapatan/pengeluaran, jadi tidak pernah masuk laporan sebagai
 *    pemasukan baru (tidak double count).
 *
 * Hak akses di sini hanya untuk tampilan (menyembunyikan tombol). Penegakan
 * sesungguhnya ada di database (RLS + trigger).
 */
import type { Person, Transaction, Wallet, WalletAccess, WalletRole } from './types';

/** Kumpulan wallet yang sedang dilihat. */
export type WalletScope = ReadonlySet<string>;

/** Transaksi yang menyentuh wallet dalam scope (sumber atau tujuan). */
export function inScope(t: Transaction, scope: WalletScope): boolean {
  return scope.has(t.wallet_id) || (t.type === 'transfer' && !!t.destination_wallet_id && scope.has(t.destination_wallet_id));
}

export function scopeTxs(txs: Transaction[], scope: WalletScope): Transaction[] {
  return txs.filter((t) => inScope(t, scope));
}

/**
 * Pengaruh satu transaksi terhadap saldo scope.
 * Transfer antar dua wallet yang sama-sama ada di scope = 0.
 */
export function signedAmount(t: Transaction, scope: WalletScope | null): number {
  if (t.deleted_at) return 0;
  if (t.type === 'income') return !scope || scope.has(t.wallet_id) ? t.amount : 0;
  if (t.type === 'expense') return !scope || scope.has(t.wallet_id) ? -t.amount : 0;
  if (!scope) return 0;
  let v = 0;
  if (t.destination_wallet_id && scope.has(t.destination_wallet_id)) v += t.amount;
  if (scope.has(t.source_wallet_id ?? t.wallet_id)) v -= t.amount;
  return v;
}

/** Arah transfer relatif terhadap scope: masuk, keluar, atau internal (dua-duanya di scope). */
export function transferDirection(t: Transaction, scope: WalletScope | null): 'in' | 'out' | 'internal' {
  if (!scope) return 'internal';
  const src = scope.has(t.source_wallet_id ?? t.wallet_id);
  const dst = !!t.destination_wallet_id && scope.has(t.destination_wallet_id);
  if (src && dst) return 'internal';
  return dst ? 'in' : 'out';
}

export interface WalletBalance {
  wallet: Wallet;
  income: number;
  expense: number;
  transferIn: number;
  transferOut: number;
  balance: number;
}

export function walletBalances(txs: Transaction[], wallets: Wallet[]): Map<string, WalletBalance> {
  const map = new Map<string, WalletBalance>();
  for (const w of wallets) map.set(w.id, { wallet: w, income: 0, expense: 0, transferIn: 0, transferOut: 0, balance: 0 });
  for (const t of txs) {
    if (t.deleted_at) continue;
    if (t.type === 'income') {
      const r = map.get(t.wallet_id);
      if (r) r.income += t.amount;
    } else if (t.type === 'expense') {
      const r = map.get(t.wallet_id);
      if (r) r.expense += t.amount;
    } else {
      const from = map.get(t.source_wallet_id ?? t.wallet_id);
      const to = t.destination_wallet_id ? map.get(t.destination_wallet_id) : undefined;
      if (from) from.transferOut += t.amount;
      if (to) to.transferIn += t.amount;
    }
  }
  for (const r of map.values()) r.balance = r.income - r.expense + r.transferIn - r.transferOut;
  return map;
}

// ---------------------------------------------------------------------------
// Hak akses
// ---------------------------------------------------------------------------

export function roleOf(walletId: string | null | undefined, access: WalletAccess[], personId: string | null | undefined): WalletRole | null {
  if (!walletId || !personId) return null;
  return access.find((a) => a.wallet_id === walletId && a.person_id === personId)?.role ?? null;
}

export const canWriteRole = (r: WalletRole | null) => r === 'owner' || r === 'shared';

/** Boleh ubah/hapus transaksi? Owner: semua. Shared: hanya yang dicatat sendiri. */
export function canModifyTx(t: Transaction, access: WalletAccess[], personId: string | null | undefined): boolean {
  const r = roleOf(t.wallet_id, access, personId);
  if (r === 'owner') return true;
  return r === 'shared' && t.person_id === personId;
}

export const ROLE_LABEL: Record<WalletRole, string> = { owner: 'Pemilik', shared: 'Bersama', viewer: 'VIEW ONLY' };

// ---------------------------------------------------------------------------
// Pengelompokan untuk switcher & ringkasan
// ---------------------------------------------------------------------------

export type WalletGroupKey = 'mine' | 'partner' | 'shared';

export interface WalletGroup {
  key: WalletGroupKey;
  label: string;
  wallets: Wallet[];
}

export function walletGroup(w: Wallet, myPersonId: string | null | undefined): WalletGroupKey {
  if (w.kind === 'shared') return 'shared';
  return w.owner_person_id === myPersonId ? 'mine' : 'partner';
}

export function sortWallets(ws: Wallet[]): Wallet[] {
  return [...ws].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name));
}

/** Wallet yang boleh dilihat orang ini, dikelompokkan: Saya, Pasangan, Bersama. */
export function groupWallets(wallets: Wallet[], access: WalletAccess[], myPersonId: string | null | undefined, people: Person[]): WalletGroup[] {
  const visible = sortWallets(wallets.filter((w) => roleOf(w.id, access, myPersonId)));
  const others = people.filter((p) => p.id !== myPersonId);
  const partnerLabel = others.length === 1 ? `Wallet ${others[0].name}` : 'Wallet pasangan';
  const groups: WalletGroup[] = [
    { key: 'mine', label: 'Wallet saya', wallets: visible.filter((w) => walletGroup(w, myPersonId) === 'mine') },
    { key: 'partner', label: partnerLabel, wallets: visible.filter((w) => walletGroup(w, myPersonId) === 'partner') },
    { key: 'shared', label: 'Wallet bersama', wallets: visible.filter((w) => walletGroup(w, myPersonId) === 'shared') },
  ];
  return groups.filter((g) => g.wallets.length > 0);
}

export const WALLET_ICONS = ['💰', '💜', '🏦', '✈️', '🚗', '🏠', '🧳', '💍', '🏪', '💵', '📱', '💳', '🎓', '🎁', '🐷', '🌱', '👶', '🏍️', '💼', '🛒'];
