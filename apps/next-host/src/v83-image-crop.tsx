import type { ImageCropOverlay, PagePoint, RenderCamera } from '@vector-studio/editor-core';
import { isImagePaint, type ImageAdjust, type ImageAsset, type NodeV8 } from '@vector-studio/model';
import { ImageAdjustFilter } from '@vector-studio/ui';
import { useEffect, useId, useState } from 'react';
import { HANDLE_PX, type HandleCursor } from './m2-geometry';

// V-83 contract, V83-U1: crop mode's overlay: the picture, faint outside the shape, its outline
// with four handles, and the shape's box; and the cursor over them. V-134 (V134-P3): the picture
// has the fill's adjustments, as inside the shape.

/**
 * The cursor of a hover at `point`, in the order of the select tool's press (V83-T1): a corner of
 * the picture within `6 / zoom`, at most a quarter of its shorter side, then its rectangle.
 */
export function cropCursorAt(
  { corners }: ImageCropOverlay,
  point: PagePoint,
  zoom: number,
): HandleCursor | null {
  const [origin, right, , bottom] = corners;
  const u = { x: right.x - origin.x, y: right.y - origin.y };
  const v = { x: bottom.x - origin.x, y: bottom.y - origin.y };
  const width = Math.hypot(u.x, u.y);
  const height = Math.hypot(v.x, v.y);
  let reach = Math.min(HANDLE_PX / zoom, Math.min(width, height) / 4);
  let cursor: HandleCursor | null = null;
  corners.forEach((corner, index) => {
    const distance = Math.hypot(point.x - corner.x, point.y - corner.y);
    if (distance > reach) return;
    reach = distance;
    const opposite = corners[(index + 2) % 4]!;
    const angle = (Math.atan2(corner.y - opposite.y, corner.x - opposite.x) * 180) / Math.PI;
    cursor = { kind: 'resize', angle };
  });
  if (cursor !== null) return cursor;
  const d = { x: point.x - origin.x, y: point.y - origin.y };
  const along = (d.x * u.x + d.y * u.y) / (width * width);
  const down = (d.x * v.x + d.y * v.y) / (height * height);
  const inside = along >= 0 && along <= 1 && down >= 0 && down <= 1;
  return inside ? { kind: 'move', angle: 0 } : null;
}

/** The overlay's shape outline as SVG path data in CSS px. */
export function outlinePath(
  { verbs, points }: ImageCropOverlay['outline'],
  toScreen: (x: number, y: number) => readonly [number, number],
): string {
  let next = 0;
  const take = (count: number) =>
    points
      .slice(next, (next += count))
      .map(({ x, y }) => toScreen(x, y).join(' '))
      .join(' ');
  return verbs
    .map((verb) =>
      verb === 'close'
        ? 'Z'
        : verb === 'cubic'
          ? `C${take(3)}`
          : `${verb === 'move' ? 'M' : 'L'}${take(1)}`,
    )
    .join('');
}

/** The adjustments of the image crop mode moves: those of the node's topmost fill. */
export function croppedAdjust(node: NodeV8 | undefined): ImageAdjust | undefined {
  const paint = node !== undefined && 'fills' in node ? node.fills.at(-1)?.paint : undefined;
  return paint !== undefined && isImagePaint(paint) ? paint.adjust : undefined;
}

/** An object URL of the asset's bytes, revoked when the image changes or the mode ends. */
function useAssetUrl(asset: ImageAsset | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (asset === undefined) return undefined;
    const bytes = Uint8Array.from(atob(asset.data), (char) => char.charCodeAt(0));
    const made = URL.createObjectURL(new Blob([bytes], { type: asset.mimeType }));
    setUrl(made);
    return () => {
      setUrl(null);
      URL.revokeObjectURL(made);
    };
  }, [asset]);
  return url;
}

export function ImageCropShapes({
  overlay,
  asset,
  adjust,
  camera,
  width,
  height,
}: {
  overlay: ImageCropOverlay;
  asset: ImageAsset | undefined;
  /** `croppedAdjust` of the node (V134-P3). */
  adjust?: ImageAdjust | undefined;
  camera: RenderCamera;
  /** The canvas size in CSS px. */
  width: number;
  height: number;
}) {
  const mask = useId();
  const filter = useId();
  const url = useAssetUrl(asset);
  const { position, zoom } = camera;
  const toScreen = (x: number, y: number) =>
    [(x - position.x) * zoom, (y - position.y) * zoom] as const;
  const corners = overlay.corners.map(({ x, y }) => toScreen(x, y));
  const list = (points: readonly (readonly [number, number])[]) =>
    points.map(([x, y]) => `${x},${y}`).join(' ');
  const [origin, right, , bottom] = corners as [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  const outline = list(corners);
  return (
    <g data-testid="image-crop" data-id={overlay.id}>
      {url === null || asset === undefined ? null : (
        <>
          <mask id={mask} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
            <rect width={width} height={height} fill="#fff" />
            <path
              d={outlinePath(overlay.outline, toScreen)}
              fill="#000"
              fillRule={overlay.fillRule}
            />
          </mask>
          {adjust !== undefined && <ImageAdjustFilter id={filter} adjust={adjust} />}
          <g mask={`url(#${mask})`}>
            <image
              data-testid="image-crop-ghost"
              href={url}
              width={asset.width}
              height={asset.height}
              preserveAspectRatio="none"
              opacity={0.4}
              filter={adjust === undefined ? undefined : `url(#${filter})`}
              transform={`matrix(${[
                (right[0] - origin[0]) / asset.width,
                (right[1] - origin[1]) / asset.width,
                (bottom[0] - origin[0]) / asset.height,
                (bottom[1] - origin[1]) / asset.height,
                origin[0],
                origin[1],
              ].join(' ')})`}
            />
          </g>
        </>
      )}
      <polygon points={outline} fill="none" stroke="#fff" strokeWidth={4} />
      <polygon
        data-testid="image-crop-box"
        points={list(overlay.box.map(({ x, y }) => toScreen(x, y)))}
        fill="none"
        stroke="#1e78ff"
      />
      <polygon
        data-testid="image-crop-outline"
        points={outline}
        fill="none"
        stroke="#1e78ff"
        strokeWidth={2}
      />
      {corners.map(([x, y], index) => (
        <rect
          key={index}
          data-testid="image-crop-handle"
          data-corner={index}
          x={x - 3}
          y={y - 3}
          width={6}
          height={6}
          fill="#fff"
          stroke="#1e78ff"
        />
      ))}
    </g>
  );
}
