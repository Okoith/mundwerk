/**
 * Keeps the screen on until the returned function is called. The browser gives it back
 * whenever the app is not visible, so it is asked for again on every return.
 */
export function keepScreenOn(onChange: (isOn: boolean) => void = () => {}): () => void {
  let screen: WakeLockSentinel | undefined;
  let isDone = false;
  const ask = async () => {
    if (document.hidden || isDone) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (isDone) return void lock.release();
      screen = lock;
      onChange(true);
    } catch {
      // Not available, or refused because the battery is low.
      if (!isDone && !document.hidden) onChange(false);
    }
  };
  const onVisibility = () => void ask();
  document.addEventListener('visibilitychange', onVisibility);
  void ask();
  return () => {
    isDone = true;
    document.removeEventListener('visibilitychange', onVisibility);
    void screen?.release();
  };
}
