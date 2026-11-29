/** Terjemahkan error backend menjadi pesan yang jelas untuk pengguna. */
const MESSAGES: Record<string, string> = {
  INVALID_CODE: 'Kode ruang tidak ditemukan. Periksa lagi kodenya, atau minta kode terbaru dari pasanganmu.',
  RATE_LIMITED: 'Terlalu banyak percobaan. Tunggu 15 menit lalu coba lagi.',
  DEVICE_REVOKED: 'Akses perangkat ini sudah dicabut oleh admin ruang.',
  ROOM_FULL: 'Ruang ini sudah memiliki terlalu banyak perangkat aktif.',
  NAME_REQUIRED: 'Isi nama kamu dulu.',
  LAST_ADMIN: 'Ruang harus punya minimal satu admin. Jadikan perangkat lain admin terlebih dahulu.',
  FORBIDDEN: 'Perangkat ini tidak punya izin untuk tindakan tersebut.',
  NOT_A_MEMBER: 'Perangkat ini bukan anggota ruang.',
  NO_DEVICE_SESSION: 'Sesi perangkat belum siap. Muat ulang halaman.',
  INVALID_BACKUP: 'File ini bukan backup DUIT KITA.',
  INVALID_CATEGORY: 'Kategori tidak valid.',
  INVALID_SUBCATEGORY: 'Subkategori tidak cocok dengan kategorinya.',
};

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const e = err as { code?: string; message?: string; status?: number } | null;
  if (!e) return false;
  const msg = String(e.message ?? '');
  return (!e.code && /fetch|network|load failed|timeout/i.test(msg)) || e.status === 0;
}

export function errorMessage(err: unknown, fallback = 'Terjadi kesalahan. Coba lagi.'): string {
  if (!err) return fallback;
  if (isNetworkError(err)) return 'Tidak ada koneksi internet. Coba lagi saat online.';
  const e = err as { message?: string; hint?: string; code?: string };
  const key = Object.keys(MESSAGES).find((k) => e.message?.includes(k));
  if (key) return MESSAGES[key];
  if (e.code === '23505') return 'Data dengan nama yang sama sudah ada.';
  if (e.code === '23514') return 'Data tidak valid. Periksa isian kamu.';
  if (e.code === '42501') return MESSAGES.FORBIDDEN;
  if (e.hint && !/grant/i.test(e.hint)) return e.hint;
  return fallback;
}
