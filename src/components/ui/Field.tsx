import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useId } from 'react';
import clsx from 'clsx';

export function Field({ label, hint, error, children, htmlFor, optional }: {
  label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; htmlFor?: string; optional?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="flex items-baseline justify-between text-[13px] font-semibold text-ink-2">
        <span>{label}</span>
        {optional && <span className="font-normal text-ink-3">opsional</span>}
      </label>
      {children}
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : hint ? <p className="text-[13px] text-ink-3">{hint}</p> : null}
    </div>
  );
}

export const inputClass =
  'block w-full rounded-2xl border border-line bg-surface-2 px-4 py-3 text-[15px] text-ink placeholder:text-ink-3 outline-none transition focus:border-ink-3 focus:bg-surface focus:ring-4 focus:ring-[color-mix(in_srgb,var(--need)_14%,transparent)]';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(
  { className, ...rest }, ref,
) {
  return <input ref={ref} className={clsx(inputClass, className)} {...rest} />;
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea(
  { className, ...rest }, ref,
) {
  return <textarea ref={ref} rows={2} className={clsx(inputClass, 'resize-none', className)} {...rest} />;
});

export function useFieldId(prefix = 'f') {
  return `${prefix}-${useId().replace(/:/g, '')}`;
}
