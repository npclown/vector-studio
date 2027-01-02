// V-179 contract, V179-A13: what an autosave costs the studio page, as an observation of one
// machine and not a performance claim. Run from the repository root against a running
// `next start` of a build, which may be an earlier one for comparison:
//   node docs/evidence/v179/measure-saves.mjs http://127.0.0.1:4290 [--split]
// `--split` also asserts the structural bound of A13, which a build before V-179 does not meet.
// PLAYWRIGHT_CHROMIUM names a browser; without it Playwright's own runs, headless. Every case has
// a browser profile of its own, deleted at the end. It succeeds measure-autosave.mjs.txt.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const origin = process.argv[2];
assert.ok(origin, 'the address of a running studio');
const split = process.argv.includes('--split');
const SAVES = 5;
const PHOTO_BYTES = 3_400_000;
const CASES = [
  { name: '1,000 layers', layers: 1000, photos: 0, korean: false },
  { name: '10,000 layers', layers: 10_000, photos: 0, korean: false },
  { name: '3 photos, Korean text', layers: 10, photos: 3, korean: true },
  { name: '10 photos, no Korean', layers: 10, photos: 10, korean: false },
  { name: '10 photos, Korean text', layers: 10, photos: 10, korean: true },
  { name: '30 photos, Korean text', layers: 10, photos: 30, korean: true },
];

/** Notes the page's long tasks and, for each save, its start, its end and what it put. */
function instrument() {
  const { performance, IDBObjectStore } = globalThis;
  const seen = (globalThis.__saves = { tasks: [], saves: [], now: null });
  new globalThis.PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries()) seen.tasks.push([startTime, duration]);
  }).observe({ type: 'longtask' });
  const { stringify } = JSON;
  JSON.stringify = function (value, ...rest) {
    const start = performance.now();
    const text = stringify.call(this, value, ...rest);
    if (value?.envelopeVersion !== undefined) seen.now = { start, end: null, puts: [] };
    return text;
  };
  const { put } = IDBObjectStore.prototype;
  IDBObjectStore.prototype.put = function (value, key) {
    const save = seen.now;
    if (save !== null) {
      const size = typeof value === 'string' ? value.length : (value?.data?.length ?? 0);
      save.puts.push([typeof key === 'string' ? 'text' : key[0], size]);
      if (typeof key === 'string') {
        this.transaction.addEventListener('complete', () => {
          save.end = performance.now();
          seen.saves.push(save);
        });
      }
    }
    return put.call(this, value, key);
  };
}

/** Builds the document of a case with commands. */
async function build({ layers, photos, korean, bytes }) {
  const { document, crypto } = globalThis;
  const { editor } = globalThis.__p5Host;
  const run = (command) => {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path}`);
    return result.ids;
  };
  if (photos > 0) {
    // One noisy 12 MP JPEG, made `bytes` long; a last byte of its own makes each photo another.
    const noise = Object.assign(document.createElement('canvas'), { width: 1000, height: 750 });
    const small = noise.getContext('2d');
    const pixels = small.createImageData(1000, 750);
    for (let at = 0; at < pixels.data.length; at += 65_536) {
      crypto.getRandomValues(pixels.data.subarray(at, at + 65_536));
    }
    for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = 255;
    small.putImageData(pixels, 0, 0);
    const large = Object.assign(document.createElement('canvas'), { width: 4000, height: 3000 });
    large.getContext('2d').drawImage(noise, 0, 0, 4000, 3000);
    const encode = (quality) =>
      new Promise((resolve) => large.toBlob(resolve, 'image/jpeg', quality));
    let blob = null;
    for (const quality of [0.9, 0.8, 0.6, 0.4, 0.2, 0.05]) {
      blob = await encode(quality);
      if (blob.size < bytes) break;
    }
    const photo = new Uint8Array(bytes);
    photo.set(new Uint8Array(await blob.arrayBuffer()).subarray(0, bytes));
    for (let index = 0; index < photos; index += 1) {
      photo[bytes - 1] = index;
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', photo));
      const data = await new Promise((resolve) => {
        const reader = new globalThis.FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(new globalThis.Blob([photo]));
      });
      const key = [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const asset = { key, mimeType: 'image/jpeg', width: 4000, height: 3000, data };
      run({ type: 'insertImages', assets: [asset], at: { x: 0, y: 0 } });
    }
  }
  if (korean) {
    const color = { r: 0, g: 0, b: 0, a: 1 };
    const text = { text: '안녕하세요 제목', family: 'sans-serif', size: 16, weight: 400, color };
    run({ type: 'createText', frame: { x: 0, y: -100, width: 200, height: 40 }, runs: [text] });
  }
  const frame = (index) => ({
    x: (index % 100) * 12,
    y: Math.floor(index / 100) * 12,
    width: 10,
    height: 10,
  });
  const first = Math.min(layers, 1000);
  const ids = Array.from({ length: first }, (_, index) =>
    run({ type: 'createRectangle', frame: frame(index) }),
  ).flat();
  if (layers > first) {
    // The rest by a load, which is far quicker than single commands.
    const copy = globalThis.structuredClone(editor.getSnapshot().document);
    for (let index = first; index < layers; index += 1) {
      const id = `measured-${index}`;
      copy.nodes[id] = { ...copy.nodes[ids[index % first]], id, frame: frame(index) };
      copy.pages[0].children.push(id);
    }
    run({ type: 'loadDocument', document: copy });
  }
}

/** The save that `act` leads to, with how long the page was blocked around it, in ms. */
async function save(page, act) {
  const count = await page.evaluate(() => globalThis.__saves.saves.length);
  await act();
  await page.waitForFunction((was) => globalThis.__saves.saves.length > was, count, {
    timeout: 30_000,
  });
  // The long tasks of its end are reported a moment later.
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const { saves, tasks } = globalThis.__saves;
    const { start, end, puts } = saves.at(-1);
    const near = tasks.filter(([at, length]) => at + length >= start - 1 && at <= end + 50);
    return { blocked: near.reduce((sum, [, length]) => sum + length, 0), total: end - start, puts };
  });
}
const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
const mib = (length) => (length / 2 ** 20).toFixed(3);

console.log('| Document | Page blocked per save | Start to stored | Text put, of the whole text |');
console.log('| --- | --- | --- | --- |');
for (const each of CASES) {
  const profile = await mkdtemp(path.join(tmpdir(), 'v179-measure-'));
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    viewport: { width: 1280, height: 900 },
    ...(process.env.PLAYWRIGHT_CHROMIUM === undefined
      ? {}
      : { executablePath: process.env.PLAYWRIGHT_CHROMIUM }),
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.addInitScript(instrument);
    await page.goto(`${origin}/?test=1&layout=studio&persist=1`);
    await page.locator('[data-testid="studio-persist"][data-persist="empty"]').waitFor();
    // The saves made while the document is built, which put the photos, are not measured.
    await page.evaluate(build, { ...each, bytes: PHOTO_BYTES });
    await page.waitForTimeout(600);
    await page.evaluate(() => globalThis.__p5Host.persistence.flush());
    await page.waitForTimeout(1000);
    const saves = [];
    for (let index = 0; index < SAVES; index += 1) {
      const edit = () =>
        page.evaluate((x) => {
          globalThis.__p5Host.editor.execute({
            type: 'createRectangle',
            frame: { x, y: -50, width: 10, height: 10 },
          });
        }, index * 12);
      saves.push(await save(page, edit));
    }
    const whole = await page.evaluate(() => {
      const { document } = globalThis.__p5Host.editor.getSnapshot();
      return JSON.stringify({ document }, null, 2).length;
    });
    const text = saves.at(-1).puts.at(-1)[1];
    const blocked = median(saves.map((one) => one.blocked));
    console.log(
      `| ${each.name} | ${blocked < 50 ? 'under 50 ms' : `${Math.round(blocked)} ms`} | ` +
        `${Math.round(median(saves.map(({ total }) => total)))} ms | ${mib(text)} of ${mib(whole)} Mi chars |`,
    );
    if (split && each.name === '10 photos, Korean text') {
      for (const { puts } of saves) {
        assert.equal(puts.length, 1);
        assert.ok(puts[0][1] < whole / 100, 'the text put is under 1% of the whole text');
      }
      console.error('A13: each save after the first put one value, under 1% of the whole text');
    }
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
}
