import type { ReactNode } from 'react';
import plate from '../assets/teller.svg';

interface EmptyStateProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="rounded-karte bg-creme p-2 pb-5 shadow-karte">
      <img src={plate} alt="" className="h-43 w-full rounded-knopf object-cover" />
      <div className="px-2.5 pt-4">
        <p className="font-serif text-[21px] leading-tight">{title}</p>
        <p className="mt-2 text-braun-leise">{children}</p>
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  );
}
