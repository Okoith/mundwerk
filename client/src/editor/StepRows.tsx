import { type ReactNode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { LIMITS } from '../../../shared/recipe.ts';
import { CrossIcon, DownIcon, GripIcon, UpIcon } from '../components/icons.tsx';
import { startDragSort } from './dragSort.ts';
import type { IngredientRow, StepRow } from './form.ts';
import { GrowingText } from '../components/GrowingText.tsx';
import { PhotoView, PickButtons } from './PhotoField.tsx';
import type { Uploads } from './usePhotoUploads.ts';

interface StepRowsProps {
  rows: StepRow[];
  /** To say what belongs to a step. */
  ingredients: IngredientRow[];
  onChange(rows: StepRow[]): void;
  onRemove(index: number): void;
  uploads: Uploads;
  /** The quotes come from a photo, nobody said them. */
  isWritten?: boolean;
  onPickPhoto(key: string, file: File): void;
  onRemovePhoto(key: string): void;
}

export function StepRows({ rows, ingredients, onChange, onRemove, uploads, isWritten = false, onPickPhoto, onRemovePhoto }: StepRowsProps) {
  const list = useRef<HTMLOListElement>(null);
  const [moved, setMoved] = useState('');

  function move(from: number, to: number) {
    const next = [...rows];
    next.splice(to, 0, ...next.splice(from, 1));
    // Right away, so that the cards do not jump back for a moment.
    flushSync(() => {
      onChange(next);
      setMoved(`Schritt ${from + 1} ist jetzt Schritt ${to + 1}.`);
    });
  }

  function moveByArrow(button: HTMLButtonElement, from: number, to: number) {
    if (to < 0 || to >= rows.length) return;
    move(from, to);
    // The browser drops the focus of an element that changes its place.
    button.focus({ preventScroll: true });
    button.closest('li')?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <>
      <p role="status" className="sr-only">
        {moved}
      </p>
      <ol ref={list} className="relative flex flex-col gap-4.5 empty:hidden">
        {rows.map((row, index) => {
          const { key, text, photo, quote } = row;
          const label = `Schritt ${index + 1}`;
          const needs = row.ingredients.flatMap((need) => {
            const name = ingredients.find((ingredient) => ingredient.key === need.key)?.name.trim();
            return name ? [need.share === null || need.share === 1 ? name : `${name} (${Math.round(need.share * 100)} %)`] : [];
          });
          return (
            <li
              key={key}
              data-field={`step-${index}`}
              className="relative rounded-[18px] bg-creme px-3 pt-2 pb-2.5 shadow-karte data-dragging:z-10 data-dragging:outline-2 data-dragging:outline-kuerbis"
            >
              <div className="flex items-center">
                <button
                  type="button"
                  aria-label={`${label} ziehen`}
                  // Arrow keys do the same here, a handle alone would be useless without a pointer.
                  onKeyDown={(event) => {
                    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
                    if (!by) return;
                    event.preventDefault();
                    moveByArrow(event.currentTarget, index, index + by);
                  }}
                  onPointerDown={(event) => startDragSort(event, list.current!, index, (to) => move(index, to))}
                  onContextMenu={(event) => event.preventDefault()}
                  className="-ml-2 grid size-11 flex-none cursor-grab touch-none place-items-center text-braun-leise select-none [-webkit-touch-callout:none]"
                >
                  <GripIcon />
                </button>
                <span aria-hidden="true" className="grid size-8.5 flex-none place-items-center rounded-full bg-kuerbis font-serif text-[17px] text-espresso">
                  {index + 1}
                </span>
                <span className="flex-1" />
                <RowButton label={`${label} nach oben`} off={index === 0} onClick={(button) => moveByArrow(button, index, index - 1)}>
                  <UpIcon size={20} />
                </RowButton>
                <RowButton
                  label={`${label} nach unten`}
                  off={index === rows.length - 1}
                  onClick={(button) => moveByArrow(button, index, index + 1)}
                >
                  <DownIcon size={20} />
                </RowButton>
                <button
                  type="button"
                  aria-label={`${label} entfernen`}
                  onClick={() => onRemove(index)}
                  className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center text-braun-leise"
                >
                  <CrossIcon size={16} />
                </button>
              </div>
              {photo && (
                <div className="mt-1.5 mb-1">
                  <PhotoView
                    label={`Foto zu ${label}`}
                    photo={photo}
                    uploads={uploads}
                    onPick={(file) => onPickPhoto(key, file)}
                    onRemove={() => onRemovePhoto(key)}
                  />
                </div>
              )}
              {quote && (
                <blockquote className="mt-1.5 mb-1 rounded-xl bg-salbei px-3 py-2 text-[15px] wrap-anywhere text-oliv-dunkel">
                  <span className="sr-only">{isWritten ? 'So steht es auf dem Foto' : 'Das hast du gesagt'}: </span>„{quote}“
                </blockquote>
              )}
              <GrowingText
                aria-label={label}
                maxLength={LIMITS.stepText}
                placeholder="Was passiert in diesem Schritt?"
                value={text}
                onChange={(event) => 
                  // What was assigned belonged to the old text. The new one is searched again, see step-details.ts.
                  onChange(rows.map((other) => (other.key === key ? { ...other, text: event.target.value, ingredients: [] } : other)))
                }
              />
              {needs.length > 0 && <p className="mt-1.5 text-[15px] wrap-anywhere text-braun-leise">Dafür: {needs.join(', ')}</p>}
              {!photo && (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <PickButtons label={`Foto zu ${label} hinzufügen`} text="Foto hinzufügen" onPick={(file) => onPickPhoto(key, file)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

interface RowButtonProps {
  label: string;
  off: boolean;
  onClick(button: HTMLButtonElement): void;
  children: ReactNode;
}

function RowButton({ label, off, onClick, children }: RowButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={off}
      onClick={(event) => onClick(event.currentTarget)}
      className="grid size-11 flex-none cursor-pointer touch-manipulation place-items-center text-oliv aria-disabled:cursor-default aria-disabled:opacity-30"
    >
      {children}
    </button>
  );
}
