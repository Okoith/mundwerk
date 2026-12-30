import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Below this it is the address bar, not a keyboard. */
const KEYBOARD = 120;
/** Longer than the way of the focus from one field to the next. */
const PAUSE = 300;

let isOpen = false;
const listeners = new Set<() => void>();

function setOpen(next: boolean) {
  if (next === isOpen) return;
  isOpen = next;
  for (const listener of listeners) listener();
}

/** Whether the on-screen keyboard is open. Never on a computer, there it does not take any space. */
export const useKeyboardOpen = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => isOpen,
  );

const isTyping = () => Boolean(document.activeElement?.matches('input, textarea'));

/**
 * Fits an element into what the on-screen keyboard leaves free. Android can do that
 * by itself ("interactive-widget" in index.html). The iPhone lays the keyboard over
 * the page instead and pushes the page up.
 */
export function useKeyboardSpace() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    const isTouch = window.matchMedia('(pointer: coarse)');
    let height = window.innerHeight;
    // No browser tells whether the keyboard is open. On Android only the window gets
    // lower, so it takes the full height to compare with, one for each way to hold it.
    const fullHeights = new Map<number, number>();
    let width = window.innerWidth;
    let timer: ReturnType<typeof setTimeout>;

    const showFocused = () => {
      const field = document.activeElement;
      if (field?.matches('input, textarea, select') && ref.current?.contains(field)) {
        field.scrollIntoView({ block: 'nearest' });
      }
    };

    const detect = () => {
      // Zooming in makes the visible part smaller as well, "scale" takes that out again.
      const visible = viewport ? viewport.height * viewport.scale : window.innerHeight;
      if (width !== window.innerWidth) {
        width = window.innerWidth;
        // Turned with an open keyboard, so this height is not the full one.
        if (isOpen && isTyping() && !fullHeights.has(width)) fullHeights.set(width, window.innerHeight + KEYBOARD + 1);
      }
      const full = Math.max(fullHeights.get(width) ?? 0, window.innerHeight);
      fullHeights.set(width, full);
      const isCovered = isTouch.matches && full - visible > KEYBOARD;
      // Two apps side by side also make the window lower. Then nobody is typing yet.
      setOpen(isCovered && (isOpen || isTyping()));
    };

    const fit = () => {
      detect();
      const shell = ref.current;
      if (!shell || !viewport) return;
      // Someone who zooms in wants to see details, not a new layout.
      const covered = viewport.scale === 1 && window.innerHeight - viewport.height > KEYBOARD;
      shell.style.height = covered ? `${viewport.height}px` : '';
      shell.style.transform = covered ? `translateY(${viewport.offsetTop}px)` : '';
      const available = covered ? viewport.height : window.innerHeight;
      if (available < height) showFocused();
      height = available;
    };

    // On the way to the next field nothing has the focus for a moment.
    const onFocusOut = () => {
      clearTimeout(timer);
      timer = setTimeout(() => !isTyping() && setOpen(false), PAUSE);
    };
    // The keyboard may have been faster than the focus, or have stayed open.
    const onFocusIn = () => {
      clearTimeout(timer);
      detect();
    };

    detect();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      clearTimeout(timer);
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('focusin', onFocusIn);
      setOpen(false);
    };
  }, []);

  return ref;
}
