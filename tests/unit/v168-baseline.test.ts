import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { baseline } from '../support/v168-baseline.js';

// V-168 contract (docs/plans/viz-v168-arrowheads-contract.md), V168-A02 and A03: documents and
// strokes without the new values give what they gave at 98593039, the commit before V-168's first
// unit. The digests were written there: this file, its support file, `v75-shapes.ts` and an
// empty `tests/fixtures/v168` copied into a worktree of it, and V168_WRITE_BASELINE=1.

const FILE = path.resolve(import.meta.dirname, '../fixtures/v168/baseline.json');

it('V168-A02, A03 what has no arrowhead is as before', { timeout: 60_000 }, () => {
  const now = baseline();
  if (process.env.V168_WRITE_BASELINE === '1') {
    writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
  }
  expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(Object.keys(now).length).toBeGreaterThan(80);
});
