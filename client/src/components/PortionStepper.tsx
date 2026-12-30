import type { ReactNode } from 'react';
import { LIMITS } from '../../../shared/recipe.ts';

interface PortionStepperProps {
  value: number;
  onChange(value: number): void;
  className?: string;
  children: ReactNode;
}

export const portionsText = (count: number) => `${count} ${count === 1 ? 'Portion' : 'Portionen'}`;

export function PortionStepper({ value, onChange, className = '', children }: PortionStepperProps) {
  const button = (label: string, sign: string, next: number) => (
    <button
      type="button"
      aria-label={label}
      // Not "disabled", that would take the focus away at the last step.
      aria-disabled={next < 1 || next > LIMITS.portions}
      onClick={() => next >= 1 && next <= LIMITS.portions && onChange(next)}
      className="size-11 flex-none cursor-pointer touch-manipulation rounded-full bg-oliv text-[22px] leading-none font-extrabold text-creme aria-disabled:cursor-default aria-disabled:opacity-40"
    >
      {sign}
    </button>
  );
  return (
    <div className={`flex items-center ${className}`}>
      {button('Eine Portion weniger', '−', value - 1)}
      <span aria-live="polite" className="text-center font-extrabold">
        {children}
      </span>
      {button('Eine Portion mehr', '+', value + 1)}
    </div>
  );
}
