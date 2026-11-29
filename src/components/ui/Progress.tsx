import clsx from 'clsx';

/** Meter budget: isian membawa status (normal → peringatan → lewat). */
export function Meter({ pct, state, label, thin }: { pct: number; state: 'ok' | 'warn' | 'over'; label?: string; thin?: boolean }) {
  const fill = state === 'over' ? 'var(--danger)' : state === 'warn' ? 'var(--want)' : 'var(--income)';
  const track = state === 'over' ? 'var(--danger-soft)' : state === 'warn' ? 'var(--warn-soft)' : 'var(--ok-soft)';
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(pct, 100))}
      aria-label={label}
      className={clsx('w-full overflow-hidden rounded-full', thin ? 'h-1.5' : 'h-2.5')}
      style={{ background: track }}
    >
      <div className="h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.min(pct, 100)}%`, background: fill }} />
    </div>
  );
}
