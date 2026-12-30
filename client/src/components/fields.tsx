import { type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useId, useState } from 'react';
import { GrowingText } from './GrowingText.tsx';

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

interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> {
  label: string;
  hint?: string;
  value: string;
  onChange(value: string): void;
  /** Long lines are wrapped, but there are no paragraphs. */
  singleLine?: boolean;
}

/** Grows with its text, so that the end of it can always be seen and reached. */
export function TextArea({ label, hint, singleLine = false, className = '', onChange, onKeyDown, ...props }: TextAreaProps) {
  const id = useId();
  return (
    <Frame id={id} label={label} hint={hint}>
      <GrowingText
        id={id}
        look={`min-h-13 rounded-knopf border-[1.5px] border-braun-leise bg-creme px-3.5 py-2.5 text-base text-braun ${className}`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onKeyDown={(event) => {
          if (singleLine && event.key === 'Enter') event.preventDefault();
          onKeyDown?.(event);
        }}
        // Pasted text can bring line breaks along. One for one, so that the cursor stays in place.
        onChange={(event) => onChange(singleLine ? event.target.value.replace(/\n/g, ' ') : event.target.value)}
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
