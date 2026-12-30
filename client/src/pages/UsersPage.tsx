import { Link } from 'react-router';
import { LinkCard } from '../components/LinkCard.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { UserPills } from '../components/StatusPill.tsx';
import { useUsers } from '../useUsers.ts';

export function UsersPage() {
  const { users, error, load } = useUsers();
  return (
    <Page title="Benutzer" back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      <Link
        to="/verwaltung/benutzer/neu"
        className="mb-5 flex min-h-13 items-center justify-center rounded-knopf bg-kuerbis px-4 font-extrabold text-espresso"
      >
        Benutzer anlegen
      </Link>
      {users ? (
        <ul className="flex flex-col gap-3">
          {users.map((user) => (
            <li key={user.id}>
              <LinkCard to={`/verwaltung/benutzer/${user.id}`} title={user.name}>
                <UserPills status={user.status} isAdmin={user.isAdmin} />
              </LinkCard>
            </li>
          ))}
        </ul>
      ) : (
        <LoadState error={error} onRetry={load} />
      )}
    </Page>
  );
}
