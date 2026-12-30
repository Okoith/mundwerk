let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs work that needs much memory one after the other. A photo and a password at the
 * same time would exceed the limit of the container, see docker-compose.yml.
 */
export function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}
