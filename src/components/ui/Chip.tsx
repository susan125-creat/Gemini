import clsx from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Chip({
  active, children, className, icon, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={clsx(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-semibold transition active:scale-95',
        active ? 'border-ink bg-ink text-paper' : 'border-line bg-surface text-ink-2 hover:border-ink-3 hover:text-ink',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
