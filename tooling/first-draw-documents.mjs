import { Buffer } from 'node:buffer';

// The documents that `tooling/measure-first-draw.mjs` and `tests/v64-first-draw` open: painted
// content (a gradient and an image) with and without a layer around it, in and out of the first
// view. V-135 contract (docs/plans/viz-v135-paint-pipelines-on-demand-contract.md), A06, A07, A10.

/** Farther than any window shows at 100% from the page's origin. */
export const AWAY = 6000;

const gradient = {
  kind: 'linear',
  transform: [1, 0, 0, 1, 0, 0],
  stops: [
    { offset: 0, color: { r: 0.9, g: 0.2, b: 0.1, a: 1 } },
    { offset: 1, color: { r: 0.1, g: 0.3, b: 0.9, a: 1 } },
  ],
  spread: 'pad',
};
// An 8 × 4 PNG, under the SHA-256 of its bytes.
const IMAGE_KEY = 'a5ac0e356f5551843a2a398608c77b67f1095ced0307daefb6e03a37036f668f';
const IMAGE = {
  mimeType: 'image/png',
  width: 8,
  height: 4,
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAGklEQVR4nGPQiDrxrEIEk2TAKqoRdYKBZB0Aj3wrwfdZu2QAAAAASUVORK5CYII=',
};
const image = { kind: 'image', image: IMAGE_KEY, scaleMode: 'fill', scale: 1 };
const shadow = {
  kind: 'dropShadow',
  visible: true,
  color: { r: 0, g: 0, b: 0, a: 0.6 },
  offsetX: 8,
  offsetY: 8,
  radius: 6,
};

const node = (id, parent, x, y, extra) => ({
  id,
  name: id,
  parent,
  frame: { x, y, width: 120, height: 90 },
  rotation: 0,
  constraints: { horizontal: 'start', vertical: 'start' },
  opacity: 1,
  visible: true,
  ...extra,
});
const shape = (id, parent, x, y, paint, effects = []) =>
  node(id, parent, x, y, {
    type: 'rectangle',
    cornerRadii: [0, 0, 0, 0],
    fills: [{ paint, visible: true, opacity: 1, blendMode: 'normal' }],
    stroke: null,
    blendMode: 'normal',
    effects,
  });

/** A gradient and an image without a layer around them. */
const plain = (x) => [
  shape('gradient', 'page-1', x + 60, 60, gradient),
  shape('image', 'page-1', x + 220, 60, image),
];
/** The same, each with a shadow (`effect-paint`). */
const effect = (x) => [
  shape('shadow-gradient', 'page-1', x + 60, 200, gradient, [shadow]),
  shape('shadow-image', 'page-1', x + 220, 200, image, [shadow]),
];
/** The same in a frame at half opacity (`layer-paint`). */
const layer = (x) => [
  node('group', 'page-1', x + 60, 340, {
    frame: { x: x + 60, y: 340, width: 280, height: 90 },
    type: 'frame',
    opacity: 0.5,
    children: ['group-gradient', 'group-image'],
    fills: [],
    stroke: null,
    blendMode: 'passThrough',
    effects: [],
  }),
  shape('group-gradient', 'group', 0, 0, gradient),
  shape('group-image', 'group', 160, 0, image),
];

const documentOf = (nodes) => ({
  schemaVersion: 8,
  id: 'first-draw',
  pages: [
    {
      id: 'page-1',
      name: 'Page 1',
      // Light, so that a black shadow shows.
      background: { r: 0.8, g: 0.8, b: 0.5, a: 1 },
      children: nodes.filter(({ parent }) => parent === 'page-1').map(({ id }) => id),
    },
  ],
  nodes: Object.fromEntries(nodes.map((entry) => [entry.id, entry])),
  images: { [IMAGE_KEY]: IMAGE },
});

export const FIRST_DRAW_DOCUMENTS = Object.freeze({
  plain: documentOf(plain(0)),
  effect: documentOf([...plain(0), ...effect(0)]),
  layer: documentOf([...plain(0), ...layer(0)]),
  both: documentOf([...plain(0), ...effect(0), ...layer(0)]),
  'effect-away': documentOf([...plain(0), ...effect(AWAY)]),
  'layer-away': documentOf([...plain(0), ...layer(AWAY)]),
});

/** Opens a document as a person does, with "Open file". */
export async function openDocument(page, name) {
  await page.getByTestId('open-file').setInputFiles({
    name: `${name}.vstudio.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        envelopeVersion: 1,
        lastOpenPageId: 'page-1',
        document: FIRST_DRAW_DOCUMENTS[name],
      }),
    ),
  });
  await page
    .getByTestId('studio-status')
    .filter({ hasText: 'File opened' })
    .waitFor({ timeout: 30_000 });
}

/** Opens a document and waits until the browser stores it. */
export async function storeDocument(page, name) {
  // Until the stored files are looked up, the page does not listen yet.
  await page
    .locator('[data-testid="studio-persist"]:not([data-persist="restoring"])')
    .waitFor({ timeout: 30_000 });
  await openDocument(page, name);
  // `saved` can be the state before the file; the autosave starts 500 ms after a change.
  await page.waitForTimeout(1_500);
  await page.locator('[data-testid="studio-persist"][data-persist="saved"]').waitFor();
}
