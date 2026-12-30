import { useState } from 'react';

/** Runs one request at a time and keeps its error for display. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Das hat nicht geklappt. Versuch es noch einmal.');
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}
