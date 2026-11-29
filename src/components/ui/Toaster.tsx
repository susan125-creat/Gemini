import clsx from 'clsx';
import { X } from 'lucide-react';
import { dismissToast, useApp } from '@/store/app';

export function Toaster() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] flex flex-col items-center gap-2 px-3 lg:bottom-6 lg:left-auto lg:right-6 lg:top-auto lg:items-end">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={clsx(
            'pointer-events-auto flex w-full max-w-sm animate-pop-in items-start gap-3 rounded-2xl px-4 py-3 text-[14px] font-medium shadow-pop',
            t.tone === 'error' ? 'bg-danger text-white dark:text-[#2a0f0d]' : 'bg-ink text-paper',
          )}
        >
          <span className="flex-1 leading-snug">{t.text}</span>
          <button onClick={() => dismissToast(t.id)} aria-label="Tutup notifikasi" className="-m-1 rounded-full p-1 opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
