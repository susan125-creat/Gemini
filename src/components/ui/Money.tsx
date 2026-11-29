import clsx from 'clsx';
import { formatRp } from '@/lib/money';

/** Nominal dengan "Rp" lebih kecil dan naik sedikit — untuk angka besar. */
export function BigMoney({ value, className, signed }: { value: number; className?: string; signed?: boolean }) {
  const neg = value < 0;
  const digits = formatRp(Math.abs(value)).slice(2);
  return (
    <span className={clsx('inline-flex items-start font-bold tracking-[-0.03em]', className)}>
      <span className="mr-1 mt-[0.18em] text-[0.42em] font-semibold tracking-normal opacity-75">{neg ? '−' : signed ? '+' : ''}Rp</span>
      <span>{digits}</span>
    </span>
  );
}

export function TxAmount({ type, amount, className }: { type: 'income' | 'expense' | 'transfer'; amount: number; className?: string }) {
  return (
    <span className={clsx('tnum whitespace-nowrap font-bold', type === 'income' ? 'text-pos' : type === 'transfer' ? 'text-ink-2' : 'text-ink', className)}>
      {type === 'income' ? '+' : type === 'expense' ? '−' : ''}{formatRp(amount)}
    </span>
  );
}
