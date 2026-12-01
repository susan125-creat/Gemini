import { useMemo } from 'react';
import { useApp } from '@/store/app';
import type { Category } from '@/lib/types';

export function useMe() {
  const uid = useApp((s) => s.uid);
  const devices = useApp((s) => s.devices);
  const people = useApp((s) => s.people);
  return useMemo(() => {
    const device = devices.find((d) => d.device_id === uid && !d.revoked_at) ?? null;
    const person = device ? people.find((p) => p.id === device.person_id) ?? null : null;
    return { device, person, isAdmin: device?.role === 'admin' };
  }, [uid, devices, people]);
}

export function useLookups() {
  const categories = useApp((s) => s.categories);
  const people = useApp((s) => s.people);
  const wallets = useApp((s) => s.wallets);
  return useMemo(
    () => ({
      categories: new Map(categories.map((c) => [c.id, c])),
      people: new Map(people.map((p) => [p.id, p])),
      wallets: new Map(wallets.map((w) => [w.id, w])),
    }),
    [categories, people, wallets],
  );
}

export interface CategoryTree {
  parent: Category;
  children: Category[];
}

export function useCategoryTree(kind: 'income' | 'expense', includeArchived = false): CategoryTree[] {
  const categories = useApp((s) => s.categories);
  return useMemo(() => {
    const visible = categories.filter((c) => c.kind === kind && (includeArchived || !c.archived));
    return visible
      .filter((c) => !c.parent_id)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map((parent) => ({
        parent,
        children: visible.filter((c) => c.parent_id === parent.id).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
      }));
  }, [categories, kind, includeArchived]);
}

export function useLiveTransactions() {
  return useApp((s) => s.transactions);
}
