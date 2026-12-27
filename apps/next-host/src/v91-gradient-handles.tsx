import type { GradientOverlay, PagePoint, RenderCamera } from '@vector-studio/editor-core';
import type { HandleCursor } from './m2-geometry';

// V-91 contract (docs/plans/viz-v91-gradient-handles-contract.md), V91-U1: gradient edit mode's
// overlay: the layer's box, the gradient's line with its ends, and a square for each stop; for an
// angular gradient (V133-H7) the ring its stops lie around too.

const BLUE = '#1e78ff';
/** The pick radius of the select tool in the mode (V91-T1), in CSS px. */
const PICK_PX = 8;

/** Where the square of a stop is centred, in page space. */
const stopHandle = (
  { stopDistance }: GradientOverlay,
  { point, normal }: GradientOverlay['stops'][number],
  zoom: number,
): PagePoint => ({
  x: point.x + (normal.x * stopDistance) / zoom,
  y: point.y + (normal.y * stopDistance) / zoom,
});

/** The cursor of a hover at `point`: `move` over a handle. */
export function gradientCursorAt(
  overlay: GradientOverlay,
  point: PagePoint,
  zoom: number,
): HandleCursor | null {
  const handles = [
    overlay.start,
    overlay.end,
    ...overlay.stops.map((stop) => stopHandle(overlay, stop, zoom)),
  ];
  const over = handles.some(({ x, y }, index) => {
    const [dx, dy] = [Math.abs(point.x - x), Math.abs(point.y - y)];
    // The ends are round and the stops square.
    return (index < 2 ? Math.hypot(dx, dy) : Math.max(dx, dy)) <= PICK_PX / zoom;
  });
  return over ? { kind: 'move', angle: 0 } : null;
}

/** The ellipse about `centre` through the ends `a` and `b` of two conjugate half-axes, from `a`. */
function ringPath(centre: PagePoint, a: PagePoint, b: PagePoint): string {
  const [ax, ay, bx, by] = [a.x - centre.x, a.y - centre.y, b.x - centre.x, b.y - centre.y];
  // The singular values and the first axis of the matrix with the columns `a` and `b`.
  const [sum, difference] = [Math.hypot(ax + by, ay - bx) / 2, Math.hypot(ax - by, ay + bx) / 2];
  const turn = (Math.atan2(ay + bx, ax - by) + Math.atan2(ay - bx, ax + by)) / 2;
  const radii = `${sum + difference} ${Math.abs(sum - difference)} ${(turn * 180) / Math.PI}`;
  const sweep = ax * by - ay * bx < 0 ? 0 : 1;
  // Quarters: half an ellipse in one arc leaves its centre to rounding.
  const to = (x: number, y: number) => `A${radii} 0 ${sweep} ${centre.x + x} ${centre.y + y}`;
  return `M${a.x} ${a.y}${to(bx, by)}${to(-ax, -ay)}${to(-bx, -by)}${to(ax, ay)}`;
}

export function GradientShapes({
  overlay,
  camera: { position, zoom },
}: {
  overlay: GradientOverlay;
  camera: RenderCamera;
}) {
  const screen = ({ x, y }: PagePoint) => ({
    x: (x - position.x) * zoom,
    y: (y - position.y) * zoom,
  });
  const start = screen(overlay.start);
  const end = screen(overlay.end);
  const stops = overlay.stops.map((stop) => ({
    foot: screen(stop.point),
    at: screen(stopHandle(overlay, stop, zoom)),
    // The opaque colour: a stop faded to nothing still shows which one it is.
    fill: `rgb(${[stop.color.r, stop.color.g, stop.color.b]
      .map((channel) => Math.round(channel * 255))
      .join(' ')})`,
  }));
  const box = overlay.box.map(screen);
  // As V-65: the outline of a box without width or height would hide the line it lies on.
  const flat = [box[0]!, box[2]!].some(
    ({ x, y }) => Math.hypot(x - box[1]!.x, y - box[1]!.y) < 0.01,
  );
  const outline = box.map(({ x, y }) => `${x},${y}`).join(' ');
  const lines = [
    `M${start.x} ${start.y}L${end.x} ${end.y}`,
    ...(overlay.kind === 'angular' ? [ringPath(start, end, screen(overlay.second))] : []),
    ...stops.map(({ foot, at }) => `M${foot.x} ${foot.y}L${at.x} ${at.y}`),
  ].join('');
  return (
    <g data-testid="gradient-edit" data-id={overlay.id}>
      {flat ? null : <polygon points={outline} fill="none" stroke="#fff" strokeWidth={3} />}
      <path
        data-testid="gradient-casing"
        d={lines}
        fill="none"
        stroke="#fff"
        strokeWidth={4}
        strokeLinecap="round"
      />
      {flat ? null : (
        <polygon data-testid="gradient-box" points={outline} fill="none" stroke={BLUE} />
      )}
      <path data-testid="gradient-line" d={lines} fill="none" stroke={BLUE} strokeWidth={2} />
      {[start, end].map(({ x, y }, index) => (
        <g key={index}>
          <circle cx={x} cy={y} r={7} fill="#fff" />
          <circle
            data-testid={index === 0 ? 'gradient-start' : 'gradient-end'}
            cx={x}
            cy={y}
            r={5}
            fill="#fff"
            stroke={BLUE}
            strokeWidth={2}
          />
        </g>
      ))}
      {stops.map(({ at, fill }, index) => (
        <g key={index}>
          <rect x={at.x - 8} y={at.y - 8} width={16} height={16} rx={2} fill="#fff" />
          <rect x={at.x - 7.5} y={at.y - 7.5} width={15} height={15} rx={2} fill={BLUE} />
          <rect x={at.x - 6.5} y={at.y - 6.5} width={13} height={13} rx={1} fill="#fff" />
          <rect
            data-testid="gradient-stop"
            data-offset={overlay.stops[index]!.offset}
            x={at.x - 4.5}
            y={at.y - 4.5}
            width={9}
            height={9}
            fill={fill}
          />
        </g>
      ))}
    </g>
  );
}
