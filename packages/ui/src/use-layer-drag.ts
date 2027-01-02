import { useEditor, type CommandResult, type DocumentV8 } from '@vector-studio/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  draggedNodes,
  INDENT,
  insideAny,
  layerDropAt,
  layerDropCommand,
  sameDrop,
  type LayerDrop,
} from './layer-drag.js';
import type { LayerRow } from './layer-model.js';
import { clearPageSelection } from './page-selection.js';

// V-48 contract, V48-D1 to D6: the pointer half of dragging layer rows. The listeners sit on the
// window, so the drag outlives its row when the windowed list unmounts it (V-20).

/** Movement that turns a press into a drag, CSS px. */
const START_PX = 4;
/** How long the pointer rests on a closed container before it opens, ms. */
const OPEN_MS = 600;
/** The list scrolls from this far inside its edge ... */
const EDGE_PX = 24;
/** ... to this far outside it, where the drag also stops having a target. */
const OUTSIDE_PX = 32;
/** The fastest edge scroll, CSS px per frame. */
const SCROLL_PX = 12;

/** The parts of a row a press starts no drag on. */
const NO_DRAG = 'input, button[data-layer-flag], button[aria-expanded]';

/** What the tree shows of a drag. */
export type LayerDragView = Readonly<{ moved: ReadonlySet<string>; drop: LayerDrop | null }>;

type Tree = Readonly<{
  list: RefObject<HTMLDivElement | null>;
  document: DocumentV8;
  page: string;
  rows: readonly LayerRow[];
  rowHeight: number | null;
  /** Opens a container's row. */
  open: (id: string) => void;
  /** Shows a refused drop's code. */
  show: (result: CommandResult) => void;
}>;

/** Swallows the click the current release makes, and no later one. */
export function swallowClick(): void {
  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  // The browser sends the click in the release's own task.
  window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
}

/**
 * After a drag that ended with its button held: swallows the click its release makes. A new
 * press, or a move that shows the release was missed, disarms it. Returns the disarm.
 */
export function swallowRelease(pointerId: number): () => void {
  const disarm = () => {
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerdown', disarm, true);
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    disarm();
    swallowClick();
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId === pointerId && !primaryHeld(event)) disarm();
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerdown', disarm, true);
  return disarm;
}

export const primaryHeld = (event: PointerEvent) => (event.buttons & 1) !== 0;

/** The live drag, and the handler that starts one from a press on a row. */
export function useLayerDrag(tree: Tree): Readonly<{
  view: LayerDragView | null;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}> {
  const editor = useEditor();
  const [view, setView] = useState<LayerDragView | null>(null);
  const latest = useRef(tree);
  /** The running drag's re-aim, for a tree that changed under a resting pointer. */
  const aim = useRef<(() => void) | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    latest.current = tree;
  });
  useLayoutEffect(() => {
    aim.current?.();
  }, [tree.document, tree.page, tree.rows, tree.rowHeight]);
  const disarm = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stop.current?.();
      disarm.current?.();
    },
    [],
  );

  const onPointerDown = useCallback(
    (press: ReactPointerEvent<HTMLElement>) => {
      if (press.pointerType !== 'mouse' || press.button !== 0) return;
      if (press.shiftKey || press.ctrlKey || press.metaKey || press.altKey) return;
      if (!(press.target instanceof Element) || press.target.closest(NO_DRAG) !== null) return;
      const index = press.target.closest('li[data-index]')?.getAttribute('data-index');
      const row = index == null ? undefined : latest.current.rows[Number(index)];
      if (row === undefined) return;
      stop.current?.();
      clearPageSelection(press.currentTarget);

      const { pointerId, clientX: startX, clientY: startY } = press;
      const page = latest.current.page;
      let x = startX;
      let y = startY;
      /** The moved nodes once the press has become a drag. */
      let moved: ReadonlySet<string> | null = null;
      let drop: LayerDrop | null = null;
      let resting: string | null = null;
      let timer = 0;
      let frame = 0;

      const rest = (id: string | null) => {
        if (id === resting) return;
        resting = id;
        window.clearTimeout(timer);
        if (id !== null) timer = window.setTimeout(() => latest.current.open(id), OPEN_MS);
      };

      /** Finds the target under the pointer (V48-D3) and shows it when it changed. */
      const resolve = () => {
        if (moved === null) return;
        const { list, document, rows, rowHeight } = latest.current;
        const element = list.current;
        if (
          latest.current.page !== page ||
          [...moved].some((id) => !Object.hasOwn(document.nodes, id))
        ) {
          cancel();
          return;
        }
        let next: LayerDrop | null = null;
        let closed: string | null = null;
        if (element !== null && rowHeight !== null) {
          const box = element.getBoundingClientRect();
          const outside =
            x < box.left - OUTSIDE_PX ||
            x > box.right + OUTSIDE_PX ||
            y < box.top - OUTSIDE_PX ||
            y > box.bottom + OUTSIDE_PX;
          if (!outside) {
            const inList = Math.max(0, Math.min(element.clientHeight - 1, y - box.top));
            const position = (inList + element.scrollTop) / rowHeight;
            const wish = row.depth + Math.round((x - startX) / INDENT);
            next = layerDropAt(document, page, rows, moved, position, wish);
            const over = rows[Math.floor(position)];
            const fraction = position % 1;
            if (
              over !== undefined &&
              over.expandable &&
              !over.expanded &&
              fraction >= 0.25 &&
              fraction <= 0.75 &&
              !insideAny(document, moved, over.id)
            ) {
              closed = over.id;
            }
          }
        }
        rest(closed);
        if (sameDrop(next, drop)) return;
        drop = next;
        setView({ moved, drop });
      };

      /** Scrolls the list while the pointer is near its top or bottom edge (V48-D6). */
      const scroll = () => {
        frame = requestAnimationFrame(scroll);
        const element = latest.current.list.current;
        if (element === null) return;
        const box = element.getBoundingClientRect();
        if (x < box.left - OUTSIDE_PX || x > box.right + OUTSIDE_PX) return;
        const up = box.top + EDGE_PX - y;
        const down = y - (box.bottom - EDGE_PX);
        const reach = Math.max(up, down);
        if (reach <= 0 || reach > EDGE_PX + OUTSIDE_PX) return;
        const before = element.scrollTop;
        const step = Math.max(1, Math.ceil((SCROLL_PX * Math.min(reach, EDGE_PX)) / EDGE_PX));
        element.scrollTop = before + (up > down ? -step : step);
        if (element.scrollTop !== before) resolve();
      };

      const end = () => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        window.removeEventListener('pointercancel', cancelled, true);
        window.removeEventListener('keydown', key, true);
        window.clearTimeout(timer);
        cancelAnimationFrame(frame);
        aim.current = null;
        stop.current = null;
        if (moved !== null) setView(null);
      };
      /** Ends a drag whose button may still be held: its release must not click a row. */
      const cancel = () => {
        end();
        disarm.current = swallowRelease(pointerId);
      };

      const move = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        // A release the window never saw, or one while another button stays down (which sends no
        // `pointerup`), ends the drag without a drop.
        if (!primaryHeld(event)) {
          end();
          return;
        }
        x = event.clientX;
        y = event.clientY;
        if (moved === null) {
          if (Math.hypot(x - startX, y - startY) < START_PX) return;
          const { document, rowHeight } = latest.current;
          const { selection } = editor.getSnapshot();
          const nodes = draggedNodes(document, selection, row.id);
          if (rowHeight === null || nodes.size === 0) {
            end();
            return;
          }
          moved = nodes;
          setView({ moved, drop });
          window.addEventListener('keydown', key, true);
          frame = requestAnimationFrame(scroll);
          aim.current = resolve;
          if (!selection.includes(row.id)) editor.execute({ type: 'setSelection', ids: [row.id] });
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
        const nodes = moved;
        const target = drop;
        end();
        if (nodes === null) return;
        event.stopPropagation();
        swallowClick();
        if (target === null) return;
        const before = editor.getSnapshot();
        const { scope } = before;
        const entered = new Set(scope === null ? [] : [scope]);
        const scoped = [...nodes].filter((id) => insideAny(before.document, entered, id));
        const result = editor.execute(layerDropCommand(nodes, target));
        latest.current.show(result);
        if (!result.ok) return;
        if (target.kind === 'inside') latest.current.open(target.parent);
        // As after a canvas drop, a node that left the entered container ends the scope.
        const { document } = editor.getSnapshot();
        if (scoped.some((id) => !insideAny(document, entered, id))) {
          editor.execute({ type: 'setScope', id: null });
        }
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
    },
    [editor],
  );

  return { view, onPointerDown };
}
