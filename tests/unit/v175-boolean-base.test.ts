import { serializeDocument } from '@vector-studio/model';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { mulberry32 } from '../support/boolean-oracle.js';
import { edit } from '../support/v129-documents.js';
import { drawn, editorOn, newResults, PAGE } from '../support/v129-oracle.js';
import { FIXTURES, lookupIn, randomSet, rootOf, type SourceSet } from '../support/v129-sources.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md), A10: a boolean of V-129's sources has
// the key, the result, the drawing, the export and the bytes that it had at the base of the unit,
// fcb24c17, and a boolean is made of them as there. The digests were written there by this file
// with V175_BASE=1.

const FILE = path.resolve(import.meta.dirname, '../fixtures/v175/base-digests.json');

const digest = (value: unknown): string =>
  createHash('sha256')
    .update(
      JSON.stringify(value, (_, held: unknown) => {
        if (held instanceof Map || held instanceof Set)
          return Array.from(held as Iterable<unknown>);
        return ArrayBuffer.isView(held) ? Array.from(held as Float64Array) : held;
      }),
    )
    .digest('hex');

/** Every key that reading `set` leaves in a new cache, and the result. */
function read(set: SourceSet): unknown {
  const cache = newResults();
  const outcome = cache.result(rootOf(set), lookupIn(set));
  const { outcomes } = cache as unknown as { outcomes: ReadonlyMap<string, unknown> };
  return [[...outcomes.keys()], outcome];
}

function digests(): Record<string, string> {
  const nodes = Object.values(PAGE.nodes);
  const booleans = nodes.filter((node) => node.type === 'boolean');
  const found: Record<string, string> = {
    fixtures: digest(Object.values(FIXTURES).map(read)),
    page: digest(booleans.map(({ id }) => read({ root: id, nodes: PAGE.nodes }))),
    bytes: digest(serializeDocument(PAGE)),
    drawing: digest(drawn(PAGE)),
    svg: digest(editorOn(PAGE).query({ type: 'exportSvg' })),
  };
  const rand = mulberry32(0x1750);
  found.random = digest(Array.from({ length: 300 }, () => read(randomSet(rand))));
  // Each pair of neighbours among the shapes, in every order of the two.
  const shapes = ['rectangle', 'ellipse', 'path', 'custom', 'boolean'];
  const made: unknown[] = [];
  for (const a of nodes) {
    for (const b of nodes) {
      if (a === b || a.parent !== b.parent) continue;
      if (!shapes.includes(a.type) || !shapes.includes(b.type)) continue;
      const result = edit(PAGE, { type: 'booleanNodes', ids: [a.id, b.id], op: 'subtract' });
      made.push(result.ok ? digest(result.document.nodes) : [result.code, result.path]);
    }
  }
  found.made = `${made.length} ${digest(made)}`;
  found.flat = digest(
    booleans
      .map(({ id }) => edit(PAGE, { type: 'flattenNodes', ids: [id] }))
      .map((result) => (result.ok ? result.document.nodes : result.code)),
  );
  return found;
}

it('V175-A10 leaves the booleans of the earlier sources as they were', () => {
  const now = digests();
  if (process.env.V175_BASE === '1') writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
  expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
});
