import {
  isImagePaint,
  type DocumentV8,
  type Fill,
  type ImageCrop,
  type ImagePaint,
  type NodeV8,
} from '@vector-studio/model';
import type { ScenePathGeometry } from '@vector-studio/contracts';
import { deepFreeze } from './freeze.js';
import { isLocked } from './hit-test.js';
import {
  CROP_EPSILON,
  DEFAULT_IMAGE_CROP,
  cropPlacement,
  type CropPlacement,
} from './image-placement.js';
import { nodePlacement } from './path-edit.js';
import { ancestors, documentTree, pageOf } from './tree.js';
import type { DocumentCommand, ImageCropOverlay, ImageCropPatch, PagePoint } from './types.js';

// V-83 contract, sections 4 and 5: crop mode's target, and the crops its drags and nudges make.
// All arithmetic runs in the node's own box with the paint's mirror undone, where the image lies
// unmirrored (`CropTarget.toBox`).

type Filled = Extract<NodeV8, { fills: readonly Fill[] }>;

/** What crop mode edits: the topmost fill of a node, as the document has it. */
export type CropTarget = Readonly<{
  node: Filled;
  paint: ImagePaint;
  /** The stored crop, or the default. */
  crop: ImageCrop;
  image: Readonly<{ width: number; height: number }>;
  placement: CropPlacement;
  /** A page point in the node's box, the paint's mirror undone, and back. */
  toBox(point: PagePoint): PagePoint;
  toPage(point: PagePoint): PagePoint;
}>;

/** The corners of the image in its own order: top-left, top-right, bottom-right, bottom-left. */
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

export type CropCorner = 0 | 1 | 2 | 3;

/**
 * V83-E3: the crop target of node `id` of `page`, or null when crop mode does not take it: it must
 * be drawn and not locked, with a visible topmost fill that is an image of the table in mode
 * `fill`, in a box with no zero side. It does not take a boolean (V129-E6).
 */
export function cropTarget(document: DocumentV8, page: string, id: string): CropTarget | null {
  const node = Object.hasOwn(document.nodes, id) ? document.nodes[id] : undefined;
  if (node === undefined || !('fills' in node) || node.type === 'boolean') return null;
  const tree = documentTree(document);
  if (pageOf(tree, id) !== page || isLocked(document, id)) return null;
  if (!node.visible || ancestors(tree, id).some((owner) => !owner.visible)) return null;
  const fill = node.fills[node.fills.length - 1];
  if (fill === undefined || !fill.visible || !isImagePaint(fill.paint)) return null;
  const { paint } = fill;
  const { width, height } = node.frame;
  if (paint.scaleMode !== 'fill' || !(width > 0) || !(height > 0)) return null;
  const image =
    document.images !== undefined && Object.hasOwn(document.images, paint.image)
      ? document.images[paint.image]!
      : null;
  if (image === null) return null;
  const crop = paint.crop ?? DEFAULT_IMAGE_CROP;
  const { toPage, toLocal } = nodePlacement(document, node);
  const mirror = ({ x, y }: PagePoint): PagePoint => ({
    x: paint.flipX === true ? width - x : x,
    y: paint.flipY === true ? height - y : y,
  });
  return {
    node,
    paint,
    crop,
    image,
    placement: cropPlacement(crop, width, height, image.width, image.height),
    toBox: (point) => mirror(toLocal(point)),
    toPage: (point) => toPage(mirror(point)),
  };
}

/** Corner `index` of the image in the box. */
function cornerOf({ placement }: CropTarget, index: CropCorner): PagePoint {
  const [u, v] = CORNERS[index];
  return { x: placement.x + u * placement.width, y: placement.y + v * placement.height };
}

/**
 * V83-T1: the corner of the image within `radius` page units of `point`, at most a quarter of the
 * image's shorter side; else `'inside'` its rectangle; else null.
 */
export function cropHit(
  target: CropTarget,
  point: PagePoint,
  radius: number,
): CropCorner | 'inside' | null {
  const at = target.toBox(point);
  const { x, y, width, height } = target.placement;
  let best: CropCorner | null = null;
  let reach = Math.min(radius, Math.min(width, height) / 4);
  for (const index of [0, 1, 2, 3] as const) {
    const corner = cornerOf(target, index);
    const distance = Math.hypot(at.x - corner.x, at.y - corner.y);
    if (distance <= reach) {
      best = index;
      reach = distance;
    }
  }
  if (best !== null) return best;
  return at.x >= x && at.x <= x + width && at.y >= y && at.y <= y + height ? 'inside' : null;
}

/**
 * V83-P2a: what to write so that the image shows centre `(cx, cy)` at `zoom`, both moved into
 * range first, or null for nothing: a member whose stored value already draws that is left out.
 */
function settle(target: CropTarget, zoom: number, cx: number, cy: number): ImageCropPatch | null {
  const { crop, node, image } = target;
  const { width, height } = node.frame;
  const limited = Math.min(100, Math.max(1, zoom));
  const next = Math.abs(limited / crop.zoom - 1) <= CROP_EPSILON ? crop.zoom : limited;
  const place = (x: number, y: number) =>
    cropPlacement({ x, y, zoom: next }, width, height, image.width, image.height);
  const wanted = place(cx, cy);
  const stored = place(crop.x, crop.y);
  const patch = {
    ...(Math.abs(wanted.cx - stored.cx) <= CROP_EPSILON ? {} : { x: wanted.cx }),
    ...(Math.abs(wanted.cy - stored.cy) <= CROP_EPSILON ? {} : { y: wanted.cy }),
    ...(next === crop.zoom ? {} : { zoom: next }),
  };
  return Object.keys(patch).length === 0 ? null : patch;
}

/** V83-T2: the crop after the image moved with the pointer from `from` to `to` (page points). */
export function movedCrop(
  target: CropTarget,
  from: PagePoint,
  to: PagePoint,
): ImageCropPatch | null {
  const a = target.toBox(from);
  const b = target.toBox(to);
  const { width, height, cx, cy } = target.placement;
  return settle(target, target.crop.zoom, cx - (b.x - a.x) / width, cy - (b.y - a.y) / height);
}

/**
 * V83-T3: the crop after corner `index` was dragged from the press point `from` to `to`: the
 * opposite corner stays, or with `centred` the centre of the box.
 */
export function scaledCrop(
  target: CropTarget,
  index: CropCorner,
  from: PagePoint,
  to: PagePoint,
  centred: boolean,
): ImageCropPatch | null {
  const { placement, node, crop } = target;
  const corner = cornerOf(target, index);
  const a = target.toBox(from);
  const b = target.toBox(to);
  const fixed = centred
    ? { x: node.frame.width / 2, y: node.frame.height / 2 }
    : cornerOf(target, ((index + 2) % 4) as CropCorner);
  // The diagonal from the fixed point to the corner, and the dragged corner projected on it.
  const dx = corner.x - fixed.x;
  const dy = corner.y - fixed.y;
  const px = dx + (b.x - a.x);
  const py = dy + (b.y - a.y);
  const factor = (px * dx + py * dy) / (dx * dx + dy * dy);
  const zoom = Math.min(100, Math.max(1, crop.zoom * factor));
  const scale = zoom / crop.zoom;
  // The fixed point keeps its image fraction `u`: the centre lies `(w/2 − fixed) / size` past it.
  const centre = (from: number, half: number, origin: number, size: number) =>
    (from - origin) / size + (half - from) / (size * scale);
  return settle(
    target,
    zoom,
    centre(fixed.x, node.frame.width / 2, placement.x, placement.width),
    centre(fixed.y, node.frame.height / 2, placement.y, placement.height),
  );
}

/** The `setImagePaint` that writes `patch` to the target's fill. */
export function cropCommand(target: CropTarget, crop: ImageCropPatch): DocumentCommand {
  return { type: 'setImagePaint', ids: [target.node.id], crop };
}

/** V83-E4: the `imageCropOverlay` query's value; `outline` is the shape's fill outline. */
export function imageCropOverlay(
  document: DocumentV8,
  target: CropTarget,
  outline: ScenePathGeometry | null,
): ImageCropOverlay {
  const { node, paint } = target;
  const { width, height } = node.frame;
  const { toPage } = nodePlacement(document, node);
  const at = (x: number, y: number) => toPage({ x, y });
  const corner = (index: CropCorner) => target.toPage(cornerOf(target, index));
  const points: PagePoint[] = [];
  const list = outline?.points ?? [];
  for (let i = 0; i + 1 < list.length; i += 2) points.push(at(list[i]!, list[i + 1]!));
  return deepFreeze({
    id: node.id,
    image: paint.image,
    corners: [corner(0), corner(1), corner(2), corner(3)] as const,
    box: [at(0, 0), at(width, 0), at(width, height), at(0, height)] as const,
    outline: { verbs: [...(outline?.verbs ?? [])], points },
    fillRule: outline?.fillRule ?? 'nonzero',
  });
}
