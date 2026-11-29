import clsx from 'clsx';

/** Dua lingkaran yang saling bertumpuk: dua orang, satu dompet. */
export function LogoMark({ size = 28, className, inverted }: { size?: number; className?: string; inverted?: boolean }) {
  return (
    <svg width={size * 1.45} height={size} viewBox="0 0 58 40" className={className} aria-hidden>
      <circle cx="20" cy="20" r="18" fill={inverted ? 'var(--on-brand)' : 'var(--brand)'} className={inverted ? '' : 'dark:fill-[var(--on-brand)]'} />
      <circle cx="38" cy="20" r="16.5" fill="none" stroke="var(--accent)" strokeWidth="3.5" />
    </svg>
  );
}

export function Wordmark({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={22} inverted={inverted} />
      <span className="text-[17px] font-extrabold tracking-[0.04em]">DUIT KITA</span>
    </span>
  );
}
