import {
  SCENE_IMAGE_ADJUST_KEYS,
  imageAdjustCoefficients,
  isSceneColor,
  type SceneAffine,
  type SceneColor,
  type SceneGradient,
  type SceneImageAdjust,
  type SceneImagePaint,
  type ScenePaint,
} from '@vector-studio/contracts';

/**
 * E23 contract (docs/plans/d9-e23-gradient-paint-contract.md), unit U2: a gradient paint record.
 * `map` is G = M⁻¹ · W⁻¹ · T(origin), the affine from a document point relative to the record's
 * origin to gradient space, composed in binary64 and rounded once to binary32 (section 4).
 * `offsets` and `colors` hold the stops; colours are premultiplied in binary64 and rounded once.
 * Plain values; unit U3 owns the GPU layout.
 */
export type GradientRecord = Readonly<{
  kind: SceneGradient['kind'];
  spread: SceneGradient['spread'];
  map: readonly number[];
  offsets: readonly number[];
  /** Four premultiplied lanes per stop. */
  colors: readonly number[];
}>;

/**
 * V-32 contract (docs/plans/viz-v32-image-contract.md), V32-K8: an image paint record. `map` is
 * G = M⁻¹ · W⁻¹ · T(origin) as for a gradient, from a document point relative to the origin to
 * image space [0, 1]². The backend binds the texture of `image` for the draw and writes the
 * texture size into the record (V32-K2 LOD). `adjust` is absent, or the coefficients of the
 * paint's values, each rounded once (V134-K2): three slopes, the intercept, the saturation and the
 * low and the high point of the tone curve.
 */
export type ImagePaintRecord = Readonly<{
  kind: 'image';
  wrapX: SceneImagePaint['wrapX'];
  wrapY: SceneImagePaint['wrapY'];
  map: readonly number[];
  image: string;
  adjust?: readonly number[];
}>;

/** A paint record of the frame's table: a gradient (E23) or an image (V-32). */
export type GradientPaintRecord = GradientRecord | ImagePaintRecord;

/** A paint whose colour lanes the solid draw paths use: a gradient packs as transparent. */
export const GRADIENT_COLOR_LANES: SceneColor = Object.freeze({ r: 0, g: 0, b: 0, a: 0 });

/** The solid lanes of a paint: its colour, or transparent for a gradient (E23 U2). */
export function paintColorLanes(paint: ScenePaint): SceneColor {
  return isSceneColor(paint) ? paint : GRADIENT_COLOR_LANES;
}

/** A paint that needs a record: a gradient (E23) or an image (V-32). */
export type RecordPaint = SceneGradient | SceneImagePaint;

type Origin = Readonly<{ x: number; y: number }>;

/**
 * Builds a record, or null when a lane is not finite in binary32 (E23-K8). `world` is the
 * node's world affine and `origin` the packet origin the draw's frame is rebased to.
 */
export function buildGradientRecord(
  gradient: RecordPaint,
  world: SceneAffine,
  origin: Origin,
): GradientPaintRecord | null {
  // W⁻¹ · T(origin): d ↦ W⁻¹(d + origin).
  const local = invert(world);
  if (local === null) return null;
  const rebased: SceneAffine = [
    local[0],
    local[1],
    local[2],
    local[3],
    local[0] * origin.x + local[2] * origin.y + local[4],
    local[1] * origin.x + local[3] * origin.y + local[5],
  ];
  const inverse = invert(gradient.transform);
  if (inverse === null) return null;
  const map = compose(inverse, rebased).map(Math.fround);
  if (!map.every(Number.isFinite)) return null;
  if (gradient.kind === 'image') {
    return Object.freeze({
      kind: 'image' as const,
      wrapX: gradient.wrapX,
      wrapY: gradient.wrapY,
      map: Object.freeze(map),
      image: gradient.image,
      ...(gradient.adjust === undefined ? {} : { adjust: adjustLanes(gradient.adjust) }),
    });
  }
  const offsets = gradient.stops.map((stop) => Math.fround(stop.offset));
  const colors = gradient.stops.flatMap(({ color }) =>
    [color.r * color.a, color.g * color.a, color.b * color.a, color.a].map(Math.fround),
  );
  return Object.freeze({
    kind: gradient.kind,
    spread: gradient.spread,
    map: Object.freeze(map),
    offsets: Object.freeze(offsets),
    colors: Object.freeze(colors),
  });
}

/** V134-K2: the coefficients in the order of `ImagePaintRecord.adjust`. */
function adjustLanes(adjust: SceneImageAdjust): readonly number[] {
  const { slopes, intercept, saturation, low, high } = imageAdjustCoefficients(adjust);
  return Object.freeze([...slopes, intercept, saturation, low, high].map(Math.fround));
}

type CacheEntry = Readonly<{
  gradient: RecordPaint;
  world: SceneAffine;
  origin: Origin;
  record: GradientPaintRecord | null;
}>;

/**
 * E23 U2: the frame's gradient records. Each frame numbers the drawn gradient paints from 1 in
 * the order they are requested (0 is a solid paint or an out-of-range record). A paint whose
 * gradient values, world affine and origin are unchanged keeps its record object, so `builds`
 * counts records whose values changed: a camera change builds none.
 */
export class GradientRecordTable {
  #cache = new Map<string, CacheEntry>();
  #seen = new Set<string>();
  #records: GradientPaintRecord[] = [];
  #builds = 0;

  public begin(): void {
    this.#seen = new Set();
    this.#records = [];
    this.#builds = 0;
  }

  /** The 1-based record index of a gradient paint, or 0 when it is out of binary32 range. */
  public indexOf(key: string, gradient: RecordPaint, world: SceneAffine, origin: Origin): number {
    const record = this.recordOf(key, gradient, world, origin);
    return record === null ? 0 : this.add(record);
  }

  /** Adds a record to the frame's table and returns its 1-based index. */
  public add(record: GradientPaintRecord): number {
    this.#records.push(record);
    return this.#records.length;
  }

  /**
   * The record of a gradient paint, built only when its values changed, or null when it is out
   * of binary32 range. It joins the frame's table only through `add` or `indexOf`.
   */
  public recordOf(
    key: string,
    gradient: RecordPaint,
    world: SceneAffine,
    origin: Origin,
  ): GradientPaintRecord | null {
    this.#seen.add(key);
    let entry = this.#cache.get(key);
    if (
      entry === undefined ||
      !gradientEquals(entry.gradient, gradient) ||
      entry.origin.x !== origin.x ||
      entry.origin.y !== origin.y ||
      !entry.world.every((lane, index) => lane === world[index])
    ) {
      entry = Object.freeze({
        gradient,
        world,
        origin: Object.freeze({ x: origin.x, y: origin.y }),
        record: buildGradientRecord(gradient, world, origin),
      });
      this.#cache.set(key, entry);
      this.#builds += 1;
    }
    return entry.record;
  }

  /** Ends the frame: entries not requested this frame are released. */
  public end(): Readonly<{ records: readonly GradientPaintRecord[]; builds: number }> {
    for (const key of [...this.#cache.keys()]) {
      if (!this.#seen.has(key)) this.#cache.delete(key);
    }
    return Object.freeze({ records: Object.freeze(this.#records), builds: this.#builds });
  }

  public clear(): void {
    this.#cache.clear();
    this.begin();
  }
}

/** Value equality: the mirror copies nodes on every change, so identity is not stable. */
function gradientEquals(left: RecordPaint, right: RecordPaint): boolean {
  if (left === right) return true;
  if (left.kind === 'image' || right.kind === 'image') {
    return (
      left.kind === 'image' &&
      right.kind === 'image' &&
      left.image === right.image &&
      left.wrapX === right.wrapX &&
      left.wrapY === right.wrapY &&
      imageAdjustEquals(left.adjust, right.adjust) &&
      left.transform.every((lane, index) => lane === right.transform[index])
    );
  }
  return (
    left.kind === right.kind &&
    left.spread === right.spread &&
    left.transform.every((lane, index) => lane === right.transform[index]) &&
    left.stops.length === right.stops.length &&
    left.stops.every((stop, index) => {
      const other = right.stops[index]!;
      return (
        stop.offset === other.offset &&
        stop.color.r === other.color.r &&
        stop.color.g === other.color.g &&
        stop.color.b === other.color.b &&
        stop.color.a === other.color.a
      );
    })
  );
}

/** V134-K1: whether two image paints have the same values, an absent one counting as 0. */
export function imageAdjustEquals(
  left: SceneImageAdjust | undefined,
  right: SceneImageAdjust | undefined,
): boolean {
  return (
    left === right ||
    SCENE_IMAGE_ADJUST_KEYS.every((key) => (left?.[key] ?? 0) === (right?.[key] ?? 0))
  );
}

function invert([a, b, c, d, e, f]: SceneAffine): SceneAffine | null {
  const determinant = a * d - b * c;
  if (determinant === 0 || !Number.isFinite(determinant)) return null;
  const inverse: SceneAffine = [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
    (c * f - d * e) / determinant,
    (b * e - a * f) / determinant,
  ];
  return inverse.every(Number.isFinite) ? inverse : null;
}

/** left · right: right is applied first. */
function compose(left: SceneAffine, right: SceneAffine): SceneAffine {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}
