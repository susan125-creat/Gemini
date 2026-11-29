/**
 * Uang disimpan & dihitung sebagai bilangan bulat Rupiah (tanpa floating point).
 * Rupiah tidak memakai sen dalam transaksi sehari-hari, jadi integer sudah tepat.
 */
export const MAX_AMOUNT = 1_000_000_000_000; // Rp1 triliun

const grouping = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

/** 1500000 → "Rp1.500.000" */
export function formatRp(value: number, opts: { sign?: boolean } = {}): string {
  const n = Math.round(value);
  const abs = grouping.format(Math.abs(n));
  if (n < 0) return `−Rp${abs}`;
  if (opts.sign && n > 0) return `+Rp${abs}`;
  return `Rp${abs}`;
}

/** Angka tanpa awalan: 1500000 → "1.500.000" */
export function formatNumber(value: number): string {
  return grouping.format(Math.round(value));
}

/** Ringkas untuk sumbu grafik: 1.250.000 → "1,25 jt", 500.000 → "500 rb" */
export function formatCompact(value: number): string {
  const n = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  const fmt = (x: number, digits: number) =>
    new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(x);
  if (n >= 1_000_000_000) return `${sign}${fmt(n / 1_000_000_000, 1)} M`;
  if (n >= 1_000_000) return `${sign}${fmt(n / 1_000_000, n >= 10_000_000 ? 0 : 1)} jt`;
  if (n >= 1_000) return `${sign}${fmt(n / 1_000, 0)} rb`;
  return `${sign}${fmt(n, 0)}`;
}

/** Ambil digit saja: "Rp 35.000" → 35000. Mengembalikan 0 jika kosong. */
export function parseRp(input: string): number {
  const digits = input.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return 0;
  const n = Number(digits.slice(0, 13));
  return Math.min(n, MAX_AMOUNT);
}

export function isValidAmount(n: number): boolean {
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_AMOUNT;
}

/** Persentase aman (hindari pembagian nol). */
export function percent(part: number, whole: number): number {
  if (!whole) return 0;
  return (part / whole) * 100;
}

export function formatPct(value: number, digits = 0): string {
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits }).format(value)}%`;
}

/** Perubahan relatif dalam persen, null bila pembanding nol. */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
