import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

const MAX_SCALE = 5;

interface PhotoViewerProps {
  /** Addresses of the pages, in their order. */
  photos: string[];
  /** More buttons beside the ones for the size. */
  children?: ReactNode;
}

/** Pages to read in, one at a time. Two fingers or the buttons make them larger. */
export function PhotoViewer({ photos, children }: PhotoViewerProps) {
  const [index, setIndex] = useState(0);
  const current = Math.min(index, photos.length - 1);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-espresso text-creme">
      <Zoomable key={photos[current]} url={photos[current]!} label={photos.length > 1 ? `Foto ${current + 1} von ${photos.length}` : 'Foto vom Original'}>
        {photos.length > 1 && (
          <>
            <ViewerButton label="Voriges Foto" off={current === 0} onClick={() => setIndex(current - 1)}>
              ‹
            </ViewerButton>
            <span className="flex-none text-[15px] font-bold tabular-nums">
              {current + 1} / {photos.length}
            </span>
            <ViewerButton label="Nächstes Foto" off={current === photos.length - 1} onClick={() => setIndex(current + 1)}>
              ›
            </ViewerButton>
          </>
        )}
      </Zoomable>
      {children}
    </div>
  );
}

function Zoomable({ url, label, children }: { url: string; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [scale, setScale] = useState(1);
  const [isBroken, setBroken] = useState(false);
  /** The point that stays where it is: its share of the picture, and its place in the box. */
  const anchor = useRef({ x: 0.5, y: 0, left: 0, top: 0 });
  const live = useRef(scale);
  live.current = scale;

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setSpace({ width: entry!.contentRect.width, height: entry!.contentRect.height }));
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, []);

  function zoom(next: number, left = box.current!.clientWidth / 2, top = box.current!.clientHeight / 2) {
    const { scrollLeft, scrollTop, scrollWidth, scrollHeight } = box.current!;
    anchor.current = { x: (scrollLeft + left) / scrollWidth, y: (scrollTop + top) / scrollHeight, left, top };
    setScale(Math.min(MAX_SCALE, Math.max(1, next)));
  }

  useLayoutEffect(() => {
    const { x, y, left, top } = anchor.current;
    const { scrollWidth, scrollHeight } = box.current!;
    box.current!.scrollTo(x * scrollWidth - left, y * scrollHeight - top);
  }, [scale]);

  // Not through React: its touch listeners may not stop the browser.
  useEffect(() => {
    const element = box.current!;
    let start: { distance: number; scale: number } | undefined;
    const measure = ({ touches: [a, b] }: TouchEvent) => Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY);
    const onStart = (event: TouchEvent) => {
      start = event.touches.length === 2 ? { distance: measure(event), scale: live.current } : undefined;
    };
    const onMove = (event: TouchEvent) => {
      if (!start || event.touches.length !== 2) return;
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      const [a, b] = event.touches;
      zoom((start.scale * measure(event)) / start.distance, (a!.clientX + b!.clientX) / 2 - left, (a!.clientY + b!.clientY) / 2 - top);
    };
    element.addEventListener('touchstart', onStart, { passive: true });
    element.addEventListener('touchmove', onMove, { passive: false });
    return () => {
      element.removeEventListener('touchstart', onStart);
      element.removeEventListener('touchmove', onMove);
    };
  }, []);

  const fit = size ? Math.min(space.width / size.width, space.height / size.height) : 0;
  return (
    <>
      <div ref={box} tabIndex={0} role="group" aria-label={`${label}, verschiebbar`} className="flex min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto overscroll-contain">
        {isBroken ? (
          <p role="alert" className="m-auto px-seite text-center">
            Das Foto lädt gerade nicht. Prüf dein Internet und öffne es noch einmal.
          </p>
        ) : (
          <img
            src={url}
            alt={label}
            onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => setSize({ width, height })}
            onError={() => setBroken(true)}
            className="m-auto max-w-none flex-none"
            style={size ? { width: size.width * fit * scale, height: size.height * fit * scale } : { visibility: 'hidden', width: 1, height: 1 }}
          />
        )}
      </div>
      <div className="flex flex-none items-center justify-center gap-2 px-2 py-1">
        {children}
        <ViewerButton label="Foto kleiner" off={scale <= 1} onClick={() => zoom(scale / 1.6)}>
          −
        </ViewerButton>
        <ViewerButton label="Foto größer" off={scale >= MAX_SCALE} onClick={() => zoom(scale * 1.6)}>
          +
        </ViewerButton>
      </div>
    </>
  );
}

function ViewerButton({ label, off, onClick, children }: { label: string; off: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={off}
      onClick={() => !off && onClick()}
      className="grid size-11 flex-none cursor-pointer touch-manipulation place-items-center rounded-full bg-creme/15 text-[24px] leading-none font-extrabold aria-disabled:cursor-default aria-disabled:opacity-40"
    >
      {children}
    </button>
  );
}
