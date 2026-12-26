/* global performance, navigator, GPU, GPUAdapter, GPUDevice, GPUCanvasContext, GPUQueue */
import { chromium } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';

// V-59: when does the studio canvas first draw, and what does it wait for? Opens the studio of a
// running next-host in a new, temporary browser profile (so no shader cache), records the WebGPU
// calls of the page, then opens it again in the same profile. Prints one JSON line per open; all
// times are ms since the navigation started. Usage:
//   node tooling/measure-first-draw.mjs [--url http://127.0.0.1:4194/] [--channel chrome,msedge]
//     [--runs 3] [--detail] [--cache-kb 65536] [--browser-args '...']
// Without --channel it runs Playwright's Chromium (or the executable FIRST_DRAW_CHROMIUM names)
// headless on SwiftShader; times then only show the order of the work. `--detail` adds every pipeline's label, start and duration.
// `--cache-kb` sets the size of the browser's shader caches (6 MiB a site by default) and prints, on a
// line of its own, how many entries and bytes the profile's WebGPU shader cache held on disk when the browser closed.
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const url = option('url', 'http://127.0.0.1:4194/');
const channels = option('channel', '').split(',');
const runs = Number(option('runs', '1'));
const detail = process.argv.includes('--detail');
const cacheKb = option('cache-kb', '');
const cacheArgs = [
  ...(cacheKb === '' ? [] : [`--gpu-disk-cache-size-kb=${cacheKb}`]),
  ...option('browser-args', '').split(' ').filter(Boolean),
];

/**
 * The entries of the profile's WebGPU shader cache and their bytes, from the header of its index
 * (Chromium's `IndexHeader`, net/disk_cache/blockfile/disk_format.h), or null without one.
 */
function shaderCache(profile) {
  const file = path.join(profile, 'Default', 'DawnWebGPUCache', 'index');
  if (!existsSync(file)) return null;
  const header = readFileSync(file);
  if (header.readUInt32LE(0) !== 0xc103cac3) return null;
  return { entries: header.readInt32LE(8), bytes: Number(header.readBigInt64LE(48)) };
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
    return result;
  });
}

async function open(context) {
  const page = await context.newPage();
  await page.addInitScript(instrument);
  await page.goto(url);
  await page.waitForFunction(() => globalThis.__firstDraw.drawn !== undefined, undefined, {
    timeout: 120_000,
  });
  // Pipelines that finish after the first draw are counted too.
  await page.waitForFunction(() => globalThis.__firstDraw.pipelines.every((p) => p.end !== null));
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
    ...(detail
      ? { list: pipelines.map((p) => [p.label, round(p.start), round(p.end - p.start)]) }
      : {}),
  };
}

for (const channel of channels) {
  for (let run = 1; run <= runs; run += 1) {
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
              ...cacheArgs,
            ],
          }
        : { channel, headless: false, args: cacheArgs }),
      viewport: { width: 1280, height: 900 },
    });
    try {
      for (const profileState of ['new', 'reopened']) {
        const result = await open(context);
        console.log(
          JSON.stringify({ browser: channel || 'swiftshader', run, profileState, ...result }),
        );
        await setTimeout(500);
      }
    } finally {
      await context.close();
      if (cacheKb !== '') {
        const cache = shaderCache(profile);
        console.log(JSON.stringify({ browser: channel || 'swiftshader', run, cacheKb, cache }));
      }
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
