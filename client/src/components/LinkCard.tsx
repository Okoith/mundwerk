import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ForwardIcon } from './icons.tsx';

interface LinkCardProps {
  to: string;
  title: string;
  children?: ReactNode;
}

export function LinkCard({ to, title, children }: LinkCardProps) {
  return (
    <Link to={to} className="flex min-h-16 items-center gap-3 rounded-karte bg-creme px-4.5 py-3 shadow-karte">
      <span className="min-w-0 flex-1">
        <span className="block font-serif text-lg leading-tight wrap-anywhere">{title}</span>
        {children && <span className="mt-1 block text-[15px] text-braun-leise">{children}</span>}
      </span>
      <span className="flex-none text-braun-leise">
        <ForwardIcon size={20} />
      </span>
    </Link>
  );
}
