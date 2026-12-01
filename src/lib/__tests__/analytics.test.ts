import { describe, expect, it } from 'vitest';
import {
  balance, bocorHalus, budgetUsage, categoryBreakdown, compareSummaries, monthInsights,
  personBalances, searchTransactions, summarize, timeSeries, totals,
} from '../analytics';
import type { Budget, Category, Person, Transaction } from '../types';

const room = 'r1';
const cat = (id: string, name: string, parent: string | null = null, kind: 'income' | 'expense' = 'expense', color = 2): Category => ({
  id, room_id: room, kind, parent_id: parent, name, icon: parent ? null : '🍜', color: parent ? null : color,
  default_necessity: null, sort_order: 0, archived: false, is_default: true, created_at: '',
});
const categories: Category[] = [
  cat('food', 'Makanan'), cat('jajan', 'Jajan', 'food'), cat('makan', 'Makan', 'food'),
  cat('trans', 'Transportasi', null, 'expense', 3), cat('gojek', 'Gojek', 'trans'),
  cat('gaji', 'Gaji', null, 'income', 1),
];
const people: Person[] = [
  { id: 'ikhsan', room_id: room, name: 'Ikhsan', avatar: null, avatar_path: null, color: 1, created_at: '' },
  { id: 'alya', room_id: room, name: 'Alya', avatar: null, avatar_path: null, color: 2, created_at: '' },
];
let n = 0;
function tx(p: Partial<Transaction>): Transaction {
  n++;
  return {
    id: `t${n}`, room_id: room, type: 'expense', amount: 0, category_id: null, subcategory_id: null, necessity: null,
    reason: null, note: null, payment_method: 'cash', occurred_at: '2026-11-15T05:00:00.000Z', person_id: 'ikhsan',
    wallet_id: 'w-ikhsan', source_wallet_id: null, destination_wallet_id: null, transfer_id: null,
    from_person_id: null, to_person_id: null, receipt_path: null, recurring_id: null, recurring_due: null,
    created_by: 'd1', updated_by: null, created_at: '', updated_at: '', deleted_at: null, deleted_by: null, version: 1, ...p,
  };
}
const nov = { start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) };
const oct = { start: new Date(2026, 9, 1), end: new Date(2026, 10, 1) };

const data: Transaction[] = [
  tx({ type: 'income', amount: 7_500_000, category_id: 'gaji', occurred_at: new Date(2026, 10, 1, 9).toISOString() }),
  tx({ amount: 35_000, category_id: 'food', subcategory_id: 'jajan', necessity: 'want', person_id: 'alya', occurred_at: new Date(2026, 10, 29, 19, 32).toISOString(), note: 'Martabak' }),
  tx({ amount: 20_000, category_id: 'trans', subcategory_id: 'gojek', necessity: 'need', occurred_at: new Date(2026, 10, 29, 18, 10).toISOString() }),
  tx({ amount: 50_000, category_id: 'food', subcategory_id: 'makan', necessity: 'need', occurred_at: new Date(2026, 10, 28, 12).toISOString() }),
  tx({ amount: 15_000, category_id: 'food', subcategory_id: 'jajan', necessity: 'want', occurred_at: new Date(2026, 10, 20, 15).toISOString() }),
  tx({ amount: 12_000, category_id: 'food', subcategory_id: 'jajan', necessity: 'want', occurred_at: new Date(2026, 10, 18, 15).toISOString() }),
  tx({ type: 'transfer', amount: 100_000, from_person_id: 'ikhsan', to_person_id: 'alya', occurred_at: new Date(2026, 10, 10).toISOString() }),
  tx({ amount: 999_999, category_id: 'food', necessity: 'want', deleted_at: '2026-11-20T00:00:00Z', occurred_at: new Date(2026, 10, 10).toISOString() }),
  tx({ amount: 200_000, category_id: 'food', subcategory_id: 'makan', necessity: 'need', occurred_at: new Date(2026, 9, 12).toISOString() }),
];

describe('analytics', () => {
  it('saldo = pendapatan − pengeluaran; transfer & data terhapus tidak dihitung', () => {
    const t = totals(data);
    expect(t.income).toBe(7_500_000);
    expect(t.expense).toBe(35_000 + 20_000 + 50_000 + 15_000 + 12_000 + 200_000);
    expect(balance(data)).toBe(7_500_000 - 332_000);
    expect(t.need + t.want).toBe(t.expense);
  });

  it('transfer internal memindahkan saldo antar orang tanpa mengubah saldo total', () => {
    const pb = personBalances(data, people);
    const ikhsan = pb.find((p) => p.person.id === 'ikhsan')!;
    const alya = pb.find((p) => p.person.id === 'alya')!;
    expect(alya.transferIn).toBe(100_000);
    expect(ikhsan.transferOut).toBe(100_000);
    expect(ikhsan.balance + alya.balance).toBe(balance(data));
  });

  it('ringkasan bulanan & kategori terbesar', () => {
    const s = summarize(data, categories, nov);
    expect(s.income).toBe(7_500_000);
    expect(s.expense).toBe(132_000);
    expect(s.topCategory?.name).toBe('Makanan');
    expect(s.biggestExpense?.amount).toBe(50_000);
    expect(s.count).toBe(7);
    const subs = categoryBreakdown(data.filter((t) => t.occurred_at >= nov.start.toISOString()), categories, 'sub');
    expect(subs.find((x) => x.id === 'jajan')?.amount).toBe(62_000);
  });

  it('bocor halus mendeteksi transaksi kecil berulang', () => {
    const r = bocorHalus(data, categories, nov, 50_000);
    expect(r.groups[0].name).toBe('Jajan');
    expect(r.groups[0].total).toBe(62_000);
    expect(r.groups[0].count).toBe(3);
  });

  it('perbandingan bulan', () => {
    const rows = compareSummaries(summarize(data, categories, nov), summarize(data, categories, oct));
    const exp = rows.find((r) => r.key === 'expense')!;
    expect(exp.change).toBeCloseTo(-34, 5);
  });

  it('insight hanya dari data nyata', () => {
    const ins = monthInsights({ txs: data, categories, people, month: new Date(2026, 10, 1), now: new Date(2026, 11, 5), leakThreshold: 50_000 });
    const text = ins.map((i) => i.text).join('\n');
    expect(text).toContain('34% lebih rendah dibanding bulan sebelumnya');
    expect(text).toContain('Kategori Makanan menjadi pengeluaran terbesar');
    expect(text).toContain('Pengeluaran kecil untuk Jajan sudah 3 kali');
    const empty = monthInsights({ txs: [], categories, people, month: new Date(2026, 10, 1), leakThreshold: 50_000 });
    expect(empty).toEqual([]);
  });

  it('budget: peringatan 80% dan lewat 100%', () => {
    const budgets: Budget[] = [
      { id: 'b1', room_id: room, wallet_id: 'w-ikhsan', category_id: 'jajan', amount: 70_000, created_by: null, created_at: '', updated_at: '' },
      { id: 'b2', room_id: room, wallet_id: 'w-ikhsan', category_id: 'trans', amount: 15_000, created_by: null, created_at: '', updated_at: '' },
      { id: 'b3', room_id: room, wallet_id: 'w-ikhsan', category_id: null, amount: 1_000_000, created_by: null, created_at: '', updated_at: '' },
    ];
    const u = budgetUsage(budgets, data, categories, nov);
    expect(u[0].label).toBe('Total pengeluaran');
    expect(u.find((x) => x.label === 'Jajan')?.state).toBe('warn');
    expect(u.find((x) => x.label === 'Transportasi')?.state).toBe('over');
    expect(u.find((x) => x.label === 'Transportasi')?.remaining).toBe(-5_000);
  });

  it('deret waktu bulanan dengan saldo berjalan', () => {
    const s = timeSeries(data, 'month', 3, new Date(2026, 10, 29));
    expect(s.map((b) => b.label)).toEqual(['Sep 26', 'Okt 26', 'Nov 26']);
    expect(s[2].balanceEnd).toBe(balance(data));
  });

  it('pencarian berdasarkan kategori, nama, dan nominal', () => {
    const ctx = { categories, people, paymentLabel: () => 'Cash' };
    expect(searchTransactions(data, 'gojek', ctx)).toHaveLength(1);
    expect(searchTransactions(data, 'Alya', ctx).length).toBeGreaterThanOrEqual(1);
    expect(searchTransactions(data, 'Rp50.000', ctx).map((t) => t.amount)).toEqual([50_000]);
    expect(searchTransactions(data, 'martabak', ctx)).toHaveLength(1);
  });
});
