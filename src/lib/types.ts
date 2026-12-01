export type TxType = 'income' | 'expense' | 'transfer';
export type Necessity = 'need' | 'want';
export type CategoryKind = 'income' | 'expense';
export type Platform = 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'other';
export type FormFactor = 'phone' | 'tablet' | 'desktop';
export type Frequency = 'weekly' | 'monthly' | 'yearly';
export type PaymentMethod = 'cash' | 'bank' | 'qris' | 'ewallet' | 'debit' | 'credit' | 'gojek' | 'grab' | 'other';
export type WalletKind = 'personal' | 'shared';
/** owner = pemilik, shared = anggota wallet bersama, viewer = hanya melihat (VIEW ONLY). */
export type WalletRole = 'owner' | 'shared' | 'viewer';

export interface Wallet {
  id: string;
  room_id: string;
  name: string;
  icon: string | null;
  color: number;
  kind: WalletKind;
  /** Wajib untuk wallet pribadi, null untuk wallet bersama. */
  owner_person_id: string | null;
  description: string | null;
  active: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WalletAccess {
  wallet_id: string;
  room_id: string;
  person_id: string;
  role: WalletRole;
  created_at: string;
}

export interface Room {
  id: string;
  name: string;
  timezone: string;
  leak_threshold: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Person {
  id: string;
  room_id: string;
  name: string;
  avatar: string | null;
  avatar_path: string | null;
  color: number;
  created_at: string;
}

export interface Device {
  id: string;
  room_id: string;
  device_id: string;
  person_id: string;
  device_name: string;
  platform: Platform;
  form_factor: FormFactor;
  user_agent: string | null;
  role: 'admin' | 'member';
  joined_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
}

export interface Category {
  id: string;
  room_id: string;
  kind: CategoryKind;
  parent_id: string | null;
  name: string;
  icon: string | null;
  color: number | null;
  default_necessity: Necessity | null;
  sort_order: number;
  archived: boolean;
  is_default: boolean;
  created_at: string;
}

export interface Transaction {
  id: string;
  room_id: string;
  type: TxType;
  /** Rupiah utuh (integer). Tidak pernah pecahan. */
  amount: number;
  category_id: string | null;
  subcategory_id: string | null;
  necessity: Necessity | null;
  reason: string | null;
  note: string | null;
  payment_method: PaymentMethod | null;
  occurred_at: string;
  person_id: string;
  /** Wallet tempat uang masuk (pendapatan) / keluar (pengeluaran) / sumber transfer. */
  wallet_id: string;
  /** Transfer: wallet sumber (= wallet_id) dan tujuan, dengan satu transfer_id. */
  source_wallet_id: string | null;
  destination_wallet_id: string | null;
  transfer_id: string | null;
  /** Kolom lama (transfer antar-orang sebelum ada wallet). */
  from_person_id: string | null;
  to_person_id: string | null;
  receipt_path: string | null;
  recurring_id: string | null;
  recurring_due: string | null;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  deleted_by: string | null;
  version: number;
  /** Lokal saja: belum terkirim ke server (offline). */
  _pending?: boolean;
}

export interface Budget {
  id: string;
  room_id: string;
  wallet_id: string;
  category_id: string | null;
  amount: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Recurring {
  id: string;
  room_id: string;
  wallet_id: string;
  name: string;
  type: 'income' | 'expense';
  amount: number;
  category_id: string | null;
  subcategory_id: string | null;
  necessity: Necessity | null;
  payment_method: PaymentMethod | null;
  frequency: Frequency;
  start_date: string;
  next_due: string;
  auto_post: boolean;
  active: boolean;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Activity {
  id: number;
  room_id: string;
  actor_device: string | null;
  actor_person: string | null;
  actor_name: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface RoomSecret {
  room_id: string;
  access_code: string;
  rotated_at: string;
}

export type TxDraft = Pick<
  Transaction,
  | 'type'
  | 'amount'
  | 'category_id'
  | 'subcategory_id'
  | 'necessity'
  | 'reason'
  | 'note'
  | 'payment_method'
  | 'occurred_at'
  | 'wallet_id'
  | 'destination_wallet_id'
  | 'receipt_path'
>;
