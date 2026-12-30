import type { PointerEvent } from 'react';

/** Distance to the edge of the visible area in which dragging scrolls. */
const EDGE = 80;
const MAX_SPEED = 14;

/**
 * Sorts a list by dragging. The elements only look moved until the finger lifts. If
 * they really changed places while dragging, the browser could lose track of the finger.
 *
 * The handle needs "touch-action: none", so that the page stays put under the finger.
 */
export function startDragSort(event: PointerEvent<HTMLElement>, list: HTMLElement, from: number, onDrop: (to: number) => void) {
  if (!event.isPrimary || event.button !== 0) return;
  const handle = event.currentTarget;
  const { pointerId } = event;
  const items = [...list.children] as HTMLElement[];
  const dragged = items[from];
  const scroller = list.closest('main');
  if (!dragged || !scroller) return;
  handle.setPointerCapture(pointerId);

  // Positions inside the list stay the same while the page scrolls.
  const listTop = () => list.getBoundingClientRect().top;
  const start = listTop();
  const boxes = items.map((item) => {
    const { top, height } = item.getBoundingClientRect();
    return { top: top - start, bottom: top - start + height, center: top - start + height / 2 };
  });
  const box = boxes[from]!;
  const step = boxes[from + 1] ? boxes[from + 1]!.top - box.top : from > 0 ? box.bottom - boxes[from - 1]!.bottom : 0;
  const grabbed = event.clientY - start - box.top;
  let pointerY = event.clientY;
  let to = from;
  let frame = 0;
  dragged.dataset.dragging = '';

  function update() {
    const { top, bottom } = scroller!.getBoundingClientRect();
    const near = pointerY < top + EDGE ? pointerY - top - EDGE : Math.max(0, pointerY - bottom + EDGE);
    if (near) scroller!.scrollTop += Math.max(-1, Math.min(1, near / EDGE)) * MAX_SPEED;

    const offset = Math.max(-box.top, Math.min(boxes.at(-1)!.bottom - box.bottom, pointerY - listTop() - grabbed - box.top));
    to = from;
    while (to < items.length - 1 && box.bottom + offset > boxes[to + 1]!.center) to += 1;
    while (to > 0 && box.top + offset < boxes[to - 1]!.center) to -= 1;
    items.forEach((item, index) => {
      const shift = index === from ? offset : index > from && index <= to ? -step : index < from && index >= to ? step : 0;
      item.style.transform = shift ? `translateY(${shift}px)` : '';
      if (index !== from) item.style.transition = 'transform 0.15s';
    });
    frame = requestAnimationFrame(update);
  }

  function finish(drop: boolean) {
    cancelAnimationFrame(frame);
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    handle.removeEventListener('pointercancel', onCancel);
    handle.removeEventListener('lostpointercapture', onCancel);
    delete dragged!.dataset.dragging;
    for (const item of items) {
      item.style.transition = '';
      item.style.transform = '';
    }
    if (drop && to !== from) onDrop(to);
  }
  const onMove = (move: globalThis.PointerEvent) => {
    if (move.pointerId === pointerId) pointerY = move.clientY;
  };
  const onUp = (up: globalThis.PointerEvent) => up.pointerId === pointerId && finish(true);
  const onCancel = (cancel: globalThis.PointerEvent) => cancel.pointerId === pointerId && finish(false);

  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onUp);
  handle.addEventListener('pointercancel', onCancel);
  handle.addEventListener('lostpointercapture', onCancel);
  frame = requestAnimationFrame(update);
}
