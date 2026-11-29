import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import { formatNumber, parseRp } from '@/lib/money';

/** Input nominal Rupiah besar dengan pemisah ribuan langsung saat mengetik. */
export function AmountInput({
  value, onChange, autoFocus, id, tone = 'ink', quick = true,
}: {
  value: number;
  onChange: (n: number) => void;
  autoFocus?: boolean;
  id?: string;
  tone?: 'ink' | 'income' | 'expense';
  quick?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) setTimeout(() => ref.current?.focus(), 120);
  }, [autoFocus]);
  const display = value ? formatNumber(value) : '';
  return (
    <div>
      <label
        htmlFor={id}
        className="flex items-baseline gap-1.5 rounded-3xl border border-line bg-surface-2 px-5 py-4 transition focus-within:border-ink-3 focus-within:bg-surface"
      >
        <span className="text-xl font-semibold text-ink-3">Rp</span>
        <input
          ref={ref}
          id={id}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="0"
          aria-label="Nominal dalam Rupiah"
          value={display}
          onChange={(e) => onChange(parseRp(e.target.value))}
          className={clsx(
            'w-full min-w-0 bg-transparent text-[34px] font-bold leading-tight tracking-tight outline-none placeholder:text-line-2',
            tone === 'income' && 'text-pos',
            tone === 'expense' && 'text-ink',
          )}
        />
      </label>
      {quick && (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
          {[10_000, 20_000, 50_000, 100_000, 500_000].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(Math.min(value + n, 1_000_000_000_000))}
              className="shrink-0 rounded-full border border-line px-3 py-1.5 text-[13px] font-semibold text-ink-2 transition hover:border-ink-3 hover:text-ink active:scale-95"
            >
              +{n >= 1000 ? `${formatNumber(n / 1000)}rb` : n}
            </button>
          ))}
          {value > 0 && (
            <button type="button" onClick={() => onChange(0)} className="shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink">
              Hapus
            </button>
          )}
        </div>
      )}
    </div>
  );
}
