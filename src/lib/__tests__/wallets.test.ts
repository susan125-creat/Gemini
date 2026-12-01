import { describe, expect, it } from 'vitest';
import { balance, budgetUsage, summarize, timeSeries } from '../analytics';
import {
  canModifyTx, groupWallets, roleOf, scopeTxs, signedAmount, transferDirection, walletBalances,
} from '../wallets';
import type { Budget, Category, Person, Transaction, Wallet, WalletAccess } from '../types';

const room = 'r1';
const people: Person[] = [
  { id: 'ikhsan', room_id: room, name: 'Ikhsan', avatar: null, avatar_path: null, color: 1, created_at: '' },
  { id: 'pasangan', room_id: room, name: 'Pasangan', avatar: null, avatar_path: null, color: 2, created_at: '' },
];
const wallet = (id: string, name: string, kind: 'personal' | 'shared', owner: string | null, i: number): Wallet => ({
  id, room_id: room, name, icon: '💰', color: 1, kind, owner_person_id: owner, description: null, active: true,
  sort_order: i, created_by: null, created_at: `2026-11-0${i + 1}`, updated_at: '',
});
const wallets: Wallet[] = [
  wallet('wi', 'Uang Ikhsan', 'personal', 'ikhsan', 0),
  wallet('wp', 'Uang Pasangan', 'personal', 'pasangan', 1),
  wallet('wt', 'Tabungan Kita', 'shared', null, 2),
];
const access: WalletAccess[] = [
  { wallet_id: 'wi', room_id: room, person_id: 'ikhsan', role: 'owner', created_at: '' },
  { wallet_id: 'wi', room_id: room, person_id: 'pasangan', role: 'viewer', created_at: '' },
  { wallet_id: 'wp', room_id: room, person_id: 'pasangan', role: 'owner', created_at: '' },
  { wallet_id: 'wp', room_id: room, person_id: 'ikhsan', role: 'viewer', created_at: '' },
  { wallet_id: 'wt', room_id: room, person_id: 'ikhsan', role: 'shared', created_at: '' },
  { wallet_id: 'wt', room_id: room, person_id: 'pasangan', role: 'shared', created_at: '' },
];
const categories: Category[] = [
  { id: 'gaji', room_id: room, kind: 'income', parent_id: null, name: 'Gaji', icon: '💼', color: 1, default_necessity: null, sort_order: 0, archived: false, is_default: true, created_at: '' },
  { id: 'jajan', room_id: room, kind: 'expense', parent_id: null, name: 'Jajan', icon: '🍜', color: 2, default_necessity: 'want', sort_order: 0, archived: false, is_default: true, created_at: '' },
];

let n = 0;
function tx(p: Partial<Transaction>): Transaction {
  n++;
  return {
    id: `t${n}`, room_id: room, type: 'expense', amount: 0, category_id: null, subcategory_id: null, necessity: null,
    reason: null, note: null, payment_method: 'cash', occurred_at: new Date(2026, 10, 10 + (n % 10), 10).toISOString(), person_id: 'ikhsan',
    wallet_id: 'wi', source_wallet_id: null, destination_wallet_id: null, transfer_id: null,
    from_person_id: null, to_person_id: null, receipt_path: null, recurring_id: null, recurring_due: null,
    created_by: 'd1', updated_by: null, created_at: '', updated_at: '', deleted_at: null, deleted_by: null, version: 1, ...p,
  };
}
const transfer = (from: string, to: string, amount: number, person = 'ikhsan') =>
  tx({ type: 'transfer', amount, wallet_id: from, source_wallet_id: from, destination_wallet_id: to, transfer_id: `tr${n + 1}`, person_id: person });

// Skenario dari revisi: saldo awal Ikhsan 1.841.500, Pasangan 1.250.000
const data: Transaction[] = [
  tx({ type: 'income', amount: 1_841_500, category_id: 'gaji', wallet_id: 'wi' }),
  tx({ type: 'income', amount: 1_250_000, category_id: 'gaji', wallet_id: 'wp', person_id: 'pasangan' }),
  tx({ type: 'income', amount: 2_000_000, category_id: 'gaji', wallet_id: 'wi' }),
  tx({ type: 'expense', amount: 20_000, category_id: 'jajan', necessity: 'want', wallet_id: 'wi' }),
  transfer('wi', 'wt', 500_000),
  transfer('wp', 'wt', 300_000, 'pasangan'),
  transfer('wt', 'wi', 200_000),
];

describe('multi-wallet', () => {
  const b = walletBalances(data, wallets);

  it('pendapatan & pengeluaran hanya mengubah wallet-nya sendiri', () => {
    expect(b.get('wi')!.balance).toBe(1_841_500 + 2_000_000 - 20_000 - 500_000 + 200_000);
    expect(b.get('wp')!.balance).toBe(1_250_000 - 300_000);
  });

  it('transfer memindahkan uang antar wallet: Tabungan = 500.000 + 300.000 − 200.000', () => {
    expect(b.get('wt')!.balance).toBe(600_000);
    expect(b.get('wt')!.transferIn).toBe(800_000);
  });

  it('total aset tidak berubah oleh transfer (tidak double count)', () => {
    const totalWallets = [...b.values()].reduce((s, x) => s + x.balance, 0);
    expect(totalWallets).toBe(1_841_500 + 1_250_000 + 2_000_000 - 20_000);
    expect(totalWallets).toBe(balance(data));
  });

  it('laporan: transfer bukan pendapatan/pengeluaran', () => {
    const s = summarize(scopeTxs(data, new Set(['wt'])), categories, { start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) });
    expect(s.income).toBe(0);
    expect(s.expense).toBe(0);
    const all = summarize(data, categories, { start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) });
    expect(all.income).toBe(1_841_500 + 1_250_000 + 2_000_000);
  });

  it('saldo per scope memperhitungkan transfer masuk/keluar', () => {
    expect(balance(data, undefined, new Set(['wi']))).toBe(b.get('wi')!.balance);
    expect(balance(data, undefined, new Set(['wt']))).toBe(600_000);
    // Transfer antar dua wallet dalam scope yang sama saling meniadakan
    expect(balance(data, undefined, new Set(['wi', 'wt']))).toBe(b.get('wi')!.balance + 600_000);
    const s = timeSeries(data, 'month', 2, new Date(2026, 10, 28), new Set(['wt']));
    expect(s[s.length - 1].balanceEnd).toBe(600_000);
  });

  it('arah transfer relatif terhadap wallet yang dilihat', () => {
    const t = data[4];
    expect(transferDirection(t, new Set(['wi']))).toBe('out');
    expect(transferDirection(t, new Set(['wt']))).toBe('in');
    expect(transferDirection(t, new Set(['wi', 'wt']))).toBe('internal');
    expect(signedAmount(t, new Set(['wi']))).toBe(-500_000);
    expect(signedAmount(t, new Set(['wt']))).toBe(500_000);
  });

  it('permission: VIEW ONLY & shared hanya ubah catatan sendiri', () => {
    expect(roleOf('wp', access, 'ikhsan')).toBe('viewer');
    expect(canModifyTx(data[1], access, 'ikhsan')).toBe(false);
    expect(canModifyTx(data[1], access, 'pasangan')).toBe(true);
    const shared = tx({ type: 'expense', amount: 50_000, category_id: 'jajan', necessity: 'want', wallet_id: 'wt', person_id: 'pasangan' });
    expect(canModifyTx(shared, access, 'pasangan')).toBe(true);
    expect(canModifyTx(shared, access, 'ikhsan')).toBe(false);
  });

  it('budget per wallet tidak tercampur', () => {
    const budgets: Budget[] = [
      { id: 'b1', room_id: room, wallet_id: 'wi', category_id: 'jajan', amount: 100_000, created_by: null, created_at: '', updated_at: '' },
      { id: 'b2', room_id: room, wallet_id: 'wp', category_id: 'jajan', amount: 100_000, created_by: null, created_at: '', updated_at: '' },
    ];
    const u = budgetUsage(budgets, data, categories, { start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) });
    expect(u.find((x) => x.budget.id === 'b1')!.spent).toBe(20_000);
    expect(u.find((x) => x.budget.id === 'b2')!.spent).toBe(0);
  });

  it('pengelompokan switcher: saya / pasangan / bersama', () => {
    const g = groupWallets(wallets, access, 'ikhsan', people);
    expect(g.map((x) => x.key)).toEqual(['mine', 'partner', 'shared']);
    expect(g[1].label).toBe('Wallet Pasangan');
    const hidden = access.filter((a) => !(a.wallet_id === 'wp' && a.person_id === 'ikhsan'));
    expect(groupWallets(wallets, hidden, 'ikhsan', people).map((x) => x.key)).toEqual(['mine', 'shared']);
  });
});
