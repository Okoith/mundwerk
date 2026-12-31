import { useEffect } from 'react';
import { openList, synchronise, useShopping } from './list.ts';

/** Not every phone tells when the network is back. */
const AGAIN = 30_000;

/** Opens the list of an account and keeps it up to date while the app is open. */
export function useSynchronisation(userId: string): void {
  const { pending } = useShopping();
  useEffect(() => {
    void openList(userId);
    const again = () => {
      if (!document.hidden) void synchronise();
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
    };
  }, [userId]);

  const isWaiting = pending > 0;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => !document.hidden && void synchronise(), AGAIN);
    return () => clearInterval(timer);
  }, [isWaiting]);
}
