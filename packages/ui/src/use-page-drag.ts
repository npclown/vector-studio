import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { pageGapAt } from './page-drag.js';
import { clearPageSelection } from './page-selection.js';
import { primaryHeld, swallowClick, swallowRelease } from './use-layer-drag.js';

// V-97 contract, V97-D1 to D3: the pointer half of dragging a page's button along the page list, and
// (V159-U2) a component property's handle along the rows of its list, whose entries are `pages`.
// The listeners sit on the window, as in use-layer-drag.ts.

/** Movement that turns a press into a drag, CSS px. */
const START_PX = 4;
/** How far outside the visible list a drag keeps its target, CSS px. */
const OUTSIDE_PX = 32;

/** What the list shows of a drag: the dragged page, and the target gap or null. */
export type PageDragView = Readonly<{
  id: string;
  gap: number | null;
  /** The list's direction when the gap was found. */
  column: boolean;
}>;

type List = Readonly<{
  /** The `pages` element; its element children are the entries, in page order. */
  nav: RefObject<HTMLElement | null>;
  pages: readonly Readonly<{ id: string }>[];
  /** The entry was released over `gap`: sends the command and shows a refusal. */
  drop: (id: string, gap: number) => void;
  /** A press became a drag: the click series it belongs to is over. */
  onStart?: () => void;
}>;

/** Whether the list lays its entries out in a column. */
const isColumn = (nav: Element): boolean =>
  getComputedStyle(nav).flexDirection.startsWith('column');

/** The part of `element`'s box that no clipping or scrolling ancestor cuts off. */
function visibleBox(element: Element) {
  let { left, top, right, bottom } = element.getBoundingClientRect();
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (overflowX === 'visible' && overflowY === 'visible') continue;
    const box = parent.getBoundingClientRect();
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
  }
  return { left, top, right, bottom };
}

/** The live drag, and the handler that starts one from a press on a page's button. */
export function usePageDrag(list: List): Readonly<{
  view: PageDragView | null;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, id: string) => void;
}> {
  const [view, setView] = useState<PageDragView | null>(null);
  const latest = useRef(list);
  /** The running drag's re-aim, for a list that changed under a resting pointer. */
  const aim = useRef<(() => void) | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const disarm = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    latest.current = list;
  });
  useLayoutEffect(() => {
    aim.current?.();
  }, [list.pages]);
  useEffect(
    () => () => {
      stop.current?.();
      disarm.current?.();
    },
    [],
  );

  const onPointerDown = useCallback((press: ReactPointerEvent<HTMLElement>, id: string) => {
    if (press.pointerType !== 'mouse' || press.button !== 0) return;
    if (press.shiftKey || press.ctrlKey || press.metaKey || press.altKey) return;
    stop.current?.();
    clearPageSelection(press.currentTarget);

    const { pointerId, clientX: startX, clientY: startY } = press;
    let x = startX;
    let y = startY;
    let dragging = false;
    let gap: number | null = null;
    let column = false;

    /** Finds the gap under the pointer (V97-D1) and shows it when it changed. */
    const resolve = () => {
      if (!dragging) return;
      const { nav, pages } = latest.current;
      const element = nav.current;
      const from = pages.findIndex((page) => page.id === id);
      if (from < 0) {
        cancel();
        return;
      }
      let next: number | null = null;
      // Between a list change and its render the entries are not the pages: no target then.
      if (element !== null && element.children.length === pages.length) {
        const box = visibleBox(element);
        const outside =
          x < box.left - OUTSIDE_PX ||
          x > box.right + OUTSIDE_PX ||
          y < box.top - OUTSIDE_PX ||
          y > box.bottom + OUTSIDE_PX;
        if (!outside) {
          column = isColumn(element);
          const spans = [...element.children].map((entry) => {
            const rect = entry.getBoundingClientRect();
            return column
              ? { start: rect.top, end: rect.bottom }
              : { start: rect.left, end: rect.right };
          });
          next = pageGapAt(spans, from, column ? y : x);
        }
      }
      if (next === gap) return;
      gap = next;
      setView({ id, gap, column });
    };

    const end = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancelled, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', resolve, true);
      aim.current = null;
      stop.current = null;
      if (dragging) setView(null);
    };
    /** Ends a drag whose button may still be held: its release must not click a button. */
    const cancel = () => {
      end();
      disarm.current = swallowRelease(pointerId);
    };

    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      // A release the window never saw, or one while another button stays down, ends the drag.
      if (!primaryHeld(event)) {
        end();
        return;
      }
      x = event.clientX;
      y = event.clientY;
      if (!dragging) {
        if (Math.hypot(x - startX, y - startY) < START_PX) return;
        dragging = true;
        latest.current.onStart?.();
        setView({ id, gap, column });
        window.addEventListener('keydown', key, true);
        window.addEventListener('scroll', resolve, true);
        aim.current = resolve;
      }
      event.stopPropagation();
      resolve();
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      x = event.clientX;
      y = event.clientY;
      resolve();
      // The last aim may itself have ended the drag.
      if (stop.current !== end) return;
      const dragged = dragging;
      const target = gap;
      end();
      if (!dragged) return;
      event.stopPropagation();
      swallowClick();
      if (target !== null) latest.current.drop(id, target);
    };
    const cancelled = (event: PointerEvent) => {
      if (event.pointerId === pointerId) end();
    };
    const key = (event: KeyboardEvent) => {
      event.stopPropagation();
      event.preventDefault();
      if (event.key === 'Escape') cancel();
    };

    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancelled, true);
    stop.current = end;
  }, []);

  return { view, onPointerDown };
}
