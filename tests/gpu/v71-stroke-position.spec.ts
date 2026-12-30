import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { E39Scene } from '../../apps/playground/src/e39-painted-once.js';
import { documentFixtures, sceneNodes } from '../support/v71-stroke-documents.js';
import {
  CENTRE,
  check,
  CLOSE,
  CLOSEST,
  fixturesFor,
  VIEWPORT,
  type Align,
  type Fixture,
  type Outcome,
} from '../support/v71-stroke-oracle.js';
import { sidedFixtures } from '../support/v167-stroke-documents.js';
import { arrowFixtures } from '../support/v168-arrow-documents.js';
import { strokeListFixtures } from '../support/v86-stroke-documents.js';

// V-71 contract (docs/plans/viz-v71-stroke-position-contract.md), acceptance V71-A06:
// the pixels of inside and outside strokes against V71-G1, on the e39-painted-once.html page with
// the release WASM, at 4x. The scenes are hand-built in the shape of V71-R2, then
// projected from documents (U3). V86-A06 adds layers with three strokes, V167-A06 (contract
// docs/plans/viz-v167-stroke-sides-contract.md) boxes with a width for each side, V168-A08
// (docs/plans/viz-v168-arrowheads-contract.md) paths and lines with arrowheads. It needs `pnpm build` and `pnpm build:kernel`:
//
//   pnpm test:v71-swiftshader                                              (headless container)
//   pnpm exec playwright test -c playwright.gpu.config.ts tests/gpu/v71-stroke-position.spec.ts
//
// The oracle (tests/support/v71-stroke-oracle.ts) decides per point whether it lies in the fill region F (winding of the flattened
// outline) and in the doubled stroke D (distance to the outline or its dashes; round joins and
// caps, or a rectangle's mitred frame), then composites the node's stroke over its fill at its
// opacity. Checks per fixture and zoom:
// 1. every pixel whose surroundings 1 device pixel around lie in one region is within 2/255;
// 2. on the shared edge of an opaque fill and an opaque outside stroke, nothing shows through
//    (at least 254/255), and around an opaque inside stroke no fill colour shows.
// Each test writes .tools/v71-stroke-position/<stamp>/<project>/<name>.json.

test.use({ trace: 'off' });

const runRoot = path.resolve(
  process.env.V71_OUTPUT_DIR ?? '.tools/v71-stroke-position',
  `${new Date().toISOString().replaceAll(/[:.]/gu, '-')}-${process.pid}`,
);

/** The whole shapes at zoom 1.3, and their top left part, or that of `close`, closer up. */
function sceneOf(fixture: Pick<Fixture, 'nodes' | 'close'>, zoom: number): E39Scene {
  const [x, y] = zoom < 2 ? CENTRE : zoom < 5 ? (fixture.close ?? CLOSE) : CLOSEST;
  return {
    nodes: fixture.nodes,
    camera: {
      position: {
        x: x - VIEWPORT.width / 2 / zoom,
        y: y - VIEWPORT.height / 2 / zoom,
      },
      zoom,
    },
  };
}

async function open(page: Page, query = ''): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/e39-painted-once.html?samples=4&dpr=1&features=all${query}`);
  await page.waitForFunction(() => window.__vectorStudioE39 !== undefined, undefined, {
    timeout: 60_000,
  });
  const ready = await page.evaluate(() => window.__vectorStudioE39.ready);
  expect(ready.supported, String(ready.reason)).toBe(true);
  return errors;
}

const render = (page: Page, scene: E39Scene) =>
  page.evaluate((input) => window.__vectorStudioE39.render(input), scene);

/** Renders `fixture` at each zoom, checks it and writes the report; returns the failures. */
async function run(
  page: Page,
  version: string,
  project: string,
  name: string,
  fixtures: readonly Fixture[],
) {
  const errors = await open(page);
  const report: Record<string, Omit<Outcome, 'failures'>> = {};
  const failures: Record<string, string[]> = {};
  const directory = path.join(runRoot, project);
  mkdirSync(directory, { recursive: true });
  for (const fixture of fixtures) {
    // 'curved, two fills' ends at zoom 1.3 again, after the finer meshes of zoom 9 were served.
    const zooms = fixture.recorded === true ? [1.3, 9, 1.3] : [1.3, 3];
    for (const [step, zoom] of zooms.entries()) {
      const key = `${fixture.id} z${zoom}${step === 2 ? ' again' : ''}`;
      const scene = sceneOf(fixture, zoom);
      const result = await render(page, scene);
      const { failures: failed, ...outcome } = check(fixture, {
        width: result.width,
        height: result.height,
        rgba: new Uint8Array(Buffer.from(result.rgbaBase64, 'base64')),
        scale: zoom * result.devicePixelRatio,
        origin: scene.camera.position,
      });
      report[key] = outcome;
      const all = [
        ...failed,
        ...(result.diagnostics.length > 0 ? [`diagnostics ${result.diagnostics.join()}`] : []),
      ];
      if (all.length > 0 && fixture.unlimited !== true) failures[key] = all;
      if (zoom === 1.3 && process.env.V71_SCREENSHOTS === '1')
        await page
          .locator('canvas')
          .screenshot({ path: path.join(directory, `${key.replaceAll(/[ ,.]+/gu, '-')}.png`) });
    }
  }
  writeFileSync(
    path.join(directory, `${name}.json`),
    `${JSON.stringify(
      {
        schema: 'v71-stroke-position/v1',
        browser: { name: project, version },
        report,
        failures,
        errors,
      },
      null,
      2,
    )}\n`,
  );
  expect(errors).toEqual([]);
  expect(failures, JSON.stringify(failures, null, 2)).toEqual({});
}

for (const align of ['inside', 'outside'] as const) {
  test(`V71-A06 ${align} strokes match the region of V71-G1 at 4x`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(600_000);
    await run(page, browser.version(), info.project.name, align, fixturesFor(align));
  });

  test(`V71-A06 ${align} strokes of a document match it through the projector`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(600_000);
    const fixtures = documentFixtures(align).map((fixture) => ({
      ...fixture,
      nodes: sceneNodes(fixture),
    }));
    await run(page, browser.version(), info.project.name, `${align}-projected`, fixtures);
  });
}

test('V86-A06 three strokes of a layer match their regions composited in order', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(600_000);
  const fixtures = strokeListFixtures().map((fixture) => ({
    ...fixture,
    nodes: sceneNodes(fixture),
  }));
  await run(page, browser.version(), info.project.name, 'three-strokes', fixtures);
});

test('V167-A06 strokes with a width for each side match the regions of V167-G1', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(600_000);
  const fixtures = sidedFixtures().map((fixture) => ({ ...fixture, nodes: sceneNodes(fixture) }));
  await run(page, browser.version(), info.project.name, 'sides', fixtures);
});

test('V168-A08 arrowheads match the regions of the contract’s section 4', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(600_000);
  const fixtures = arrowFixtures().map((fixture) => ({ ...fixture, nodes: sceneNodes(fixture) }));
  await run(page, browser.version(), info.project.name, 'arrowheads', fixtures);
});

test('V71-K3c trims created on demand draw the same pixels as trims created with the scene', async ({
  browser,
}) => {
  test.setTimeout(600_000);
  // One page is staged as in a host, the other has every pipeline before its first frame.
  const context = await browser.newContext({ viewport: { width: 800, height: 500 } });
  await context.addInitScript(() => {
    const labels: string[] = [];
    Object.assign(window, { trimLabels: labels });
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the device below
    const create = GPUDevice.prototype.createRenderPipelineAsync;
    GPUDevice.prototype.createRenderPipelineAsync = function (descriptor) {
      if (descriptor.label?.includes('-trim-') === true) labels.push(descriptor.label);
      return create.call(this, descriptor);
    };
  });
  const trims = (page: Page) =>
    page.evaluate(() => (window as unknown as { trimLabels: string[] }).trimLabels.length);
  const staged = await context.newPage();
  const errors = await open(staged, '&hooks=none');
  const eager = await context.newPage();
  errors.push(...(await open(eager)));
  // The four trims of each target set, and the E10 count pass's four.
  expect(await trims(eager)).toBe(12);
  const show = async (page: Page, scene: E39Scene) => {
    await page.bringToFront();
    const codes = await page.evaluate((input) => window.__vectorStudioE39.show(input), scene);
    return { codes, png: await page.locator('canvas').screenshot() };
  };
  for (const align of ['inside', 'outside'] as const) {
    const fixtures = fixturesFor(align);
    const plain = fixtures.find(({ id }) => id === `ellipse ${align}`)!;
    const shadow = fixtures.find(({ id }) => id === `drop shadow ${align}`)!;
    const centred: E39Scene = {
      ...sceneOf(plain, 1.3),
      nodes: plain.nodes.map((node) => {
        if (node.kind !== 'path' || node.style.stroke === null) return node;
        const stroke = { ...node.style.stroke };
        delete (stroke as { align?: Align }).align;
        return { ...node, style: { ...node.style, stroke } };
      }),
    };
    const first = align === 'inside';
    const pictures = new Set<string>();
    for (const [scene, created] of [
      [centred, first ? 0 : 8],
      [sceneOf(plain, 1.3), first ? 4 : 8],
      [sceneOf(shadow, 1.3), 8],
    ] as const) {
      const drawn = await show(staged, scene);
      const expected = await show(eager, scene);
      expect(drawn.codes).toEqual([]);
      expect(expected.codes).toEqual([]);
      expect(await trims(staged)).toBe(created);
      expect(drawn.png.equals(expected.png), `${align}, ${created} trims`).toBe(true);
      pictures.add(drawn.png.toString('base64'));
    }
    // Different scenes, so not an empty canvas on both pages.
    expect(pictures.size).toBe(3);
  }
  expect(errors).toEqual([]);
  await context.close();
});
