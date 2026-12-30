import type { User } from './api.ts';
import { useLoad } from './useLoad.ts';

export function useUsers() {
  const { data: users, setData, error, load } = useLoad<User[]>('/admin/users');

  const update = (changed: User) =>
    setData((current) => current?.map((user) => (user.id === changed.id ? changed : user)));

  return { users, error, load, update };
}
