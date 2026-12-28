import type {
  CornerHandles,
  PageCorners,
  PagePoint,
  RenderCamera,
  SelectionHandles,
  SpacingHandles,
} from '@vector-studio/editor-core';
import { useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import { handleCursorAt, type HandleCursor } from './m2-geometry';
import { distanceLabel, placePagePoint } from './v100-distances';
import { cornerCursorAt } from './v107-corner-handles';

// V-148 contract (docs/plans/viz-v148-spacing-handles-contract.md), section 5: the bars in the
// paddings of the selected auto-layout frame and between its children, the tinted area and the
// value during a drag, and the cursor over them. The editor's `spacingHandles` query says where
// they lie; this file keeps the pointer's place, which decides when they are drawn (V148-U1).

/** White text on it has a contrast of 5.5. */
const MAGENTA = '#c2188f';
/** The pick radius of the select tool (V148-T1), in CSS px. */
const PICK_PX = 8;
/** V148-U1: how far around the box the pointer still shows the bars, in CSS px. */
const SHOW_PX = 8;
/** V148-U2: the movement from the press after which the value shows, in CSS px. */
const DRAG_PX = 4;
/** V148-U1: a bar and its white edge, in CSS px. */
const BAR = { length: 14, breadth: 4, edge: 1.5 };
/** V148-U2: the label's distance from the pointer and its height, in CSS px. */
const LABEL = { offset: 12, height: 16 };

type Pick = Readonly<{ kind: 'padding' | 'gap'; index: number }>;

/** The box's rotation in radians: the bands run along its axes. */
function turnOf({ padding }: SpacingHandles): number {
  const [a, b] = padding[0]!.band;
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** The box and `point` in the box's own axes, from its top-left corner. */
function inBox(spacing: SpacingHandles, point: PagePoint) {
  const [origin, right] = spacing.padding[0]!.band;
  const [, , , bottom] = spacing.padding[2]!.band;
  const turn = turnOf(spacing);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return {
    x: dx * cos + dy * sin,
    y: -dx * sin + dy * cos,
    width: Math.hypot(right.x - origin.x, right.y - origin.y),
    height: Math.hypot(bottom.x - origin.x, bottom.y - origin.y),
  };
}

/** Whether `point` is inside the box grown by `by` page units, its edge left out. */
function isInside(spacing: SpacingHandles, point: PagePoint, by: number): boolean {
  const { x, y, width, height } = inBox(spacing, point);
  return x > -by && x < width + by && y > -by && y < height + by;
}

/**
 * The spacing handle that a press at `point` takes where no resize or corner radius handle does
 * (V148-T1): strictly inside the box the nearest within reach, paddings first at one distance.
 */
function spacingAt(spacing: SpacingHandles, point: PagePoint, zoom: number): Pick | null {
  if (!isInside(spacing, point, 0)) return null;
  const reach = PICK_PX / zoom;
  const handles = [
    ...spacing.padding.map((handle, index) => ({ ...handle, kind: 'padding' as const, index })),
    ...spacing.gaps.map((handle) => ({ ...handle, kind: 'gap' as const })),
  ];
  let best: Pick | null = null;
  let bestDistance = Infinity;
  for (const { kind, index, point: at } of handles) {
    const d = Math.hypot(point.x - at.x, point.y - at.y);
    if (d > reach || d >= bestDistance - 1e-9 * Math.max(1, reach)) continue;
    best = { kind, index };
    bestDistance = d;
  }
  return best;
}

/** The screen direction, in degrees, along which a handle is dragged. */
function dragAngle(spacing: SpacingHandles, { kind, index }: Pick): number {
  const alongX = kind === 'gap' ? spacing.direction === 'horizontal' : index % 2 === 1;
  return (turnOf(spacing) * 180) / Math.PI + (alongX ? 0 : 90);
}

/** V148-U3: the cursor of a hover at `point`, where no resize or corner radius handle wins. */
export function spacingCursorAt(
  spacing: SpacingHandles,
  point: PagePoint,
  zoom: number,
): HandleCursor | null {
  const pick = spacingAt(spacing, point, zoom);
  return pick === null ? null : { kind: 'spacing', angle: dragAngle(spacing, pick) };
}

/** The pointer over the canvas, in CSS px of it. */
export type SpacingPointerState = Readonly<{
  place: PagePoint | null;
  /** Whether a button is held. */
  held: boolean;
  /** The place of the primary press that is held. */
  press: PagePoint | null;
  /** Whether the pointer has been `DRAG_PX` from `press` since. */
  dragged: boolean;
}>;

const AWAY: SpacingPointerState = { place: null, held: false, press: null, dragged: false };

/** A store of the pointer's state, so that a move renders the bars again and not the page. */
export type SpacingPointer = Readonly<{
  subscribe(listener: () => void): () => void;
  get(): SpacingPointerState;
  /** Every pointer event of the canvas host but a leave. */
  onPointer(event: ReactPointerEvent<HTMLElement>): void;
  onPointerLeave(): void;
}>;

function createSpacingPointer(): SpacingPointer {
  let state = AWAY;
  const listeners = new Set<() => void>();
  const set = (next: SpacingPointerState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: () => state,
    onPointer(event) {
      const canvas = event.target instanceof HTMLCanvasElement ? event.target : null;
      if (canvas === null) {
        if (state !== AWAY) set(AWAY);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const place = {
        x: event.clientX - rect.left - canvas.clientLeft,
        y: event.clientY - rect.top - canvas.clientTop,
      };
      const held = event.buttons !== 0;
      const press =
        event.type === 'pointerdown' && event.button === 0 ? place : held ? state.press : null;
      const moved = press !== null && Math.hypot(place.x - press.x, place.y - press.y) >= DRAG_PX;
      set({ place, held, press, dragged: press !== null && (moved || state.dragged) });
    },
    onPointerLeave() {
      if (state !== AWAY) set(AWAY);
    },
  };
}

export function useSpacingPointer(): SpacingPointer {
  const [pointer] = useState(createSpacingPointer);
  return pointer;
}

/** V148-U1, U2: the bars, the tinted areas and the label. */
export function SpacingHandleShapes({
  spacing,
  handles,
  cornerHandles,
  pointer,
  camera,
}: {
  spacing: SpacingHandles;
  handles: SelectionHandles | null;
  cornerHandles: CornerHandles | null;
  pointer: SpacingPointer;
  camera: RenderCamera;
}) {
  const { place, held, dragged } = useSyncExternalStore(
    pointer.subscribe,
    pointer.get,
    pointer.get,
  );
  const { drag } = spacing;
  const { position, zoom } = camera;
  const point = place === null ? null : placePagePoint(place, camera);
  const near = !held && point !== null && isInside(spacing, point, SHOW_PX / zoom);
  if (drag === null && !near) return null;
  // Where a press would resize or round the frame, no spacing handle is taken.
  const taken =
    point === null ||
    (handles !== null && handleCursorAt(handles, point, zoom) !== null) ||
    (cornerHandles !== null && cornerCursorAt(cornerHandles, point, zoom) !== null);
  const pick = taken ? null : spacingAt(spacing, point, zoom);
  const tinted = (kind: Pick['kind'], index: number) =>
    drag === null
      ? pick?.kind === kind && pick.index === index
      : drag.kind === kind && (kind === 'gap' || drag.sides.includes(index));
  const bars = [
    ...spacing.padding.map((handle, index) => ({ ...handle, kind: 'padding' as const, index })),
    ...spacing.gaps.map((handle) => ({ ...handle, kind: 'gap' as const, value: spacing.gap })),
  ];
  const x = (p: PagePoint) => (p.x - position.x) * zoom;
  const y = (p: PagePoint) => (p.y - position.y) * zoom;
  const outline = (band: PageCorners) => band.map((p) => `${x(p)},${y(p)}`).join(' ');
  const bar = (edge: number) => ({
    x: -BAR.length / 2 - edge,
    y: -BAR.breadth / 2 - edge,
    width: BAR.length + 2 * edge,
    height: BAR.breadth + 2 * edge,
    rx: BAR.breadth / 2 + edge,
  });
  const text = drag === null ? '' : distanceLabel(drag.value);
  const width = text.length * 6.5 + 8;
  return (
    <g data-testid="spacing-handles" data-id={spacing.id}>
      {bars
        .filter(({ kind, index }) => tinted(kind, index))
        .map(({ kind, index, band }) => (
          <polygon
            key={`${kind}-${index}`}
            data-testid="spacing-band"
            data-kind={kind}
            data-index={index}
            points={outline(band)}
            fill={MAGENTA}
            fillOpacity={0.2}
          />
        ))}
      {bars.map(({ kind, index, value, point: at }) => (
        <g
          key={`${kind}-${index}`}
          transform={`translate(${x(at)} ${y(at)}) rotate(${dragAngle(spacing, { kind, index }) + 90})`}
        >
          <rect {...bar(BAR.edge)} fill="#fff" />
          <rect
            data-testid="spacing-handle"
            data-kind={kind}
            data-index={index}
            data-value={value}
            {...bar(0)}
            fill={MAGENTA}
          />
        </g>
      ))}
      {drag === null || place === null || !dragged ? null : (
        <g data-testid="spacing-label">
          <rect
            x={place.x + LABEL.offset}
            y={place.y + LABEL.offset}
            width={width}
            height={LABEL.height}
            rx={3}
            fill={MAGENTA}
          />
          <text
            x={place.x + LABEL.offset + width / 2}
            y={place.y + LABEL.offset + LABEL.height / 2}
            fill="#fff"
            fontSize={11}
            fontFamily="system-ui, sans-serif"
            textAnchor="middle"
            dominantBaseline="central"
          >
            {text}
          </text>
        </g>
      )}
    </g>
  );
}
