import type { CSSProperties } from 'react';
import { Icon } from './icons.js';
import { useMessages } from './locale.js';
import { DROP_COLOR, DROP_LINE_PX, dropEdge, pageKeyStep } from './page-drag.js';
import type { PageDragView, usePageDrag } from './use-page-drag.js';

// V-159 contract, V159-U1 to U3: the handle that reorders a list's rows by a drag or by keys, and the
// marks of the rows during a drag. V-178 uses them for the lists of styles and variables.

const HANDLE_STYLE = {
  flex: 'none',
  padding: '6px 2px',
  border: 'none',
  background: 'none',
  cursor: 'grab',
} as const;

export function DragHandle({
  id,
  label,
  testId,
  style,
  drag,
  move,
}: {
  /** The row's ID in the list of `drag`. */
  id: string;
  label: string;
  testId?: string;
  style?: CSSProperties;
  drag: ReturnType<typeof usePageDrag>;
  /** Moves the row by one place, for Alt with an arrow. */
  move: (step: -1 | 1) => void;
}) {
  const t = useMessages();
  return (
    <button
      type="button"
      aria-label={label}
      title={t('property.moveTitle')}
      data-testid={testId}
      data-drag-handle=""
      style={{ ...HANDLE_STYLE, ...style }}
      onPointerDown={(event) => drag.onPointerDown(event, id)}
      onKeyDown={(event) => {
        const step = pageKeyStep(event);
        if (step === 0) return;
        // Alt+ArrowLeft and Alt+ArrowRight are the browser's back and forward.
        event.preventDefault();
        // React keeps the focus on the handle it moves.
        move(step);
      }}
    >
      <Icon name="grip" size={12} />
    </button>
  );
}

/** V159-U2: the marks of row `index` of `count` during a drag. The line lies between the rows. */
export function dragMarks(view: PageDragView | null, id: string, index: number, count: number) {
  const edge = view === null ? null : dropEdge(view.gap, index, count);
  const dragged = view?.id === id;
  const style: CSSProperties = {
    ...(dragged ? { opacity: 0.5 } : {}),
    ...(edge === null
      ? {}
      : { boxShadow: `0 ${edge === 'before' ? -DROP_LINE_PX : DROP_LINE_PX}px 0 ${DROP_COLOR}` }),
  };
  return { dragged: dragged ? '' : undefined, drop: edge ?? undefined, style };
}
