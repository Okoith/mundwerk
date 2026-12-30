import { useEffect, useRef } from 'react';

/** Below this it is the address bar, not a keyboard. */
const KEYBOARD = 120;

/**
 * Fits an element into what the on-screen keyboard leaves free. Android can do that
 * by itself ("interactive-widget" in index.html). The iPhone lays the keyboard over
 * the page instead and pushes the page up.
 */
export function useKeyboardSpace() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    let height = window.innerHeight;

    const showFocused = () => {
      const field = document.activeElement;
      if (field?.matches('input, textarea, select') && ref.current?.contains(field)) {
        field.scrollIntoView({ block: 'nearest' });
      }
    };
    const fit = () => {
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

    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
    };
  }, []);

  return ref;
}
