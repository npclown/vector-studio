import type { ArcHandles, PagePoint, RenderCamera } from '@vector-studio/editor-core';
import type { HandleCursor } from './m2-geometry';

// V-131 contract (docs/plans/viz-v131-editable-polygons-arcs-contract.md), section 9: the handles
// inside the selected ellipse or arc, drawn as V-107's corner handles, and the cursor over them.

const BLUE = '#1e78ff';
/** The pick radius of the select tool (V131-H3), in CSS px. */
const PICK_PX = 8;
/** In paint order: where they meet, the handle a press takes (H3) lies on top. */
const HANDLES = ['ratio', 'start', 'end'] as const;

/** The cursor of a hover at `point`: `arc` over a handle. */
export function arcCursorAt(
  handles: ArcHandles,
  point: PagePoint,
  zoom: number,
): HandleCursor | null {
  const over = HANDLES.some(
    (name) => Math.hypot(point.x - handles[name].x, point.y - handles[name].y) < PICK_PX / zoom,
  );
  return over ? { kind: 'arc', angle: 0 } : null;
}

/** A white disc with a blue edge on a white rim for each handle, as V107-U1. */
export function ArcHandleShapes({
  handles,
  camera: { position, zoom },
}: {
  handles: ArcHandles;
  camera: RenderCamera;
}) {
  const discs = HANDLES.map((name) => ({
    name,
    cx: (handles[name].x - position.x) * zoom,
    cy: (handles[name].y - position.y) * zoom,
  }));
  return (
    <g data-testid="arc-handles" data-id={handles.id}>
      {discs.map(({ name, cx, cy }) => (
        <circle key={name} cx={cx} cy={cy} r={5.5} fill="#fff" />
      ))}
      {discs.map(({ name, cx, cy }) => (
        <circle
          key={name}
          data-testid="arc-handle"
          data-handle={name}
          cx={cx}
          cy={cy}
          r={4}
          fill="#fff"
          stroke={BLUE}
          strokeWidth={1.5}
        />
      ))}
    </g>
  );
}
