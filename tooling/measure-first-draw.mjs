/* global performance, navigator, URL, GPU, GPUAdapter, GPUDevice, GPUCanvasContext, GPUQueue */
import { chromium } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';

import { storeDocument } from './first-draw-documents.mjs';
import { shaderCache } from './shader-cache.mjs';

// V-59: when does the studio canvas first draw, and what does it wait for? Opens the studio of a
// running next-host in a new, temporary browser profile (so no shader cache), records the WebGPU
// calls of the page, then opens it again in the same profile. Prints one JSON line per open; all
// times are ms since the navigation started. Usage:
//   node tooling/measure-first-draw.mjs [--url http://127.0.0.1:4194/] [--channel chrome,msedge]
//     [--runs 3] [--detail] [--document both] [--edit] [--then-empty] [--against <url> [--reopen]]
//     [--browser-args '...']
// Without --channel it runs Playwright's Chromium (or the executable FIRST_DRAW_CHROMIUM names)
// headless on SwiftShader; times then only show the order of the work. `--detail` adds every
// pipeline's label, start and duration. When the browser has closed, one more line says how many
// entries and bytes the profile's WebGPU shader cache holds on disk (V-135, K6).
//   --document  opens a stored document of first-draw-documents.mjs instead of an empty one. It is
//     stored first by a page without WebGPU, so the profile still has no shader.
//   --edit  after the first drawing, adds a shadow to the gradient of the document `plain` and
//     prints `editDrawn`: ms from the click to the drawing with it.
//   --then-empty  opens an empty document last, in the same profile.
//   --against <url>  compares two builds, in new profiles unless --reopen: a warm-up open of each, then `runs`
//     opens of each in turn (A B, B A, ...), and last a line per browser with the medians of
//     `firstDrawn` and their difference, --url minus --against.
//   --reopen  with --against: each profile's page is opened again too, with its own summary line.
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const url = option('url', 'http://127.0.0.1:4194/');
const channels = option('channel', '').split(',');
const runs = Number(option('runs', '1'));
const detail = process.argv.includes('--detail');
const stored = option('document', '');
const edit = process.argv.includes('--edit');
const thenEmpty = process.argv.includes('--then-empty');
const browserArgs = option('browser-args', '').split(' ').filter(Boolean);
const against = option('against', '');
const reopen = process.argv.includes('--reopen');
if (reopen && against === '') throw new Error('--reopen needs --against.');
if (edit && stored !== 'plain') throw new Error('--edit needs --document plain.');
if (against === undefined || against === url || against.startsWith('--')) {
  throw new Error('--against needs the address of another build.');
}
if (against !== '' && (stored !== '' || edit || thenEmpty)) {
  throw new Error('--against opens empty documents alone.');
}

/** `address` with the look fixed (V162-S2), whatever the PC's language and theme are. */
function inEnglish(address) {
  const fixed = new URL(address);
  fixed.searchParams.set('lang', 'en');
  fixed.searchParams.set('theme', 'light');
  return fixed.href;
}

/** Runs in the page before its scripts. */
function instrument() {
  const log = { adapter: [], device: [], configure: [], pipelines: [], modules: 0, submit: null };
  globalThis.__firstDraw = log;
  if (!navigator.gpu) return;
  const wrap = (prototype, name, around) => {
    const original = prototype[name];
    prototype[name] = function (...args) {
      return around(() => original.apply(this, args), args, this);
    };
  };
  const timed = (list, label) => (call, args) => {
    const entry = { label: label(args), start: performance.now(), end: null };
    list.push(entry);
    const result = call();
    const done = () => (entry.end = performance.now());
    result.then(done, done);
    return result;
  };
  wrap(
    GPU.prototype,
    'requestAdapter',
    timed(log.adapter, () => 'adapter'),
  );
  wrap(
    GPUAdapter.prototype,
    'requestDevice',
    timed(log.device, () => 'device'),
  );
  wrap(
    GPUDevice.prototype,
    'createRenderPipelineAsync',
    timed(log.pipelines, ([descriptor]) => descriptor.label ?? ''),
  );
  wrap(GPUDevice.prototype, 'createShaderModule', (call) => {
    log.modules += 1;
    return call();
  });
  wrap(GPUCanvasContext.prototype, 'configure', (call, _args, context) => {
    const { width, height } = context.canvas;
    log.configure.push({ at: performance.now(), width, height });
    return call();
  });
  wrap(GPUQueue.prototype, 'submit', (call, _args, queue) => {
    const result = call();
    if (log.submit === null) {
      log.submit = performance.now();
      queue.onSubmittedWorkDone().then(() => (log.drawn = performance.now()));
    }
    // --edit: the first submission after the click whose pipelines are all there.
    if (log.clicked && !log.edited && log.pipelines.every((p) => p.end !== null)) {
      if (log.pipelines.length > log.beforeClick) {
        log.edited = true;
        queue.onSubmittedWorkDone().then(() => (log.editDrawn = performance.now()));
      }
    }
    return result;
  });
}

/** Stores the document from a page that has no WebGPU, so that nothing is compiled. */
async function store(context) {
  const page = await context.newPage();
  await page.addInitScript(() =>
    Object.defineProperty(Object.getPrototypeOf(navigator), 'gpu', { value: undefined }),
  );
  await page.goto(inEnglish(url));
  await storeDocument(page, stored);
  await page.close();
}

/** Adds a shadow to the gradient shape: ms from the click to the end of its drawing. */
async function addShadow(page) {
  await page.waitForTimeout(500);
  await page.getByText('gradient', { exact: true }).first().click();
  const button = page.getByTestId('effects-add-shadow');
  await button.waitFor();
  await page.waitForTimeout(300);
  const time = await button.evaluate(async (element) => {
    const log = globalThis.__firstDraw;
    log.beforeClick = log.pipelines.length;
    log.clicked = performance.now();
    element.click();
    while (log.editDrawn === undefined) {
      if (performance.now() - log.clicked > 30_000) {
        throw new Error('No pipeline was created for the edit: --edit needs a build with V-135.');
      }
      await new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
    }
    return log.editDrawn - log.clicked;
  });
  // The next open must find the document without it.
  await page.getByTestId('undo').click();
  await page.waitForTimeout(1_500);
  return time;
}

async function open(context, address = url) {
  const page = await context.newPage();
  await page.addInitScript(instrument);
  await page.goto(inEnglish(address));
  await page.waitForFunction(() => globalThis.__firstDraw.drawn !== undefined, undefined, {
    timeout: 120_000,
  });
  // Pipelines that finish after the first draw are counted too.
  await page.waitForFunction(() => globalThis.__firstDraw.pipelines.every((p) => p.end !== null));
  if (stored !== '') {
    // A set made ahead (V135-K7) is asked for after the others.
    await page.waitForTimeout(500);
    await page.waitForFunction(() => globalThis.__firstDraw.pipelines.every((p) => p.end !== null));
  }
  const editDrawn = edit && address === url ? await addShadow(page) : undefined;
  const log = await page.evaluate(() => globalThis.__firstDraw);
  await page.close();
  const { pipelines } = log;
  const round = (value) => Math.round(value);
  return {
    adapter: log.adapter.map((e) => [round(e.start), round(e.end)]),
    device: log.device.map((e) => [round(e.start), round(e.end)]),
    configure: log.configure.map((e) => ({ ...e, at: round(e.at) })),
    modules: log.modules,
    pipelines: pipelines.length,
    pipelineStart: round(Math.min(...pipelines.map((p) => p.start))),
    pipelineEnd: round(Math.max(...pipelines.map((p) => p.end))),
    pipelineSum: round(pipelines.reduce((sum, p) => sum + p.end - p.start, 0)),
    firstSubmit: round(log.submit),
    firstDrawn: round(log.drawn),
    ...(editDrawn === undefined ? {} : { editDrawn: round(editDrawn) }),
    ...(detail
      ? { list: pipelines.map((p) => [p.label, round(p.start), round(p.end - p.start)]) }
      : {}),
  };
}

/** Opens `address` in a new profile, once per state, and prints a line for each and the cache's. */
async function visit(channel, run, address, states, more = {}) {
  const about = { browser: channel || 'swiftshader', run, ...more };
  const profile = mkdtempSync(path.join(tmpdir(), 'first-draw-'));
  const context = await chromium.launchPersistentContext(profile, {
    ...(channel === ''
      ? {
          ...(process.env.FIRST_DRAW_CHROMIUM === undefined
            ? { channel: 'chromium' }
            : { executablePath: process.env.FIRST_DRAW_CHROMIUM }),
          headless: true,
          args: [
            '--enable-unsafe-webgpu',
            '--use-vulkan=swiftshader',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--enable-features=Vulkan',
            ...browserArgs,
          ],
        }
      : { channel, headless: false, args: browserArgs }),
    viewport: { width: 1280, height: 900 },
  });
  try {
    if (stored !== '') await store(context);
    const results = [];
    // `persist=0` neither reads nor stores a file.
    const empty = new URL(address);
    empty.searchParams.set('persist', '0');
    for (const profileState of states) {
      const result = await open(context, profileState === 'then empty' ? empty.href : address);
      results.push(result);
      console.log(
        JSON.stringify({
          ...about,
          ...(stored === '' ? {} : { document: stored }),
          profileState,
          ...result,
        }),
      );
      await setTimeout(500);
    }
    return results;
  } finally {
    await context.close();
    const cache = shaderCache(profile);
    console.log(JSON.stringify({ ...about, cache }));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

for (const channel of channels) {
  if (against === '') {
    const states = ['new', 'reopened', ...(thenEmpty ? ['then empty'] : [])];
    for (let run = 1; run <= runs; run += 1) await visit(channel, run, url, states);
    continue;
  }
  const states = ['new', ...(reopen ? ['reopened'] : [])];
  const drawn = states.map(() => ({ [url]: [], [against]: [] }));
  // Run 0 is the warm-up.
  for (let run = 0; run <= runs; run += 1) {
    for (const address of run % 2 === 0 ? [url, against] : [against, url]) {
      const results = await visit(channel, run, address, states, { url: address });
      if (run > 0) results.forEach((result, at) => drawn[at][address].push(result.firstDrawn));
    }
  }
  for (const [at, profileState] of states.entries()) {
    const [a, b] = [median(drawn[at][url]), median(drawn[at][against])];
    const browser = channel || 'swiftshader';
    console.log(
      JSON.stringify({ browser, runs, profileState, url: a, against: b, difference: a - b }),
    );
  }
}
