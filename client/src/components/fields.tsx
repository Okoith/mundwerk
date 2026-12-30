import { type InputHTMLAttributes, type ReactNode, useId, useState } from 'react';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export const inputLook =
  'h-13 w-full rounded-knopf border-[1.5px] border-braun-leise bg-creme px-3.5 text-base text-braun';

function Frame({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-bold">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[15px] text-braun-leise">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, hint, className = '', ...props }: FieldProps) {
  const id = useId();
  return (
    <Frame id={id} label={label} hint={hint}>
      <input
        id={id}
        className={`${inputLook} ${className}`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
      />
    </Frame>
  );
}

interface PasswordFieldProps extends Omit<FieldProps, 'type'> {
  /** Tells password managers whether to fill in or to suggest a password. */
  autoComplete: 'current-password' | 'new-password';
}

export function PasswordField({ label, hint, ...props }: PasswordFieldProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <Frame id={id} label={label} hint={hint}>
      <div className="relative">
        <input
          id={id}
          className={`${inputLook} pr-26`}
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={hint ? `${id}-hint` : undefined}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={`${label} ${visible ? 'verbergen' : 'anzeigen'}`}
          className="absolute inset-y-0 right-0 min-w-24 cursor-pointer rounded-knopf px-3 text-[15px] font-bold text-oliv"
        >
          {visible ? 'Verbergen' : 'Anzeigen'}
        </button>
      </div>
    </Frame>
  );
}

/** Always present, so that screen readers notice when an error appears. */
export function FormError({ message }: { message: string }) {
  return (
    <div role="alert" className="font-bold text-rot empty:hidden">
      {message}
    </div>
  );
}
