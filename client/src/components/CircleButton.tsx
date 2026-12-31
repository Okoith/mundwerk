import type { ReactNode } from 'react';

/** Large button on olive, from 05 and 06. */
export function CircleButton({ label, onClick, disabled, children }: { label: string; onClick(): void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex cursor-pointer flex-col items-center gap-3 text-[17px] font-extrabold disabled:opacity-60">
      <span className="grid size-24 place-items-center rounded-full border-7 border-creme/20 bg-kuerbis bg-clip-padding text-espresso">{children}</span>
      {label}
    </button>
  );
}
