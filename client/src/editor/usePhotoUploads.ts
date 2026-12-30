import { useCallback, useEffect, useRef, useState } from 'react';
import { findPhoto, forgetOldPhotos, forgetPhotos, keepPhoto, uploadPhoto } from '../photos.ts';
import { type Photo, newKey } from './form.ts';

export type UploadState =
  /** The share from 0 to 1. At 1 the server is still working on it. */
  { progress: number; error?: undefined } | { progress?: undefined; error: string };

export interface Uploads {
  states: ReadonlyMap<string, UploadState>;
  /** Address of a photo that only this phone has. */
  preview(key: string): string | undefined;
  /** Remembers a chosen file. It is uploaded as soon as the form contains it. */
  add(file: Blob): Promise<{ photo: Photo; kept: boolean }>;
  retry(key: string): void;
  /** Nothing of this draft is needed any more. */
  forget(): void;
}

/**
 * Uploads every photo of the form that has no id yet, also those from before the app was
 * closed. A photo that leaves the form is cancelled and starts again if it comes back.
 */
export function usePhotoUploads(photos: Photo[], onDone: (key: string, imageId: string) => void): Uploads {
  const [states, setStates] = useState<ReadonlyMap<string, UploadState>>(new Map());
  const jobs = useRef(new Map<string, AbortController>());
  const files = useRef(new Map<string, { file: Blob; url: string }>());
  const seen = useRef(new Set<string>());
  const done = useRef(onDone);
  done.current = onDone;

  const setOne = useCallback((key: string, state: UploadState | undefined) => {
    setStates((current) => {
      const next = new Map(current);
      if (state) next.set(key, state);
      else next.delete(key);
      return next;
    });
  }, []);

  const remember = useCallback((key: string, file: Blob) => {
    files.current.set(key, { file, url: URL.createObjectURL(file) });
  }, []);

  const start = useCallback(
    async (key: string) => {
      const job = new AbortController();
      jobs.current.set(key, job);
      setOne(key, { progress: 0 });
      try {
        if (!files.current.has(key)) {
          const file = await findPhoto(key);
          if (job.signal.aborted) return;
          if (!file) throw new Error('Dieses Foto ist auf dem Handy nicht mehr da. Entferne es und wähl es noch einmal aus.');
          remember(key, file);
        }
        const report = (progress: number) => !job.signal.aborted && setOne(key, { progress });
        const id = await uploadPhoto(files.current.get(key)!.file, report, job.signal);
        if (job.signal.aborted) return;
        done.current(key, id);
        setOne(key, undefined);
        void forgetPhotos([key]);
      } catch (reason) {
        // The job stays in the list, so that only "retry" starts it again.
        if (!job.signal.aborted) setOne(key, { error: (reason as Error).message });
      }
    },
    [setOne, remember],
  );

  const waiting = photos.filter(({ imageId }) => !imageId).map(({ key }) => key);
  useEffect(() => {
    for (const key of waiting) {
      seen.current.add(key);
      if (!jobs.current.has(key)) void start(key);
    }
    for (const [key, job] of jobs.current) {
      if (waiting.includes(key)) continue;
      job.abort();
      jobs.current.delete(key);
      setOne(key, undefined);
    }
  }, [waiting.join()]);

  useEffect(() => {
    void forgetOldPhotos();
    return () => {
      for (const job of jobs.current.values()) job.abort();
      jobs.current.clear();
      for (const { url } of files.current.values()) URL.revokeObjectURL(url);
      files.current.clear();
    };
  }, []);

  return {
    states,
    preview: (key) => files.current.get(key)?.url,
    async add(file) {
      const key = newKey();
      remember(key, file);
      seen.current.add(key);
      return { photo: { key, imageId: null }, kept: await keepPhoto(key, file) };
    },
    retry: (key) => void start(key),
    forget: () => void forgetPhotos(seen.current),
  };
}
