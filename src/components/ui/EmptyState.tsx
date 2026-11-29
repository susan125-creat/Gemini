import type { ReactNode } from 'react';
import { LogoMark } from './Logo';

export function EmptyState({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 opacity-80">{icon ?? <LogoMark size={34} />}</div>
      <p className="text-[16px] font-bold">{title}</p>
      {body && <p className="mt-1 max-w-xs text-[14px] text-ink-2">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
