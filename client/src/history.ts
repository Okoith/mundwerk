import { type RefObject, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';

// Both only live as long as the open app. After that everything starts at the top.
const positions = new Map<string, number>();
const visited: string[] = [];

/** Where we are in the history of the browser, as React Router notes it. */
const currentIndex = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/** Brings every page back to where it was when going back. New pages start at the top. */
export function usePageMemory(main: RefObject<HTMLElement | null>): void {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const before = useRef('');

  useLayoutEffect(() => {
    visited[currentIndex()] = pathname;
    const page = main.current;
    const samePage = before.current === pathname;
    before.current = pathname;
    if (!page) return;
    // A filter or search text changes the address, but nobody has left the page.
    if (!samePage || type !== 'REPLACE') page.scrollTop = type === 'POP' ? (positions.get(key) ?? 0) : 0;
    positions.set(key, page.scrollTop);
    const remember = () => positions.set(key, page.scrollTop);
    page.addEventListener('scroll', remember, { passive: true });
    return () => page.removeEventListener('scroll', remember);
  }, [key, pathname]);
}

export function scrollToTop(page: HTMLElement | null): void {
  const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  page?.scrollTo({ top: 0, behavior: isCalm ? 'instant' : 'smooth' });
}

const LISTS: Record<string, string> = {
  '/': 'Zurück zum Start',
  '/suche': 'Zurück zur Suche',
  '/gemerkt': 'Zurück zu Gemerkt',
};

/** Back to the page this one was opened from, or there anew after a restart. */
export function useReturnTo(path: string): () => void {
  const navigate = useNavigate();
  return () => void (visited[currentIndex() - 1] === path ? navigate(-1) : navigate(path, { replace: true }));
}

/** The way back to the list someone came from, with search, filter and position. */
export function useWayBack(): { label: string; goBack?: () => void } {
  const navigate = useNavigate();
  const index = currentIndex();
  // What lies between is the editor and the recipe itself.
  for (let earlier = index - 1; earlier >= 0; earlier -= 1) {
    const label = LISTS[visited[earlier] ?? ''];
    if (label) return { label, goBack: () => void navigate(earlier - index) };
  }
  return { label: LISTS['/']! };
}
