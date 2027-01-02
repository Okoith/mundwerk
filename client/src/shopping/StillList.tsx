import { type MouseEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { holdStill, holdStillAtLeast, onArrival } from './list.ts';

/** After the last touch. Whoever ticks one thing often ticks the next one right away. */
const AFTER_TOUCH = 1000;
const AFTER_SCROLLING = 500;
/** If the end of a touch gets lost, the list must not stay as it is for ever. */
const LONGEST_TOUCH = 10_000;
/** What can be tapped, and the lines. */
const TARGETS = 'li, button, a, textarea';
/** Nobody sees that something has moved and taps on purpose in less than this. */
const TOO_FAST = 400;

/**
 * Keeps the shopping list in place while others change it. Nothing moves under a finger.
 * What is at the top of the screen stays there when something comes or goes above it. And
 * a tap that was on its way when a line did move does not count, it was meant for another.
 */
export function StillList({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  /** Where everything was before the change that is being rendered. */
  const before = useRef<Map<Element, number> | undefined>(undefined);
  /** What stayed in its place when it changed last. */
  const steady = useRef(new Set<Element>());
  const changedAt = useRef(-Infinity);
  const isTooFast = useRef(false);

  useEffect(() => {
    const scroller = root.current?.closest('main');
    if (!scroller) return;
    // Otherwise some browsers correct the position a second time.
    scroller.style.overflowAnchor = 'none';
    const hold = () => holdStill(LONGEST_TOUCH);
    const release = () => holdStill(AFTER_TOUCH);
    const onTouchEnd = ({ touches }: TouchEvent) => touches.length === 0 && release();
    const onMouse = ({ pointerType, type }: globalThis.PointerEvent) => pointerType === 'mouse' && (type === 'pointerdown' ? hold() : release());
    const onScroll = () => holdStillAtLeast(AFTER_SCROLLING);
    const stopListening = onArrival(() => {
      const { top, bottom } = scroller.getBoundingClientRect();
      before.current = new Map();
      for (const element of root.current?.querySelectorAll(TARGETS) ?? []) {
        const place = element.getBoundingClientRect();
        if (place.bottom > top && place.top < bottom) before.current.set(element, place.top);
      }
    });
    window.addEventListener('touchstart', hold, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);
    window.addEventListener('pointerdown', onMouse);
    window.addEventListener('pointerup', onMouse);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.style.overflowAnchor = '';
      stopListening();
      window.removeEventListener('touchstart', hold);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('pointerdown', onMouse);
      window.removeEventListener('pointerup', onMouse);
      scroller.removeEventListener('scroll', onScroll);
      holdStill(0);
    };
  }, []);

  useLayoutEffect(() => {
    const places = before.current;
    const scroller = root.current?.closest('main');
    before.current = undefined;
    if (!places || !scroller) return;
    const typing = document.activeElement;
    // Whoever is writing keeps the field where it is, everyone else the first line that is still there.
    const anchor = typing && places.has(typing) ? typing : [...places.keys()].find((element) => element.matches('li') && element.isConnected);
    if (anchor) scroller.scrollTop += anchor.getBoundingClientRect().top - places.get(anchor)!;
    steady.current = new Set([...places].flatMap(([element, top]) => (element.isConnected && Math.abs(element.getBoundingClientRect().top - top) <= 1 ? [element] : [])));
    changedAt.current = performance.now();
  });

  function onPointerDown({ target }: PointerEvent) {
    const aimed = (target as Element).closest(TARGETS);
    isTooFast.current = aimed !== null && !steady.current.has(aimed) && performance.now() - changedAt.current < TOO_FAST;
  }

  function onClick(event: MouseEvent) {
    // Keyboard and screen reader say what they are on, and do not aim.
    if (event.detail === 0 || !isTooFast.current) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div ref={root} onPointerDownCapture={onPointerDown} onClickCapture={onClick}>
      {children}
    </div>
  );
}
