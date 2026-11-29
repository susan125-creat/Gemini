/**
 * Antrean perubahan saat offline. Setiap transaksi punya UUID yang dibuat di
 * perangkat, sehingga pengiriman ulang tidak pernah menggandakan data
 * (INSERT ... ON CONFLICT DO NOTHING di server).
 */
import { createStore, get, set } from 'idb-keyval';
import type { Transaction } from './types';

const store = typeof indexedDB !== 'undefined' ? createStore('duitkita-outbox', 'ops') : undefined;

export type OutboxOp =
  | { opId: string; roomId: string; kind: 'tx.insert'; tx: Transaction; at: string }
  | { opId: string; roomId: string; kind: 'tx.update'; txId: string; patch: Partial<Transaction>; at: string }
  | { opId: string; roomId: string; kind: 'tx.delete'; txId: string; at: string };

let memory: OutboxOp[] = [];

export async function readOutbox(): Promise<OutboxOp[]> {
  if (!store) return memory;
  return (await get<OutboxOp[]>('ops', store).catch(() => undefined)) ?? [];
}

export async function writeOutbox(ops: OutboxOp[]): Promise<void> {
  if (!store) {
    memory = ops;
    return;
  }
  await set('ops', ops, store);
}

export async function enqueue(op: OutboxOp): Promise<number> {
  const ops = await readOutbox();
  // Gabungkan update beruntun untuk transaksi yang masih menunggu insert
  if (op.kind === 'tx.update') {
    const ins = ops.find((o) => o.kind === 'tx.insert' && o.tx.id === op.txId);
    if (ins && ins.kind === 'tx.insert') {
      ins.tx = { ...ins.tx, ...op.patch };
      await writeOutbox(ops);
      return ops.length;
    }
  }
  if (op.kind === 'tx.delete') {
    const idx = ops.findIndex((o) => o.kind === 'tx.insert' && o.tx.id === op.txId);
    if (idx >= 0) {
      // belum pernah terkirim: cukup batalkan
      const next = ops.filter((o) => !('txId' in o && o.txId === op.txId) && !(o.kind === 'tx.insert' && o.tx.id === op.txId));
      await writeOutbox(next);
      return next.length;
    }
  }
  ops.push(op);
  await writeOutbox(ops);
  return ops.length;
}
