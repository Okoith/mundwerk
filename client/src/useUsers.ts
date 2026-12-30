import { useCallback, useEffect, useState } from 'react';
import { type User, request } from './api.ts';
import { useAction } from './useAction.ts';

export function useUsers() {
  const [users, setUsers] = useState<User[]>();
  const { error, run } = useAction();

  const load = useCallback(
    () => run(async () => setUsers(await request<User[]>('GET', '/admin/users'))),
    // "run" is new on every render but always does the same.
    [],
  );
  useEffect(() => void load(), [load]);

  const update = (changed: User) =>
    setUsers((current) => current?.map((user) => (user.id === changed.id ? changed : user)));

  return { users, error, load, update };
}
