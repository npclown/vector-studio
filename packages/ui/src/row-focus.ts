import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react';
import { focusCanvas } from './text-edit-focus.js';

// V-178 contract, V178-P1 and P4: a new name can move its row to another folder, where its controls
// are drawn anew. The focus then goes to the same control at the row's new place.

/** The row, as its `data-table-row` says it, where that of before is now; null when it is gone. */
export type RowPlace = (row: string) => string | null;

/** A control by its row and its place there: the handle, or its index among the other controls. */
type Place = Readonly<{ row: string; control: 'handle' | number }>;
const CONTROLS = 'input, select, button';
const HANDLE = '[data-drag-handle]';

const controlsOf = (row: Element) =>
  [...row.querySelectorAll<HTMLElement>(CONTROLS)].filter((control) => !control.matches(HANDLE));

function placeOf(control: Element): Place | null {
  const row = control.closest<HTMLElement>('[data-table-row]');
  if (row === null) return null;
  return {
    row: row.dataset['tableRow']!,
    control: control.matches(HANDLE) ? 'handle' : controlsOf(row).indexOf(control as HTMLElement),
  };
}

function controlAt(root: Element, { row, control }: Place): HTMLElement | undefined {
  const found = [...root.querySelectorAll<HTMLElement>('[data-table-row]')].find(
    (one) => one.dataset['tableRow'] === row,
  );
  if (found === undefined) return undefined;
  return control === 'handle'
    ? (found.querySelector<HTMLElement>(HANDLE) ?? undefined)
    : controlsOf(found)[control];
}

/** Keeps the focus of the panel `root` over a command that gives rows new names. */
export function useRowFocus(root: RefObject<HTMLElement | null>): Readonly<{
  /** Runs `rename`, which answers whether it changed the names. */
  keep: (rename: () => boolean, moved?: RowPlace) => boolean;
  /** For the root: where the focus goes while a field commits because it lost it. */
  onBlurCapture: (event: FocusEvent) => void;
  onBlur: () => void;
}> {
  const next = useRef<Element | null | undefined>(undefined);
  const wanted = useRef<Readonly<{ control: Element; place: Place | null }> | null>(null);
  useLayoutEffect(() => {
    const now = wanted.current;
    wanted.current = null;
    // A control that is still there keeps the focus by itself, or is about to get it.
    if (now === null || now.control.isConnected || root.current === null) return;
    const control = now.place === null ? undefined : controlAt(root.current, now.place);
    if (control === undefined) focusCanvas(root.current);
    else control.focus();
  });
  return {
    keep: (rename, moved = (row) => row) => {
      const active = root.current?.ownerDocument.activeElement ?? null;
      const control = next.current === undefined ? active : next.current;
      const place = control === null ? null : placeOf(control);
      if (!rename()) return false;
      if (control !== null && place !== null) {
        const row = moved(place.row);
        wanted.current = { control, place: row === null ? null : { ...place, row } };
      }
      return true;
    },
    onBlurCapture: (event) => {
      next.current = event.relatedTarget;
    },
    onBlur: () => {
      next.current = undefined;
    },
  };
}
