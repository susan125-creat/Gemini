import clsx from 'clsx';
import type { ReactNode } from 'react';

export function Segmented<T extends string>({
  value, onChange, options, size = 'md', className, ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; activeClass?: string }[];
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={clsx('flex rounded-2xl bg-surface-3 p-1', className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={clsx(
              'flex flex-1 items-center justify-center gap-1.5 rounded-xl font-semibold transition-all duration-200',
              size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-10 px-3 text-[14px]',
              active ? clsx('bg-surface text-ink shadow-[0_1px_3px_rgb(0_0_0/0.1)]', o.activeClass) : 'text-ink-2 hover:text-ink',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
