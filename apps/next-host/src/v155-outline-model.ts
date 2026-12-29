import type { DocumentV8, SceneAffine, ScenePathGeometry } from '@vector-studio/editor-core';
import { DEFAULT_PAGE_BACKGROUND, type Color } from '@vector-studio/model';

// V-155 contract (docs/plans/viz-v155-outline-view-pixel-grid-contract.md), sections 4 and 5: the
// pure parts of the studio's outline view and the colour rule it shares with the pixel grid.

/** The background of `page`: its own, or the default (V-41). */
export function pageBackground(document: DocumentV8, page: string): Color {
  return document.pages.find((entry) => entry.id === page)?.background ?? DEFAULT_PAGE_BACKGROUND;
}

/** Whether dark lines go on `background`: the luminance of its stored channels is 0.5 or more. */
export function isLight({ r, g, b }: Color): boolean {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b >= 0.5;
}

/** The colour of the outlines and of the caret on `background` (V155-H2, H4). */
export function outlineColour(background: Color): string {
  return isLight(background) ? '#1e1e1e' : '#e6e6e6';
}

/** Where a path is drawn: a 2D context, or a test's record. */
export type PathTarget = Pick<
  CanvasRenderingContext2D,
  'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'
>;

/**
 * Adds `geometry` under `transform` to the path of `target`, so that a stroke keeps its width
 * under every transform. False, and nothing added, when it lies wholly outside a canvas of
 * `width` × `height`: more than `margin` beyond one of its sides.
 */
export function tracePath(
  target: PathTarget,
  { verbs, points }: ScenePathGeometry,
  [a, b, c, d, e, f]: SceneAffine,
  width: number,
  height: number,
  margin: number,
): boolean {
  const placed: number[] = [];
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let at = 0; at < points.length; at += 2) {
    const x = a * points[at]! + c * points[at + 1]! + e;
    const y = b * points[at]! + d * points[at + 1]! + f;
    placed.push(x, y);
    // A curve lies inside the hull of its points.
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (left > width + margin || top > height + margin || right < -margin || bottom < -margin) {
    return false;
  }
  let at = 0;
  const next = () => placed[at++]!;
  for (const verb of verbs) {
    if (verb === 'move') target.moveTo(next(), next());
    else if (verb === 'line') target.lineTo(next(), next());
    else if (verb === 'cubic') {
      target.bezierCurveTo(next(), next(), next(), next(), next(), next());
    } else target.closePath();
  }
  return true;
}
