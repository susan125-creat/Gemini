import { useMemo } from 'react';
import { useApp } from '@/store/app';
import { useMe } from './useRoom';
import type { Wallet, WalletRole } from '@/lib/types';
import {
  canWriteRole, groupWallets, roleOf, scopeTxs, sortWallets, walletBalances, type WalletScope,
} from '@/lib/wallets';

/** Semua wallet yang boleh dilihat perangkat ini, beserta perannya. */
export function useWallets() {
  const wallets = useApp((s) => s.wallets);
  const access = useApp((s) => s.walletAccess);
  const people = useApp((s) => s.people);
  const { person } = useMe();
  const myId = person?.id ?? null;
  return useMemo(() => {
    const visible = sortWallets(wallets.filter((w) => roleOf(w.id, access, myId)));
    const role = (id: string | null | undefined): WalletRole | null => roleOf(id, access, myId);
    const canWrite = (id: string | null | undefined) => canWriteRole(role(id));
    /** Wallet aktif yang bisa dipakai mencatat transaksi (pemilik / bersama). */
    const writable = visible.filter((w) => w.active && canWrite(w.id));
    const myDefault = writable.find((w) => w.kind === 'personal' && w.owner_person_id === myId) ?? writable[0] ?? null;
    return {
      all: wallets,
      visible,
      writable,
      myDefault,
      role,
      canWrite,
      groups: groupWallets(wallets.filter((w) => w.active), access, myId, people),
      inactive: visible.filter((w) => !w.active),
    };
  }, [wallets, access, people, myId]);
}

/**
 * Wallet aktif + transaksi dalam cakupannya. 'all' = semua wallet yang boleh dilihat.
 */
export function useWalletScope() {
  const active = useApp((s) => s.activeWallet);
  const transactions = useApp((s) => s.transactions);
  const w = useWallets();
  return useMemo(() => {
    const wallet: Wallet | null = active === 'all' ? null : w.visible.find((x) => x.id === active) ?? null;
    const isAll = !wallet;
    const scope: WalletScope = new Set(isAll ? w.visible.map((x) => x.id) : [wallet.id]);
    const txs = scopeTxs(transactions, scope);
    const role = wallet ? w.role(wallet.id) : null;
    return {
      active: isAll ? 'all' : wallet.id,
      wallet,
      isAll,
      scope,
      txs,
      role,
      /** true jika wallet aktif hanya bisa dilihat. */
      viewOnly: !!wallet && !w.canWrite(wallet.id),
      /** Wallet default untuk form tambah transaksi. */
      defaultWallet: wallet && w.canWrite(wallet.id) && wallet.active ? wallet : w.myDefault,
    };
  }, [active, transactions, w]);
}

export function useWalletBalances() {
  const transactions = useApp((s) => s.transactions);
  const { visible } = useWallets();
  return useMemo(() => walletBalances(transactions, visible), [transactions, visible]);
}
