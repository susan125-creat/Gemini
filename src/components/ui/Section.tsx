import clsx from 'clsx';
import type { ReactNode } from 'react';

export function Card({ children, className, as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <As className={clsx('rounded-[24px] border border-line bg-surface', className)}>{children}</As>;
}

export function SectionHeader({ title, action, sub, id }: { title: ReactNode; action?: ReactNode; sub?: ReactNode; id?: string }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <h2 id={id} className="text-[16px] font-bold tracking-tight">{title}</h2>
        {sub && <p className="mt-0.5 text-[13px] text-ink-2">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, sub, action }: { title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 pb-5 pt-2 lg:pt-8">
      <div className="min-w-0">
        <h1 className="text-[26px] font-extrabold leading-tight tracking-tight lg:text-[30px]">{title}</h1>
        {sub && <p className="mt-1 text-[14px] text-ink-2">{sub}</p>}
      </div>
      {action}
    </header>
  );
}
