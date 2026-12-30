import type { Frame, JsonValue } from '@vector-studio/model';
import { rounded } from './rounded-corners.js';
import type { Extension, ExtensionApi } from './types.js';

// `ext.star`, the P5 sample extension (P5 plan, section 5). It uses only the public extension
// contract: a custom node type and a command that composes `createCustomNode`.

type StarData = Readonly<{ points: number; innerRatio: number; cornerRadius?: number }>;

/** The custom node type of a star, which the built-in `star` tool draws (V-110). */
export const STAR_TYPE = 'ext.star';

/**
 * The arguments of the `ext.star.create` command of `starExtension` (MVP M8 contract, M8-X2):
 * the star's frame, its number of points (an integer from 3 to 32, default 5), the ratio of its
 * inner to its outer radius (above 0 and below 1, default 0.5) and the radius of all its corners
 * (0 or more, default 0; V-170 contract). The command validates them at run time; type them with
 * `extensionCommand<StarCreateArgs>('ext.star.create')`.
 */
export type StarCreateArgs = Readonly<{
  /** The star's frame, as `createCustomNode` takes it. */
  frame: Frame;
  /** The number of points, an integer from 3 to 32; 5 when absent. */
  points?: number;
  /** The inner to outer radius ratio, above 0 and below 1; 0.5 when absent. */
  innerRatio?: number;
  /** The radius of every corner in page units, 0 or more; 0, sharp corners, when absent. */
  cornerRadius?: number;
}>;

function isStarData(data: JsonValue): data is StarData {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  const keys = Object.keys(data).sort();
  const known = Object.hasOwn(data, 'cornerRadius')
    ? ['cornerRadius', 'innerRatio', 'points']
    : ['innerRatio', 'points'];
  if (keys.length !== known.length || keys.some((key, i) => key !== known[i])) return false;
  const { points, innerRatio, cornerRadius = 0 } = data as Record<string, JsonValue>;
  return (
    Number.isInteger(points) &&
    (points as number) >= 3 &&
    (points as number) <= 32 &&
    typeof innerRatio === 'number' &&
    innerRatio > 0 &&
    innerRatio < 1 &&
    typeof cornerRadius === 'number' &&
    Number.isFinite(cornerRadius) &&
    cornerRadius >= 0
  );
}

/**
 * V-25 (user report 2026-11-06, "Create star" drew nothing whatever its fill and stroke): cos and
 * sin leave rounding noise (the top vertex of a 120 px star at x = 60.00000000000001), and the
 * stroke-v0 kernel refused such nearly symmetric outlines as `unsupported-geometry`, which hides
 * the fill too. Every vertex is snapped to this dyadic grid (2^-16 frame px), so mirrored vertices
 * are exactly mirrored when the frame's half sizes are on the grid (and land on the grid either
 * way); the shape moves by at most 2^-17 px.
 */
const STAR_GRID = 65_536;
const snap = (value: number) => Math.round(value * STAR_GRID) / STAR_GRID;

/**
 * A star inscribed in the frame, first point at the top, outer and inner vertices alternating. With
 * a corner radius its corners are rounded before the grid (V170-T1).
 */
function starPath(data: JsonValue, frame: Frame) {
  if (!isStarData(data)) throw new Error('ext.star: invalid data');
  const rx = frame.width / 2;
  const ry = frame.height / 2;
  const vertices: Readonly<{ x: number; y: number }>[] = [];
  for (let i = 0; i < data.points * 2; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / data.points;
    const scale = i % 2 === 0 ? 1 : data.innerRatio;
    vertices.push({
      x: rx + Math.cos(angle) * rx * scale,
      y: ry + Math.sin(angle) * ry * scale,
    });
  }
  const { cornerRadius = 0 } = data;
  if (cornerRadius > 0 && rx > 0 && ry > 0) {
    const { verbs, points } = rounded(vertices, cornerRadius, 1 / STAR_GRID);
    return { verbs, points: points.map(snap), fillRule: 'nonzero' as const };
  }
  return {
    verbs: [
      'move',
      ...Array.from({ length: data.points * 2 - 1 }, () => 'line' as const),
      'close',
    ] as const,
    points: vertices.flatMap(({ x, y }) => [snap(x), snap(y)]),
    fillRule: 'nonzero' as const,
  };
}

/**
 * `ext.star`, the sample extension: the custom node type `ext.star` and the command
 * `ext.star.create`, whose arguments are `StarCreateArgs`.
 */
export const starExtension: Extension = Object.freeze({
  id: 'ext.star',
  nodeTypes: Object.freeze([
    Object.freeze({
      customType: STAR_TYPE,
      validate: isStarData,
      defaults: () => ({ points: 5, innerRatio: 0.5 }),
      toScene: starPath,
    }),
  ]),
  commands: Object.freeze([
    Object.freeze({
      id: 'ext.star.create',
      /** `args`: `StarCreateArgs`, `{ frame, points?, innerRatio?, cornerRadius? }`. */
      run(args: JsonValue | undefined, api: ExtensionApi) {
        const input = (
          typeof args === 'object' && args !== null && !Array.isArray(args) ? args : {}
        ) as Record<string, JsonValue>;
        const cornerRadius = input.cornerRadius ?? 0;
        const data = {
          points: input.points ?? 5,
          innerRatio: input.innerRatio ?? 0.5,
          // V170-P1: 0 is no radius.
          ...(cornerRadius === 0 ? {} : { cornerRadius }),
        };
        return api.execute({
          type: 'createCustomNode',
          customType: STAR_TYPE,
          frame: input.frame as unknown as Frame,
          data,
          name: 'Star',
        });
      },
    }),
  ]),
});
