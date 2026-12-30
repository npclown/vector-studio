import { writeFileSync } from 'node:fs';
import type { Command, Editor } from '@vector-studio/editor-core';
import { test } from '@playwright/test';
import { openStudio } from '../v30-export/support.js';

// V170-A09b (docs/plans/viz-v170-corner-smoothing-rounded-polygons-contract.md): an observation without
// a threshold, FUNCTIONAL only: the time to the first frame and of the steps of a pan with 1,000
// plain rounded and with 1,000 smoothed rectangles. Runs when V170_OBSERVATIONS names a file.

type Hooks = Readonly<{
  __p5Host: Readonly<{ editor: Editor }>;
  __nextHostRenderer?: Readonly<{ capture: () => Promise<unknown> }>;
}>;
const STEPS = 30;
const REPEATS = 3;

test('V170-A09b first frame and pan of 1,000 rectangles', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const times: Record<string, { firstFrameMs: number; panStepMs: number[] }[]> = {};
  for (let repeat = 0; repeat < REPEATS; repeat += 1) {
    for (const [name, smoothing] of [
      ['plain', 0],
      ['smoothed', 0.6],
    ] as const) {
      await openStudio(page);
      await page.waitForFunction(
        () => (window as unknown as Hooks).__nextHostRenderer !== undefined,
        undefined,
        { timeout: 60_000 },
      );
      const taken = await page.evaluate(
        async ({ smoothing: value, steps }) => {
          const { __p5Host, __nextHostRenderer } = window as unknown as Required<Hooks>;
          const { editor } = __p5Host;
          const run = (command: Command) => {
            const result = editor.execute(command);
            if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
          };
          // One rectangle first, so that neither side waits for the pipelines of its kind.
          const rectangle = (x: number, y: number) =>
            ({
              type: 'createRectangle',
              frame: { x, y, width: 18, height: 14 },
              fill: { r: 0.1, g: 0.7, b: 0.6, a: 1 },
              stroke: null,
              cornerRadii: [4, 4, 4, 4],
              cornerSmoothing: value,
            }) as const;
          const pan = (x: number) =>
            run({ type: 'setViewport', camera: { position: { x, y: 0 }, zoom: 1 } });
          run(rectangle(0, 0));
          pan(0);
          // The first capture is refused until the renderer is ready.
          for (let ready = false; !ready;) {
            ready = await __nextHostRenderer.capture().then(
              () => true,
              () => new Promise<false>((done) => setTimeout(() => done(false), 100)),
            );
          }
          const { document, activePage } = editor.getSnapshot();
          const [id] = Object.keys(document.nodes);
          const nodes: Record<string, object> = {};
          for (let i = 0; i < 1000; i += 1) {
            const frame = { x: (i % 40) * 20, y: Math.floor(i / 40) * 16, width: 18, height: 14 };
            nodes[`r${i}`] = { ...document.nodes[id!], id: `r${i}`, frame };
          }
          const pages = document.pages.map((held) =>
            held.id === activePage ? { ...held, children: Object.keys(nodes) } : held,
          );
          const start = performance.now();
          run({ type: 'loadDocument', document: { ...document, pages, nodes } });
          await __nextHostRenderer.capture();
          const firstFrameMs = performance.now() - start;
          const panStepMs: number[] = [];
          for (let step = 1; step <= steps; step += 1) {
            const from = performance.now();
            pan(-step * 3.5);
            await __nextHostRenderer.capture();
            panStepMs.push(performance.now() - from);
          }
          return { firstFrameMs, panStepMs };
        },
        { smoothing, steps: STEPS },
      );
      (times[name] ??= []).push(taken);
    }
  }
  const middle = (values: readonly number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const round = (value: number) => Math.round(value * 10) / 10;
  const summary = Object.fromEntries(
    Object.entries(times).map(([name, runs]) => [
      name,
      {
        firstFrameMs: runs.map((run) => round(run.firstFrameMs)),
        medianPanStepMs: runs.map((run) => round(middle(run.panStepMs))),
        slowestPanStepMs: runs.map((run) => round(Math.max(...run.panStepMs))),
      },
    ]),
  );
  const observations = {
    item: 'V170-A09b',
    kind: 'FUNCTIONAL',
    note: 'An observation without a threshold. Times end when a capture of the frame resolves, so they hold its readback too.',
    scene: '1,000 rectangles of 18 x 14 with radius 4 at 100 %, plain or with a smoothing of 0.6',
    browser: `Chromium ${browser.version()}, ${test.info().project.name}`,
    panSteps: STEPS,
    results: summary,
  };
  writeFileSync(process.env.V170_OBSERVATIONS!, `${JSON.stringify(observations, null, 2)}\n`);
  console.log(JSON.stringify(summary));
});
