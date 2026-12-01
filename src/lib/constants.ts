import type { Frequency, Necessity, PaymentMethod, TxType } from './types';

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'qris', label: 'QRIS' },
  { value: 'ewallet', label: 'E-wallet' },
  { value: 'bank', label: 'Transfer Bank' },
  { value: 'debit', label: 'Debit' },
  { value: 'credit', label: 'Kartu Kredit' },
  { value: 'gojek', label: 'Gojek' },
  { value: 'grab', label: 'Grab' },
  { value: 'other', label: 'Lainnya' },
];

export const paymentLabel = (v: PaymentMethod | null | undefined) =>
  PAYMENT_METHODS.find((p) => p.value === v)?.label ?? '—';

export const NECESSITY_LABEL: Record<Necessity, string> = { need: 'Kebutuhan', want: 'Keinginan' };

export const TX_TYPE_LABEL: Record<TxType, string> = {
  income: 'Pendapatan',
  expense: 'Pengeluaran',
  transfer: 'Transfer antar-wallet',
};

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: 'Mingguan',
  monthly: 'Bulanan',
  yearly: 'Tahunan',
};

/** Slot warna kategori 1–6 → variabel CSS (palet tervalidasi buta warna). */
export const slotColor = (slot: number | null | undefined) =>
  slot && slot >= 1 && slot <= 6 ? `var(--c${slot})` : 'var(--c-other)';

/** Warna avatar orang (latar lembut + tinta) per slot. */
export const AVATAR_TONES = [
  { bg: '#DDEDE5', fg: '#0F3B30' },
  { bg: '#FBEBCD', fg: '#6B4508' },
  { bg: '#DDE6FA', fg: '#1E3F86' },
  { bg: '#F8DDE4', fg: '#7A2440' },
  { bg: '#E7E0FA', fg: '#3F2C8A' },
  { bg: '#F1E2D3', fg: '#5E3615' },
];

export const AVATAR_EMOJIS = ['🙂', '😎', '🦊', '🐼', '🐯', '🌻', '🌙', '⭐️', '🍀', '🎧', '☕️', '🏸'];

export const CATEGORY_EMOJIS = [
  '🍜', '🍔', '☕️', '🧋', '🛒', '🚗', '🛵', '⛽️', '🏠', '💡', '📶', '📱', '💊', '🏥', '🎓', '👶',
  '🐱', '🎮', '🎬', '🎵', '👕', '💄', '✈️', '🏖️', '🎁', '🤲', '💳', '🧾', '🔧', '🏋️', '📚', '💼',
];

export const APP_NAME = 'DUIT KITA';
