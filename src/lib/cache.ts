/**
 * Cache snapshot data ruang di IndexedDB — HANYA untuk tampilan cepat & offline.
 * Sumber kebenaran tetap database cloud; cache selalu ditimpa oleh data server.
 */
import { createStore, del, get, set } from 'idb-keyval';
import type { Activity, Budget, Category, Device, Person, Recurring, Room, Transaction, Wallet, WalletAccess } from './types';

const store = typeof indexedDB !== 'undefined' ? createStore('duitkita', 'cache') : undefined;

export interface Snapshot {
  savedAt: string;
  room: Room;
  accessCode: string | null;
  people: Person[];
  devices: Device[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: Recurring[];
  activity: Activity[];
  /** Opsional: snapshot dari versi sebelum ada wallet tidak punya kolom ini. */
  wallets?: Wallet[];
  walletAccess?: WalletAccess[];
  activeWallet?: string;
}

export async function loadSnapshot(roomId: string): Promise<Snapshot | undefined> {
  if (!store) return undefined;
  try {
    return await get<Snapshot>(`room:${roomId}`, store);
  } catch {
    return undefined;
  }
}

export async function saveSnapshot(roomId: string, snap: Snapshot): Promise<void> {
  if (!store) return;
  try {
    await set(`room:${roomId}`, snap, store);
  } catch {
    /* kuota penuh: abaikan, cache bukan data utama */
  }
}

export async function clearSnapshot(roomId: string): Promise<void> {
  if (!store) return;
  await del(`room:${roomId}`, store).catch(() => undefined);
}
