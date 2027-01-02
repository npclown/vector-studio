import type { DocumentV8, PathNodeV8 } from '@vector-studio/model';
import { expect } from 'vitest';
import {
  apply,
  localTransform,
  multiply,
  type Matrix,
} from '../../packages/editor-core/src/geometry.js';
import { documentTree, spaceOf } from '../../packages/editor-core/src/tree.js';
import type { PagePoint } from '../../packages/editor-core/src/types.js';
import { box, node, pathSpec } from './v129-documents.js';

// V-177 (docs/plans/viz-v177-path-bend-cut-join-contract.md): path layers written as path data
// text, and their points on the page.

const VERBS = { M: 'move', L: 'line', C: 'cubic', Z: 'close' } as const;

/** Path data of `M 0 0 L 1 0 C ... Z` in unit coordinates. */
export function data(text: string) {
  const tokens = text.trim().split(/[\s,]+/);
  const letters = tokens.filter((token) => token in VERBS) as (keyof typeof VERBS)[];
  return {
    verbs: letters.map((letter) => VERBS[letter]),
    points: tokens.filter((token) => !(token in VERBS)).map(Number),
    fillRule: 'nonzero',
  };
}

/** A path layer of `text` in a frame of 100 by 100 at the origin unless `more` says otherwise. */
export const drawn = (text: string, more: object = {}) =>
  pathSpec({ ...box(0, 0, 100, 100), path: data(text), ...more });

export const pathOf = (document: DocumentV8, id: string): PathNodeV8 => node(document, id, 'path');

/** Expects the path data of `id` to be exactly `text`. */
export function expectPath(document: DocumentV8, id: string, text: string): void {
  const { verbs, points } = data(text);
  const { path } = pathOf(document, id);
  expect({ verbs: path.verbs, points: path.points }, id).toEqual({ verbs, points });
}

/** The mapping of a node-local point to the page. */
export function matrixOf(document: DocumentV8, id: string): Matrix {
  const { parent, frame, rotation } = document.nodes[id]!;
  const { matrix } = spaceOf(documentTree(document), parent);
  return multiply(matrix, localTransform(frame, rotation));
}

/** Every stored point of a path on the page, in order. */
export function pagePoints(document: DocumentV8, id: string): PagePoint[] {
  const { path, frame } = pathOf(document, id);
  const matrix = matrixOf(document, id);
  return path.verbs
    .flatMap((verb) => Array<null>(verb === 'close' ? 0 : verb === 'cubic' ? 3 : 1).fill(null))
    .map((_, i) =>
      apply(matrix, path.points[2 * i]! * frame.width, path.points[2 * i + 1]! * frame.height),
    );
}

/** The M1-A05 bound: within `1e-9 · max(1, |coordinate|)` page units. */
export function expectNear(actual: readonly PagePoint[], wanted: readonly PagePoint[]): void {
  expect(actual.length).toBe(wanted.length);
  wanted.forEach((point, i) => {
    for (const axis of ['x', 'y'] as const) {
      const bound = 1e-9 * Math.max(1, Math.abs(point[axis]));
      expect(Math.abs(actual[i]![axis] - point[axis]), `${i}.${axis}`).toBeLessThanOrEqual(bound);
    }
  });
}
