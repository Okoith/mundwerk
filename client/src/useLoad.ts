import { useCallback, useEffect, useState } from 'react';
import { request } from './api.ts';
import { useAction } from './useAction.ts';

/** Loads something when the page opens. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T>();
  const { error, run } = useAction();

  const load = useCallback(
    () => run(async () => setData(await request<T>('GET', path))),
    // "run" is new on every render but always does the same.
    [path],
  );
  useEffect(() => void load(), [load]);

  return { data, setData, error, load };
}
