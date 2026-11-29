import { create } from 'zustand';
import { Sheet } from './Sheet';
import { Button } from './Button';
import type { ReactNode } from 'react';

interface ConfirmState {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  tone: 'danger' | 'primary';
  resolve?: (v: boolean) => void;
}

const useConfirm = create<ConfirmState>(() => ({ open: false, title: '', confirmLabel: 'Ya', tone: 'primary' }));

export function confirmDialog(opts: { title: string; body?: ReactNode; confirmLabel?: string; tone?: 'danger' | 'primary' }): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirm.setState({ open: true, title: opts.title, body: opts.body, confirmLabel: opts.confirmLabel ?? 'Ya, lanjutkan', tone: opts.tone ?? 'primary', resolve });
  });
}

export function ConfirmHost() {
  const s = useConfirm();
  const close = (v: boolean) => {
    s.resolve?.(v);
    useConfirm.setState({ open: false, resolve: undefined });
  };
  return (
    <Sheet open={s.open} onClose={() => close(false)} title={s.title} labelledBy="confirm-title">
      {s.body && <div className="text-[15px] leading-relaxed text-ink-2">{s.body}</div>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={() => close(false)}>Batal</Button>
        <Button variant={s.tone === 'danger' ? 'danger' : 'primary'} onClick={() => close(true)}>{s.confirmLabel}</Button>
      </div>
    </Sheet>
  );
}
