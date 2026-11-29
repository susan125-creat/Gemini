import { describe, expect, it } from 'vitest';
import { decryptBackup, encryptBackup } from '../crypto';

describe('backup terenkripsi', () => {
  it('bisa dibuka dengan kata sandi yang benar', async () => {
    const payload = { app: 'duitkita', transactions: [{ id: '1', amount: 35000, note: 'Martabak' }] };
    const file = await encryptBackup(payload, 'rahasia-kita-123', 'Ruang');
    expect(JSON.stringify(file)).not.toContain('Martabak');
    expect(await decryptBackup(file, 'rahasia-kita-123')).toEqual(payload);
  });
  it('menolak kata sandi yang salah', async () => {
    const file = await encryptBackup({ a: 1 }, 'benar-sekali', 'Ruang');
    await expect(decryptBackup(file, 'salah')).rejects.toThrow('WRONG_PASSWORD');
  });
});
