import type { ReactNode } from 'react';
import type { UserStatus } from '../api.ts';

const statuses: Record<UserStatus, { label: string; look: string }> = {
  active: { label: 'aktiv', look: 'bg-salbei text-oliv-dunkel' },
  waiting: { label: 'wartet auf erstes Login', look: 'bg-kuerbis-hell text-espresso' },
  locked: { label: 'gesperrt', look: 'bg-rot text-creme' },
};

export function Pill({ look, children }: { look: string; children: ReactNode }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${look}`}>{children}</span>;
}

export function UserPills({ status, isAdmin }: { status: UserStatus; isAdmin: boolean }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {isAdmin && <Pill look="bg-oliv text-creme">Admin</Pill>}
      <Pill look={statuses[status].look}>{statuses[status].label}</Pill>
    </span>
  );
}
