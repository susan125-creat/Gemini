import { describe, expect, it } from 'vitest';
import { formatCompact, formatRp, parseRp, pctChange, isValidAmount } from '../money';

describe('money', () => {
  it('memformat Rupiah Indonesia', () => {
    expect(formatRp(1_000_000)).toBe('Rp1.000.000');
    expect(formatRp(35_000)).toBe('Rp35.000');
    expect(formatRp(0)).toBe('Rp0');
    expect(formatRp(-25_000)).toBe('−Rp25.000');
    expect(formatRp(500_000, { sign: true })).toBe('+Rp500.000');
  });
  it('mem-parse input pengguna menjadi integer', () => {
    expect(parseRp('Rp 35.000')).toBe(35000);
    expect(parseRp('1.250.000')).toBe(1250000);
    expect(parseRp('')).toBe(0);
    expect(parseRp('007')).toBe(7);
    expect(parseRp('abc')).toBe(0);
  });
  it('tidak memakai floating point (0,1 + 0,2 klasik tidak relevan)', () => {
    const items = [10_000, 15_000, 12_000, 18_000, 20_000];
    expect(items.reduce((a, b) => a + b, 0)).toBe(75_000);
    expect(isValidAmount(10.5)).toBe(false);
    expect(isValidAmount(-1)).toBe(false);
    expect(isValidAmount(1)).toBe(true);
  });
  it('format ringkas untuk sumbu grafik', () => {
    expect(formatCompact(1_250_000)).toBe('1,3 jt');
    expect(formatCompact(500_000)).toBe('500 rb');
    expect(formatCompact(12_000_000)).toBe('12 jt');
  });
  it('perubahan persen aman dari pembagian nol', () => {
    expect(pctChange(92, 100)).toBe(-8);
    expect(pctChange(5, 0)).toBeNull();
  });
});
