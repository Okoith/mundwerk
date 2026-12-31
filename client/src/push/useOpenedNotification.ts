import { useEffect } from 'react';
import { useNavigate } from 'react-router';

/** Goes where a notification leads to, if the app was open already. See public/push.js. */
export function useOpenedNotification(): void {
  const navigate = useNavigate();
  useEffect(() => {
    const onMessage = ({ data }: MessageEvent) => {
      const { type, path } = Object(data) as { type?: string; path?: string };
      if (type === 'open' && path?.startsWith('/')) void navigate(path);
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    // Messages from before the listener was there wait until this.
    navigator.serviceWorker?.startMessages();
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [navigate]);
}
