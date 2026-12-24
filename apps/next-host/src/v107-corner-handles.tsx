import type { CornerHandles, PagePoint, RenderCamera } from '@vector-studio/editor-core';
import type { HandleCursor } from './m2-geometry';

// V-107 contract (docs/plans/viz-v107-corner-handles-contract.md), section 4: the handles inside
// the corners of the selected rectangle, frame or component, and the cursor over them.

const BLUE = '#1e78ff';
/** The pick radius of the select tool (V107-T1), in CSS px. */
const PICK_PX = 8;

/** V107-U2: the cursor of a hover at `point`: `corner` over a handle. */
export function cornerCursorAt(
  handles: CornerHandles,
  point: PagePoint,
  zoom: number,
): HandleCursor | null {
  const over = handles.points.some(
    ({ x, y }) => Math.hypot(point.x - x, point.y - y) <= PICK_PX / zoom,
  );
  return over ? { kind: 'corner', angle: 0 } : null;
}

/** V107-U1: a white disc with a blue edge on a white rim for each handle. */
export function CornerHandleShapes({
  handles,
  camera: { position, zoom },
}: {
  handles: CornerHandles;
  camera: RenderCamera;
}) {
  const points = handles.points.map(({ x, y }) => ({
    x: (x - position.x) * zoom,
    y: (y - position.y) * zoom,
  }));
  return (
    <g data-testid="corner-handles" data-id={handles.id}>
      {points.map(({ x, y }, index) => (
        <circle key={index} cx={x} cy={y} r={5.5} fill="#fff" />
      ))}
      {points.map(({ x, y }, index) => (
        <circle
          key={index}
          data-testid="corner-handle"
          data-corner={index}
          data-radius={handles.radii[index]}
          cx={x}
          cy={y}
          r={4}
          fill="#fff"
          stroke={BLUE}
          strokeWidth={1.5}
        />
      ))}
    </g>
  );
}
