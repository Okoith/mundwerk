import type { InputHTMLAttributes, ReactNode } from 'react';
import { CheckIcon } from './icons.tsx';

interface OptionCardProps extends InputHTMLAttributes<HTMLInputElement> {
  type: 'radio' | 'checkbox';
  title: string;
  children: ReactNode;
}

/** A choice with its explanation. The real field lies over the whole card, so all of it can be tapped. */
export function OptionCard({ title, children, type, checked, ...props }: OptionCardProps) {
  return (
    <label className="relative flex items-start gap-3.5 rounded-karte bg-creme px-4.5 py-4 shadow-karte has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-kuerbis">
      <input
        type={type}
        checked={checked}
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
        {...props}
      />
      <span
        aria-hidden="true"
        className={`mt-0.5 grid size-6 flex-none place-items-center border-2 ${type === 'radio' ? 'rounded-full' : 'rounded-md'} ${checked ? 'border-oliv bg-oliv text-creme' : 'border-braun-leise'}`}
      >
        {checked && (type === 'radio' ? <span className="size-2.5 rounded-full bg-creme" /> : <CheckIcon size={18} />)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-serif text-lg leading-tight">{title}</span>
        <span className="mt-1 block text-[15px] text-braun-leise">{children}</span>
      </span>
    </label>
  );
}
