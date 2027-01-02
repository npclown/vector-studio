import type { NodeV8, Stroke } from '@vector-studio/model';
import { outlineContours } from './boolean-command.js';
import { boxOutline } from './box-outline.js';
import type { CustomRules } from './edit-support.js';
import { endKinds, pathSource, showsHeads } from './path-ends.js';
import { clampedRadii, ellipseOutline, lineContent } from './projector.js';
import { effectiveStrokeAlign } from './stroke-align.js';
import { strokeBand } from './stroke-band.js';
import { fillOutline, headedOutline, strokeOutline, type OutlineResult } from './stroke-outline.js';

// V-75 contract (docs/plans/viz-v75-outline-simplify-contract.md), V75-O2: the region one stroke of
// a layer paints, for `outlineStrokes` and for the lines in a boolean (V-175 contract, V175-G2).

export type Stroked = Extract<
  NodeV8,
  { type: 'rectangle' | 'ellipse' | 'line' | 'path' | 'custom' }
>;

/** V75-O2: the node-local region of `stroke`, one of `layerStrokes`, on `node`. */
export function strokeRegion(
  node: Stroked,
  stroke: Stroke,
  custom: Pick<CustomRules, 'geometry'>,
): OutlineResult {
  const { width, height } = node.frame;
  const nothing: OutlineResult = { ok: false, code: 'empty' };
  switch (node.type) {
    case 'rectangle':
    case 'ellipse':
      // An empty box draws nothing (P1's degenerate rule, M4-P3).
      if (width === 0 || height === 0) return nothing;
      if (node.type === 'rectangle' && stroke.sides !== undefined) {
        // V167-E6: the band, whose hole runs against its outline.
        const band = strokeBand(node.frame, clampedRadii(node.cornerRadii, width, height), stroke);
        return band === null
          ? nothing
          : { ok: true, contours: outlineContours(band, [1, 0, 0, 1, 0, 0]) };
      }
      return strokeOutline(
        node.type === 'ellipse'
          ? ellipseOutline(width, height)
          : boxOutline(
              width,
              height,
              clampedRadii(node.cornerRadii, width, height),
              node.cornerSmoothing ?? 0,
            ),
        stroke,
        effectiveStrokeAlign(stroke, null),
      );
    case 'line': {
      const { geometry, style } = lineContent({ ...node, stroke });
      return style.stroke === null
        ? fillOutline(geometry, stroke.width)
        : strokeOutline(geometry, stroke);
    }
    case 'path':
      // V168-E5: with its heads, when it shows any.
      return showsHeads(node, stroke)
        ? headedOutline(pathSource(node), stroke, endKinds(node))
        : strokeOutline(pathSource(node), stroke, effectiveStrokeAlign(stroke, node.path.verbs));
    case 'custom': {
      const geometry = custom.geometry?.(node) ?? null;
      if (geometry === null) return nothing;
      return strokeOutline(geometry, stroke, effectiveStrokeAlign(stroke, geometry.verbs));
    }
  }
}
