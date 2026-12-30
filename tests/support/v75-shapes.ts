// V-75 (docs/plans/viz-v75-outline-simplify-contract.md): the outlines whose strokes A01 checks.

export type Shape = Readonly<{ verbs: string[]; points: number[] }>;

export const line = (...points: number[]): Shape => ({
  verbs: ['move', ...points.slice(2).flatMap((_, i) => (i % 2 === 0 ? ['line'] : []))],
  points,
});
export const closed = (shape: Shape): Shape => ({ ...shape, verbs: [...shape.verbs, 'close'] });
export const cubic = (...points: number[]): Shape => ({
  verbs: ['move', ...points.slice(2).flatMap((_, i) => (i % 6 === 0 ? ['cubic'] : []))],
  points,
});
const K = 0.5522847498307936;
export const circle = (r: number): Shape => {
  const k = K * r;
  // prettier-ignore
  return closed(cubic(2 * r, r, 2 * r, r + k, r + k, 2 * r, r, 2 * r, r - k, 2 * r, 0, r + k, 0, r,
    0, r - k, r - k, 0, r, 0, r + k, 0, 2 * r, r - k, 2 * r, r));
};

export const SHAPES: Record<string, Shape> = {
  line: line(0, 0, 100, 30),
  corner: line(0, 0, 100, 0, 60, 80),
  hairpin: line(0, 0, 100, 0, 5, 12),
  reversal: line(0, 0, 80, 0, 20, 0),
  short: line(0, 0, 50, 0, 52, 2, 53, 6, 100, 40),
  triangle: closed(line(0, 0, 100, 10, 40, 90)),
  rectangle: closed(line(0, 0, 100, 0, 100, 60, 0, 60)),
  star: closed(line(50, 0, 80, 95, 2, 35, 98, 35, 20, 95)),
  repeated: line(0, 0, 0, 0, 60, 0, 60, 0, 60, 50, 60, 50),
  wave: cubic(0, 50, 40, -40, 60, 140, 100, 50),
  bend: cubic(0, 0, 100, 4, 100, -4, 0, 12),
  tight: cubic(0, 0, 60, 0, 60, 6, 0, 6),
  loop: cubic(0, 0, 160, 100, -60, 100, 100, 0),
  smooth: cubic(0, 0, 30, 0, 50, 20, 50, 50, 50, 80, 70, 100, 100, 100),
  circle: circle(50),
  dot: circle(3),
  point: line(20, 20, 20, 20),
};
