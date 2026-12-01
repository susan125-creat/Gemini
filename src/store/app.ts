import { create } from 'zustand';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { isConfigured, supabase } from '@/lib/supabase';
import type {
  Activity, Budget, Category, Device, Person, Recurring, Room, Transaction, TxDraft, Wallet, WalletAccess,
} from '@/lib/types';
import { roleOf, sortWallets } from '@/lib/wallets';
import { detectDevice } from '@/lib/device';
import { loadSnapshot, saveSnapshot, clearSnapshot } from '@/lib/cache';
import { enqueue, readOutbox, writeOutbox, type OutboxOp } from '@/lib/outbox';
import { errorMessage, isNetworkError } from '@/lib/errors';
import { uuid } from '@/lib/uuid';
import { compressImage } from '@/lib/image';
import { describeActivity } from '@/lib/activityText';
import { showBrowserNotification } from '@/lib/notify';
import { budgetUsage } from '@/lib/analytics';
import { monthPeriod, monthKey, toDateInput, addDays } from '@/lib/dates';
import { formatRp, formatPct } from '@/lib/money';

// ---------------------------------------------------------------------------
// Tipe state
// ---------------------------------------------------------------------------

export type Phase = 'boot' | 'config' | 'onboarding' | 'ready' | 'revoked';
export type ToastTone = 'default' | 'success' | 'error' | 'warn';

export interface Toast {
  id: string;
  text: string;
  tone: ToastTone;
}

export interface AppNotification {
  id: string;
  icon: string;
  text: string;
  at: string;
  read: boolean;
}

export type Sheet =
  | { kind: 'add'; type: 'income' | 'expense' | 'transfer' }
  | { kind: 'edit'; id: string }
  | { kind: 'detail'; id: string }
  | null;

interface State {
  phase: Phase;
  uid: string | null;
  roomId: string | null;
  room: Room | null;
  accessCode: string | null;
  people: Person[];
  devices: Device[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: Recurring[];
  wallets: Wallet[];
  walletAccess: WalletAccess[];
  /** Wallet aktif di perangkat ini: id wallet, atau 'all' untuk semua wallet. */
  activeWallet: string;
  activity: Activity[];
  activityDone: boolean;
  online: boolean;
  realtime: 'idle' | 'connecting' | 'live' | 'error';
  pending: number;
  lastSync: string | null;
  fromCache: boolean;
  toasts: Toast[];
  notifications: AppNotification[];
  sheet: Sheet;
  revokedReason: string | null;
}

const initial: State = {
  phase: 'boot',
  uid: null,
  roomId: null,
  room: null,
  accessCode: null,
  people: [],
  devices: [],
  categories: [],
  transactions: [],
  budgets: [],
  recurring: [],
  wallets: [],
  walletAccess: [],
  activeWallet: 'all',
  activity: [],
  activityDone: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  realtime: 'idle',
  pending: 0,
  lastSync: null,
  fromCache: false,
  toasts: [],
  notifications: [],
  sheet: null,
  revokedReason: null,
};

export const useApp = create<State>(() => ({ ...initial }));
const set = useApp.setState;
const get = useApp.getState;

const ROOM_KEY = 'dk:room';
const NOTIF_KEY = 'dk:notifications';
const WALLET_KEY = 'dk:wallet';

function myPersonId(s: Pick<State, 'devices' | 'uid'>): string | null {
  return s.devices.find((d) => d.device_id === s.uid && !d.revoked_at)?.person_id ?? null;
}

/** Wallet aktif tersimpan bila masih bisa dilihat; jika tidak, wallet pribadi sendiri. */
function resolveActiveWallet(roomId: string, wallets: Wallet[], access: WalletAccess[], personId: string | null): string {
  let stored: string | null = null;
  try { stored = localStorage.getItem(`${WALLET_KEY}:${roomId}`); } catch { /* abaikan */ }
  if (stored === 'all') return 'all';
  if (stored && wallets.some((w) => w.id === stored) && roleOf(stored, access, personId)) return stored;
  const mine = sortWallets(wallets.filter((w) => w.active && w.kind === 'personal' && w.owner_person_id === personId));
  return mine[0]?.id ?? 'all';
}

export function setActiveWallet(id: string) {
  const roomId = get().roomId;
  set({ activeWallet: id });
  try { if (roomId) localStorage.setItem(`${WALLET_KEY}:${roomId}`, id); } catch { /* abaikan */ }
}

// ---------------------------------------------------------------------------
// Toast & notifikasi
// ---------------------------------------------------------------------------

export function toast(text: string, tone: ToastTone = 'default') {
  const id = uuid();
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'error' ? 6000 : 3800);
}

export function dismissToast(id: string) {
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

function persistNotifications() {
  const { roomId, notifications } = get();
  if (roomId) localStorage.setItem(`${NOTIF_KEY}:${roomId}`, JSON.stringify(notifications.slice(0, 40)));
}

/** Notifikasi di aplikasi + (jika diizinkan & aplikasi di latar belakang) notifikasi browser. */
export function notify(icon: string, text: string, opts: { tag?: string; toast?: boolean; browser?: boolean } = {}) {
  const n: AppNotification = { id: uuid(), icon, text, at: new Date().toISOString(), read: false };
  set((s) => ({ notifications: [n, ...s.notifications].slice(0, 40) }));
  persistNotifications();
  if (opts.toast !== false) toast(`${icon} ${text}`);
  if (opts.browser !== false) void showBrowserNotification('DUIT KITA', `${icon} ${text}`, opts.tag);
}

export function markNotificationsRead() {
  set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
  persistNotifications();
}

// ---------------------------------------------------------------------------
// Sheet global
// ---------------------------------------------------------------------------

export const openAdd = (type: 'income' | 'expense' | 'transfer' = 'expense') => set({ sheet: { kind: 'add', type } });
export const openEdit = (id: string) => set({ sheet: { kind: 'edit', id } });
export const openDetail = (id: string) => set({ sheet: { kind: 'detail', id } });
export const closeSheet = () => set({ sheet: null });

// ---------------------------------------------------------------------------
// Boot: sesi perangkat → ruang aktif → data
// ---------------------------------------------------------------------------

let channel: RealtimeChannel | null = null;
let booted = false;

async function ensureDeviceSession(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user.id;
  if (!navigator.onLine) return null;
  const { data: signed, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return signed.user?.id ?? null;
}

export async function boot() {
  if (booted) return;
  booted = true;
  if (!isConfigured) {
    set({ phase: 'config' });
    return;
  }
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void resync('visible');
  });

  const storedRoom = localStorage.getItem(ROOM_KEY);
  // Tampilkan cache dulu agar terasa instan (dan berguna saat offline)
  if (storedRoom) {
    const snap = await loadSnapshot(storedRoom);
    if (snap) {
      set({
        phase: 'ready', roomId: storedRoom, fromCache: true, room: snap.room, accessCode: snap.accessCode,
        people: snap.people, devices: snap.devices, categories: snap.categories, transactions: snap.transactions,
        budgets: snap.budgets, recurring: snap.recurring, activity: snap.activity, lastSync: snap.savedAt,
        wallets: snap.wallets ?? [], walletAccess: snap.walletAccess ?? [],
        activeWallet: snap.activeWallet ?? 'all',
      });
      restoreNotifications(storedRoom);
    }
  }

  let uid: string | null = null;
  try {
    uid = await ensureDeviceSession();
  } catch (e) {
    if (!get().room) {
      set({ phase: 'onboarding' });
      toast(errorMessage(e, 'Gagal menyiapkan sesi perangkat.'), 'error');
    }
    return;
  }
  set({ uid });
  if (!uid) {
    // offline & belum pernah punya sesi
    if (!get().room) set({ phase: 'onboarding' });
    return;
  }
  await refreshPending();

  if (!navigator.onLine) {
    if (!get().room) set({ phase: 'onboarding' });
    return;
  }

  try {
    const { data: memberships, error } = await supabase
      .from('devices').select('room_id, revoked_at, joined_at').eq('device_id', uid).order('joined_at', { ascending: false });
    if (error) throw error;
    const active = (memberships ?? []).filter((m) => !m.revoked_at);
    const target = active.find((m) => m.room_id === storedRoom)?.room_id ?? active[0]?.room_id ?? null;
    if (!target) {
      if (storedRoom && memberships?.some((m) => m.room_id === storedRoom && m.revoked_at)) {
        return handleRevoked();
      }
      localStorage.removeItem(ROOM_KEY);
      set({ ...initial, uid, phase: 'onboarding', online: navigator.onLine });
      return;
    }
    await enterRoom(target);
  } catch (e) {
    if (!get().room) {
      set({ phase: 'onboarding' });
      toast(errorMessage(e), 'error');
    }
  }
}

function restoreNotifications(roomId: string) {
  try {
    const raw = localStorage.getItem(`${NOTIF_KEY}:${roomId}`);
    if (raw) set({ notifications: JSON.parse(raw) });
  } catch {
    /* abaikan */
  }
}

export async function enterRoom(roomId: string) {
  localStorage.setItem(ROOM_KEY, roomId);
  if (get().roomId !== roomId) {
    set({ roomId, notifications: [] });
    restoreNotifications(roomId);
  }
  await loadRoom(roomId);
  subscribe(roomId);
  const info = detectDevice();
  void supabase.rpc('touch_device', {
    p_room: roomId, p_platform: info.platform, p_form_factor: info.formFactor, p_user_agent: info.userAgent,
  });
  void processRecurring(roomId);
  void flushOutbox();
  scheduleBillCheck();
}

async function fetchAll<T>(table: string, roomId: string, order: string, extra?: (q: any) => any): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    let q = supabase.from(table).select('*').eq('room_id', roomId).order(order, { ascending: false }).range(from, from + pageSize - 1);
    if (extra) q = extra(q);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function loadRoom(roomId: string) {
  const [roomRes, secretRes, people, devices, categories, transactions, budgets, recurring, wallets, walletAccess, activityRes] = await Promise.all([
    supabase.from('rooms').select('*').eq('id', roomId).maybeSingle(),
    supabase.from('room_secrets').select('*').eq('room_id', roomId).maybeSingle(),
    fetchAll<Person>('people', roomId, 'created_at'),
    fetchAll<Device>('devices', roomId, 'joined_at'),
    fetchAll<Category>('categories', roomId, 'sort_order'),
    fetchAll<Transaction>('transactions', roomId, 'occurred_at', (q) => q.is('deleted_at', null)),
    fetchAll<Budget>('budgets', roomId, 'created_at'),
    fetchAll<Recurring>('recurring', roomId, 'next_due'),
    fetchAll<Wallet>('wallets', roomId, 'created_at'),
    fetchAll<WalletAccess>('wallet_access', roomId, 'created_at'),
    supabase.from('activity_log').select('*').eq('room_id', roomId).order('id', { ascending: false }).limit(100),
  ]);
  if (roomRes.error) throw roomRes.error;
  if (!roomRes.data) {
    // Tidak bisa membaca ruang: kemungkinan akses dicabut
    const { data: own } = await supabase.from('devices').select('revoked_at').eq('room_id', roomId).eq('device_id', get().uid ?? '').maybeSingle();
    if (own?.revoked_at) return handleRevoked();
    localStorage.removeItem(ROOM_KEY);
    set({ ...initial, uid: get().uid, phase: 'onboarding', online: navigator.onLine });
    return;
  }
  // Pertahankan transaksi lokal yang belum terkirim
  const pendingLocal = get().transactions.filter((t) => t._pending && t.room_id === roomId);
  const serverIds = new Set(transactions.map((t) => t.id));
  const merged = [...pendingLocal.filter((t) => !serverIds.has(t.id)), ...transactions];
  merged.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

  const me = devices.find((d) => d.device_id === get().uid);
  if (me?.revoked_at) return handleRevoked();

  set({
    phase: 'ready', roomId, room: roomRes.data as Room, accessCode: secretRes.data?.access_code ?? null,
    people, devices, categories: categories.sort((a, b) => a.sort_order - b.sort_order), transactions: merged,
    budgets, recurring, wallets: sortWallets(wallets), walletAccess,
    activeWallet: resolveActiveWallet(roomId, wallets, walletAccess, me?.person_id ?? null),
    activity: (activityRes.data ?? []) as Activity[], activityDone: (activityRes.data?.length ?? 0) < 100,
    lastSync: new Date().toISOString(), fromCache: false,
  });
  scheduleSnapshot();
  checkBudgetAlerts(true);
}

function handleRevoked() {
  const roomId = get().roomId ?? localStorage.getItem(ROOM_KEY);
  channel?.unsubscribe();
  channel = null;
  if (roomId) void clearSnapshot(roomId);
  localStorage.removeItem(ROOM_KEY);
  set({ ...initial, uid: get().uid, phase: 'revoked', online: navigator.onLine, revokedReason: 'Akses perangkat ini ke ruang telah dicabut.' });
}

let snapshotTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSnapshot() {
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(() => {
    const s = get();
    if (!s.roomId || !s.room) return;
    void saveSnapshot(s.roomId, {
      savedAt: new Date().toISOString(), room: s.room, accessCode: s.accessCode, people: s.people, devices: s.devices,
      categories: s.categories, transactions: s.transactions, budgets: s.budgets, recurring: s.recurring, activity: s.activity.slice(0, 100),
      wallets: s.wallets, walletAccess: s.walletAccess, activeWallet: s.activeWallet,
    });
  }, 800);
}

let lastResync = 0;
export async function resync(reason: 'visible' | 'online' | 'reconnect' | 'manual' = 'manual') {
  const { roomId, phase } = get();
  if (!roomId || phase !== 'ready' || !navigator.onLine) return;
  if (reason !== 'manual' && Date.now() - lastResync < 20_000) return;
  lastResync = Date.now();
  try {
    await flushOutbox();
    await loadRoom(roomId);
    if (reason === 'manual') toast('Data diperbarui', 'success');
  } catch (e) {
    if (reason === 'manual') toast(errorMessage(e), 'error');
  }
}

function onOnline() {
  set({ online: true });
  void (async () => {
    if (!get().uid) {
      booted = false;
      await boot();
      return;
    }
    await flushOutbox();
    await resync('online');
  })();
}

// ---------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------

type Row = { id: string | number };

function upsertList<T extends Row>(list: T[], row: T, sort?: (a: T, b: T) => number): T[] {
  const idx = list.findIndex((x) => x.id === row.id);
  const next = idx >= 0 ? list.map((x, i) => (i === idx ? row : x)) : [row, ...list];
  return sort ? next.sort(sort) : next;
}
const removeFrom = <T extends Row>(list: T[], id: string | number) => list.filter((x) => x.id !== id);
const byOccurred = (a: Transaction, b: Transaction) => b.occurred_at.localeCompare(a.occurred_at);

function subscribe(roomId: string) {
  if (channel) void supabase.removeChannel(channel);
  set({ realtime: 'connecting' });
  const filter = `room_id=eq.${roomId}`;
  let wasLive = false;

  const handle = (table: string) => (payload: { eventType: string; new: any; old: any }) => {
    const { eventType, new: row, old } = payload;
    const s = get();
    switch (table) {
      case 'transactions': {
        if (eventType === 'DELETE' || row?.deleted_at) {
          set({ transactions: removeFrom(s.transactions, (row?.id ?? old?.id) as string) });
        } else {
          set({ transactions: upsertList(s.transactions, row as Transaction, byOccurred) });
        }
        checkBudgetAlerts();
        break;
      }
      case 'budgets':
        set({ budgets: eventType === 'DELETE' ? removeFrom(s.budgets, old.id) : upsertList(s.budgets, row) });
        checkBudgetAlerts();
        break;
      case 'recurring':
        set({ recurring: eventType === 'DELETE' ? removeFrom(s.recurring, old.id) : upsertList(s.recurring, row, (a, b) => a.next_due.localeCompare(b.next_due)) });
        break;
      case 'categories':
        set({ categories: upsertList(s.categories, row as Category, (a, b) => a.sort_order - b.sort_order) });
        break;
      case 'people':
        set({ people: upsertList(s.people, row as Person) });
        break;
      case 'devices': {
        const d = row as Device;
        if (d.device_id === s.uid && d.revoked_at) return handleRevoked();
        set({ devices: upsertList(s.devices, d) });
        break;
      }
      case 'rooms':
        if (row?.id === roomId) set({ room: row as Room });
        break;
      case 'room_secrets':
        if (row?.room_id === roomId) set({ accessCode: row.access_code });
        break;
      case 'wallets':
        if (row?.id) set({ wallets: sortWallets(upsertList(s.wallets, row as Wallet)) });
        break;
      case 'wallet_access':
        // Hak lihat berubah → transaksi yang terlihat ikut berubah: muat ulang dari server.
        reloadSoon(roomId);
        break;
      case 'activity_log': {
        const a = row as Activity;
        if (s.activity.some((x) => x.id === a.id)) return;
        set({ activity: [a, ...s.activity] });
        if (a.actor_device && a.actor_device !== s.uid) notifyFromActivity(a);
        break;
      }
    }
    scheduleSnapshot();
  };

  let ch = supabase.channel(`room:${roomId}`);
  for (const table of ['transactions', 'budgets', 'recurring', 'categories', 'people', 'devices', 'activity_log', 'room_secrets', 'wallets', 'wallet_access']) {
    ch = ch.on('postgres_changes' as never, { event: '*', schema: 'public', table, filter } as never, handle(table) as never);
  }
  ch = ch.on('postgres_changes' as never, { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` } as never, handle('rooms') as never);
  channel = ch.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      set({ realtime: 'live' });
      // Setelah koneksi pulih, ambil ulang data agar tidak ada perubahan yang terlewat
      if (wasLive) void resync('reconnect');
      wasLive = true;
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      set({ realtime: 'error' });
    } else if (status === 'CLOSED') {
      set({ realtime: 'idle' });
    }
  });
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined;
function reloadSoon(roomId: string) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    if (get().roomId === roomId && navigator.onLine) void loadRoom(roomId).catch(() => undefined);
  }, 600);
}

function lookups() {
  const s = get();
  return {
    categories: new Map(s.categories.map((c) => [c.id, c])),
    people: new Map(s.people.map((p) => [p.id, p])),
    wallets: new Map(s.wallets.map((w) => [w.id, w])),
  };
}

function notifyFromActivity(a: Activity) {
  if (!a.action.startsWith('transaction.') && !a.action.startsWith('device.') && !a.action.startsWith('budget.') && a.action !== 'room.code_rotated') return;
  const d = describeActivity(a, lookups());
  notify(d.icon, d.text, { tag: `act-${a.id}` });
}

// ---------------------------------------------------------------------------
// Peringatan budget & tagihan
// ---------------------------------------------------------------------------

let budgetTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * Peringatan budget 80% / 100%. Saat pemuatan awal, peringatan hanya masuk ke
 * pusat notifikasi (tanpa toast) agar membuka aplikasi tidak terasa berisik.
 */
function checkBudgetAlerts(initialLoad = false) {
  clearTimeout(budgetTimer);
  budgetTimer = setTimeout(() => {
    const s = get();
    if (!s.roomId || !s.budgets.length) return;
    const now = new Date();
    const usage = budgetUsage(s.budgets, s.transactions, s.categories, monthPeriod(now));
    const key = `dk:budget-alerts:${s.roomId}:${monthKey(now)}`;
    const seen: Record<string, number> = JSON.parse(localStorage.getItem(key) ?? '{}');
    const walletName = new Map(s.wallets.map((w) => [w.id, w.name]));
    let changed = false;
    for (const u of usage) {
      const level = u.pct >= 100 ? 100 : u.pct >= 80 ? 80 : 0;
      const prev = seen[u.budget.id] ?? 0;
      if (level > prev) {
        seen[u.budget.id] = level;
        changed = true;
        const quiet = { tag: `budget-${u.budget.id}`, toast: !initialLoad, browser: !initialLoad };
        const label = `${u.label}${walletName.get(u.budget.wallet_id) ? ` (${walletName.get(u.budget.wallet_id)})` : ''}`;
        if (level >= 100) notify('🚨', `Budget ${label} sudah terlampaui ${formatRp(-u.remaining)} (${formatPct(u.pct)}).`, quiet);
        else notify('⚠️', `Budget ${label} sudah mencapai ${formatPct(u.pct)}.`, quiet);
      } else if (level < prev) {
        seen[u.budget.id] = level; // transaksi dihapus/budget dinaikkan → reset
        changed = true;
      }
    }
    if (changed) localStorage.setItem(key, JSON.stringify(seen));
  }, 600);
}

let billTimer: ReturnType<typeof setInterval> | undefined;
function scheduleBillCheck() {
  clearInterval(billTimer);
  checkBills();
  billTimer = setInterval(checkBills, 60 * 60 * 1000);
}

function checkBills() {
  const s = get();
  if (!s.roomId) return;
  const today = toDateInput(new Date());
  const tomorrow = toDateInput(addDays(new Date(), 1));
  for (const r of s.recurring) {
    if (!r.active || r.auto_post) continue;
    const key = `dk:bill:${r.id}:${r.next_due}`;
    if (localStorage.getItem(key)) continue;
    if (r.next_due === tomorrow) {
      notify('📅', `Tagihan ${r.name} jatuh tempo besok (${formatRp(r.amount)}).`, { tag: key });
      localStorage.setItem(key, '1');
    } else if (r.next_due <= today) {
      notify('📅', `Tagihan ${r.name} sudah jatuh tempo. Catat setelah dibayar.`, { tag: key });
      localStorage.setItem(key, '1');
    }
  }
}

async function processRecurring(roomId: string) {
  const { data, error } = await supabase.rpc('process_due_recurring', { p_room: roomId });
  if (!error && typeof data === 'number' && data > 0) {
    toast(`${data} tagihan rutin otomatis dicatat.`, 'success');
  }
}

// ---------------------------------------------------------------------------
// Outbox (offline)
// ---------------------------------------------------------------------------

async function refreshPending() {
  const ops = await readOutbox();
  set({ pending: ops.length });
}

let flushing = false;
export async function flushOutbox() {
  if (flushing || !navigator.onLine || !get().uid) return;
  flushing = true;
  try {
    let ops = await readOutbox();
    while (ops.length) {
      const op = ops[0];
      const err = await sendOp(op);
      if (err && isNetworkError(err)) break;
      if (err) {
        toast(`Satu perubahan offline gagal disimpan: ${errorMessage(err)}`, 'error');
        if (op.kind === 'tx.insert') set((s) => ({ transactions: s.transactions.filter((t) => t.id !== op.tx.id) }));
      } else if (op.kind === 'tx.insert') {
        set((s) => ({ transactions: s.transactions.map((t) => (t.id === op.tx.id ? { ...t, _pending: false } : t)) }));
      }
      ops = ops.slice(1);
      await writeOutbox(ops);
      set({ pending: ops.length });
    }
  } finally {
    flushing = false;
  }
}

function serverTx(tx: Transaction) {
  // Kirim kolom yang boleh diisi klien saja
  const { _pending, created_at, updated_at, updated_by, deleted_at, deleted_by, version, recurring_id, recurring_due, ...rest } = tx;
  void _pending; void created_at; void updated_at; void updated_by; void deleted_at; void deleted_by; void version; void recurring_id; void recurring_due;
  return rest;
}

async function sendOp(op: OutboxOp): Promise<unknown> {
  if (op.kind === 'tx.insert') {
    const { error } = await supabase.from('transactions').upsert(serverTx(op.tx), { onConflict: 'id', ignoreDuplicates: true });
    return error;
  }
  if (op.kind === 'tx.update') {
    const { error } = await supabase.from('transactions').update(op.patch).eq('id', op.txId);
    return error;
  }
  const { error } = await supabase.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', op.txId);
  return error;
}

// ---------------------------------------------------------------------------
// Aksi: ruang
// ---------------------------------------------------------------------------

export async function createRoom(roomName: string, personName: string, deviceName: string) {
  const uid = get().uid ?? (await ensureDeviceSession());
  if (!uid) throw new Error('Butuh koneksi internet untuk membuat ruang.');
  set({ uid });
  const info = detectDevice();
  const { data, error } = await supabase.rpc('create_room', {
    p_room_name: roomName, p_person_name: personName, p_device_name: deviceName,
    p_platform: info.platform, p_form_factor: info.formFactor, p_user_agent: info.userAgent,
  });
  if (error) throw error;
  return data as { room_id: string; person_id: string; access_code: string };
}

export async function previewRoom(code: string) {
  const uid = get().uid ?? (await ensureDeviceSession());
  if (!uid) throw new Error('Butuh koneksi internet untuk bergabung.');
  set({ uid });
  const { data, error } = await supabase.rpc('preview_room', { p_code: code });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data as {
    room_name: string;
    people: { id: string; name: string; avatar: string | null; color: number }[];
    already_member: boolean;
    revoked: boolean;
  };
}

export async function joinRoom(code: string, personId: string | null, personName: string, deviceName: string) {
  const info = detectDevice();
  const { data, error } = await supabase.rpc('join_room', {
    p_code: code, p_person_id: personId, p_person_name: personName, p_device_name: deviceName,
    p_platform: info.platform, p_form_factor: info.formFactor, p_user_agent: info.userAgent,
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  await enterRoom(data.room_id);
  return data as { room_id: string; person_id: string };
}

export async function rotateCode() {
  const { data, error } = await supabase.rpc('rotate_access_code', { p_room: get().roomId });
  if (error) throw error;
  set({ accessCode: data as string });
  return data as string;
}

export async function updateRoom(patch: Partial<Pick<Room, 'name' | 'leak_threshold'>>) {
  const { error } = await supabase.from('rooms').update(patch).eq('id', get().roomId!);
  if (error) throw error;
  set((s) => ({ room: s.room ? { ...s.room, ...patch } : s.room }));
}

export async function renameDevice(deviceRowId: string, name: string) {
  const { error } = await supabase.rpc('rename_device', { p_room: get().roomId, p_device_row: deviceRowId, p_name: name });
  if (error) throw error;
  set((s) => ({ devices: s.devices.map((d) => (d.id === deviceRowId ? { ...d, device_name: name.trim() } : d)) }));
}

export async function revokeDevice(deviceRowId: string) {
  const { error } = await supabase.rpc('revoke_device', { p_room: get().roomId, p_device_row: deviceRowId });
  if (error) throw error;
  set((s) => ({ devices: s.devices.map((d) => (d.id === deviceRowId ? { ...d, revoked_at: new Date().toISOString() } : d)) }));
}

export async function setDeviceRole(deviceRowId: string, role: 'admin' | 'member') {
  const { error } = await supabase.rpc('set_device_role', { p_room: get().roomId, p_device_row: deviceRowId, p_role: role });
  if (error) throw error;
  set((s) => ({ devices: s.devices.map((d) => (d.id === deviceRowId ? { ...d, role } : d)) }));
}

export async function leaveRoom() {
  const s = get();
  const me = s.devices.find((d) => d.device_id === s.uid && !d.revoked_at);
  if (me) {
    const { error } = await supabase.rpc('revoke_device', { p_room: s.roomId, p_device_row: me.id });
    if (error) throw error;
  }
  if (channel) await supabase.removeChannel(channel);
  channel = null;
  if (s.roomId) await clearSnapshot(s.roomId);
  localStorage.removeItem(ROOM_KEY);
  set({ ...initial, uid: s.uid, phase: 'onboarding', online: navigator.onLine });
}

export function resetToOnboarding() {
  set({ ...initial, uid: get().uid, phase: 'onboarding', online: navigator.onLine });
}

export async function updatePerson(personId: string, patch: Partial<Pick<Person, 'name' | 'avatar' | 'color' | 'avatar_path'>>) {
  const { error } = await supabase.from('people').update(patch).eq('id', personId);
  if (error) throw error;
  set((s) => ({ people: s.people.map((p) => (p.id === personId ? { ...p, ...patch } : p)) }));
}

export async function uploadImage(file: File, folder: 'receipts' | 'avatars'): Promise<string> {
  const roomId = get().roomId!;
  const blob = await compressImage(file, folder === 'avatars' ? 512 : 1600);
  const path = `${roomId}/${folder}/${uuid()}.jpg`;
  const { error } = await supabase.storage.from('receipts').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

const signedCache = new Map<string, { url: string; exp: number }>();
export async function signedImageUrl(path: string): Promise<string | null> {
  const hit = signedCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 3600);
  if (error || !data) return null;
  signedCache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Aksi: transaksi
// ---------------------------------------------------------------------------

export async function addTransaction(draft: TxDraft, receipt?: File | null): Promise<Transaction> {
  const s = get();
  const me = s.devices.find((d) => d.device_id === s.uid && !d.revoked_at);
  if (!s.roomId || !me || !s.uid) throw new Error('NOT_A_MEMBER');
  let receipt_path = draft.receipt_path;
  if (receipt) {
    if (!navigator.onLine) toast('Foto struk hanya bisa diunggah saat online. Transaksi tetap disimpan.', 'warn');
    else receipt_path = await uploadImage(receipt, 'receipts');
  }
  const now = new Date().toISOString();
  const id = uuid();
  const isTransfer = draft.type === 'transfer';
  const tx: Transaction = {
    ...draft, receipt_path,
    destination_wallet_id: isTransfer ? draft.destination_wallet_id : null,
    source_wallet_id: isTransfer ? draft.wallet_id : null,
    transfer_id: isTransfer ? id : null,
    from_person_id: null, to_person_id: null,
    id, room_id: s.roomId, person_id: me.person_id, created_by: s.uid, updated_by: null,
    created_at: now, updated_at: now, deleted_at: null, deleted_by: null, version: 1,
    recurring_id: null, recurring_due: null, _pending: true,
  };
  set({ transactions: [tx, ...s.transactions].sort(byOccurred) });

  if (!navigator.onLine) {
    const n = await enqueue({ opId: uuid(), roomId: s.roomId, kind: 'tx.insert', tx, at: now });
    set({ pending: n });
    scheduleSnapshot();
    return tx;
  }
  const err = await sendOp({ opId: uuid(), roomId: s.roomId, kind: 'tx.insert', tx, at: now });
  if (err) {
    if (isNetworkError(err)) {
      const n = await enqueue({ opId: uuid(), roomId: s.roomId, kind: 'tx.insert', tx, at: now });
      set({ pending: n });
      return tx;
    }
    set((st) => ({ transactions: st.transactions.filter((t) => t.id !== tx.id) }));
    throw err;
  }
  set((st) => ({ transactions: st.transactions.map((t) => (t.id === tx.id ? { ...t, _pending: false } : t)) }));
  checkBudgetAlerts();
  scheduleSnapshot();
  return tx;
}

export async function updateTransaction(id: string, patch: Partial<TxDraft>, receipt?: File | null) {
  const s = get();
  const prev = s.transactions.find((t) => t.id === id);
  if (!prev) return;
  const next: Partial<Transaction> = { ...patch };
  // Transfer: wallet sumber selalu sama dengan wallet_id
  if (prev.type === 'transfer' && next.wallet_id) next.source_wallet_id = next.wallet_id;
  if (prev.type !== 'transfer') delete next.destination_wallet_id;
  if (receipt && navigator.onLine) next.receipt_path = await uploadImage(receipt, 'receipts');
  set({ transactions: s.transactions.map((t) => (t.id === id ? { ...t, ...next } : t)).sort(byOccurred) });
  const op: OutboxOp = { opId: uuid(), roomId: s.roomId!, kind: 'tx.update', txId: id, patch: next, at: new Date().toISOString() };
  if (prev._pending || !navigator.onLine) {
    const n = await enqueue(op);
    set({ pending: n });
    return;
  }
  const err = await sendOp(op);
  if (err) {
    if (isNetworkError(err)) {
      set({ pending: await enqueue(op) });
      return;
    }
    set((st) => ({ transactions: st.transactions.map((t) => (t.id === id ? prev : t)) }));
    throw err;
  }
  checkBudgetAlerts();
}

export async function deleteTransaction(id: string) {
  const s = get();
  const prev = s.transactions.find((t) => t.id === id);
  if (!prev) return;
  set({ transactions: s.transactions.filter((t) => t.id !== id) });
  const op: OutboxOp = { opId: uuid(), roomId: s.roomId!, kind: 'tx.delete', txId: id, at: new Date().toISOString() };
  if (prev._pending || !navigator.onLine) {
    set({ pending: await enqueue(op) });
    return;
  }
  const err = await sendOp(op);
  if (err) {
    if (isNetworkError(err)) {
      set({ pending: await enqueue(op) });
      return;
    }
    set((st) => ({ transactions: [prev, ...st.transactions].sort(byOccurred) }));
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Aksi: budget, tagihan rutin, kategori
// ---------------------------------------------------------------------------

export async function saveBudget(walletId: string, categoryId: string | null, amount: number, id?: string) {
  const roomId = get().roomId!;
  if (id) {
    const { data, error } = await supabase.from('budgets').update({ amount, category_id: categoryId, wallet_id: walletId }).eq('id', id).select().single();
    if (error) throw error;
    set((s) => ({ budgets: upsertList(s.budgets, data as Budget) }));
  } else {
    const { data, error } = await supabase.from('budgets').insert({ room_id: roomId, wallet_id: walletId, category_id: categoryId, amount }).select().single();
    if (error) throw error;
    set((s) => ({ budgets: upsertList(s.budgets, data as Budget) }));
  }
  checkBudgetAlerts();
}

export async function deleteBudget(id: string) {
  const { error } = await supabase.from('budgets').delete().eq('id', id);
  if (error) throw error;
  set((s) => ({ budgets: removeFrom(s.budgets, id) }));
}

export async function saveRecurring(r: Partial<Recurring> & { id?: string }) {
  const roomId = get().roomId!;
  const { id, created_at, updated_at, created_by, room_id, ...fields } = r;
  void created_at; void updated_at; void created_by; void room_id;
  const q = id
    ? supabase.from('recurring').update(fields).eq('id', id).select().single()
    : supabase.from('recurring').insert({ ...fields, room_id: roomId }).select().single();
  const { data, error } = await q;
  if (error) throw error;
  set((s) => ({ recurring: upsertList(s.recurring, data as Recurring, (a, b) => a.next_due.localeCompare(b.next_due)) }));
}

export async function deleteRecurring(id: string) {
  const { error } = await supabase.from('recurring').delete().eq('id', id);
  if (error) throw error;
  set((s) => ({ recurring: removeFrom(s.recurring, id) }));
}

export async function payRecurring(id: string) {
  const { error } = await supabase.rpc('pay_recurring', { p_recurring: id });
  if (error) throw error;
  await loadRoom(get().roomId!);
}

// ---------------------------------------------------------------------------
// Aksi: wallet
// ---------------------------------------------------------------------------

export type WalletInput = Pick<Wallet, 'name' | 'icon' | 'color' | 'description' | 'active'> &
  Partial<Pick<Wallet, 'kind' | 'owner_person_id'>> & { id?: string };

export async function saveWallet(w: WalletInput): Promise<Wallet> {
  const s = get();
  const roomId = s.roomId!;
  const base = { name: w.name.trim(), icon: w.icon, color: w.color, description: w.description?.trim() || null, active: w.active };
  const q = w.id
    ? supabase.from('wallets').update(base).eq('id', w.id).select().single()
    : supabase.from('wallets').insert({
        ...base, room_id: roomId, kind: w.kind ?? 'personal',
        owner_person_id: (w.kind ?? 'personal') === 'personal' ? w.owner_person_id ?? myPersonId(s) : null,
        sort_order: s.wallets.length,
      }).select().single();
  const { data, error } = await q;
  if (error) throw error;
  set((st) => ({ wallets: sortWallets(upsertList(st.wallets, data as Wallet)) }));
  if (!w.id) {
    // Akses dibuat oleh trigger di server
    const { data: acc } = await supabase.from('wallet_access').select('*').eq('wallet_id', (data as Wallet).id);
    if (acc) set((st) => ({ walletAccess: [...st.walletAccess.filter((a) => a.wallet_id !== (data as Wallet).id), ...(acc as WalletAccess[])] }));
  }
  scheduleSnapshot();
  return data as Wallet;
}

/** Pemilik wallet pribadi mengatur apakah orang lain boleh melihat (VIEW ONLY) wallet tersebut. */
export async function setWalletViewer(walletId: string, personId: string, visible: boolean) {
  const { error } = await supabase.rpc('set_wallet_viewer', { p_wallet: walletId, p_person: personId, p_visible: visible });
  if (error) throw error;
  set((s) => ({
    walletAccess: visible
      ? [...s.walletAccess.filter((a) => !(a.wallet_id === walletId && a.person_id === personId)),
         { wallet_id: walletId, person_id: personId, room_id: s.roomId!, role: 'viewer', created_at: new Date().toISOString() }]
      : s.walletAccess.filter((a) => !(a.wallet_id === walletId && a.person_id === personId && a.role === 'viewer')),
  }));
}

export async function saveCategory(c: Partial<Category> & { id?: string }) {
  const roomId = get().roomId!;
  const { id, ...fields } = c;
  const q = id
    ? supabase.from('categories').update({ name: fields.name, icon: fields.icon, color: fields.color, default_necessity: fields.default_necessity, archived: fields.archived }).eq('id', id).select().single()
    : supabase.from('categories').insert({ ...fields, room_id: roomId }).select().single();
  const { data, error } = await q;
  if (error) throw error;
  set((s) => ({ categories: upsertList(s.categories, data as Category, (a, b) => a.sort_order - b.sort_order) }));
  return data as Category;
}

// ---------------------------------------------------------------------------
// Activity log, backup
// ---------------------------------------------------------------------------

export async function loadMoreActivity() {
  const s = get();
  const last = s.activity[s.activity.length - 1];
  if (!last || s.activityDone) return;
  const { data, error } = await supabase.from('activity_log').select('*').eq('room_id', s.roomId!).lt('id', last.id).order('id', { ascending: false }).limit(100);
  if (error) throw error;
  set({ activity: [...s.activity, ...((data ?? []) as Activity[])], activityDone: (data?.length ?? 0) < 100 });
}

export async function fetchEntityHistory(entityId: string): Promise<Activity[]> {
  const { data, error } = await supabase.from('activity_log').select('*').eq('entity_id', entityId).order('id', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Activity[];
}

/** Kumpulkan seluruh data ruang langsung dari server (termasuk transaksi yang dihapus). */
export async function collectBackup() {
  const roomId = get().roomId!;
  const [people, categories, transactions, budgets, recurring, wallets] = await Promise.all([
    fetchAll<Person>('people', roomId, 'created_at'),
    fetchAll<Category>('categories', roomId, 'sort_order'),
    fetchAll<Transaction>('transactions', roomId, 'occurred_at'),
    fetchAll<Budget>('budgets', roomId, 'created_at'),
    fetchAll<Recurring>('recurring', roomId, 'next_due'),
    fetchAll<Wallet>('wallets', roomId, 'created_at'),
  ]);
  return {
    app: 'duitkita', version: 2, exported_at: new Date().toISOString(),
    room: { name: get().room?.name, timezone: get().room?.timezone },
    people, wallets, categories, transactions, budgets, recurring,
  };
}

export async function restoreBackup(payload: unknown) {
  const { data, error } = await supabase.rpc('restore_backup', { p_room: get().roomId, p_payload: payload });
  if (error) throw error;
  await loadRoom(get().roomId!);
  return data as { transactions: number; skipped: number; people: number; categories: number; budgets: number; recurring: number };
}
