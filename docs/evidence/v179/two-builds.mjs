// V-179 contract, V179-A11: this build and an earlier one on one browser profile and one origin.
// Both checkouts need `pnpm build`. From the repository root:
//   node docs/evidence/v179/two-builds.mjs <checkout of this build> <checkout of the earlier one>
// PLAYWRIGHT_CHROMIUM names a browser; without it Playwright's own runs. The profile is a new
// folder under the system's temporary folder and is deleted at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [now, earlier] = process.argv.slice(2).map((each) => path.resolve(each));
assert.ok(now && earlier, 'two checkouts');
const PORTS = { now: 4291, earlier: 4292 };
const PORT = 4290;
const URL_ = `http://127.0.0.1:${PORT}/?test=1&layout=studio&persist=1`;
const PINK = [224, 33, 138];

const wait = (ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms));
function serve(checkout, port) {
  const host = path.join(checkout, 'apps/next-host');
  return spawn(
    process.execPath,
    [
      path.join(host, 'node_modules/next/dist/bin/next'),
      'start',
      '-H',
      '127.0.0.1',
      '-p',
      `${port}`,
    ],
    { cwd: host, stdio: 'ignore' },
  );
}
async function answers(port) {
  for (let tries = 0; tries < 150; tries += 1) {
    try {
      if ((await globalThis.fetch(`http://127.0.0.1:${port}/`)).ok) return;
    } catch {
      // Not up yet.
    }
    await wait(200);
  }
  throw new Error(`nothing answers on ${port}`);
}

// One origin, whose build is switched as a relaunch of the editor does.
let served = 'now';
const proxy = http.createServer((request, response) => {
  const { method, url, headers } = request;
  const onward = http.request(
    { host: '127.0.0.1', port: PORTS[served], method, path: url, headers },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, {
        ...answer.headers,
        'cache-control': 'no-store',
      });
      answer.pipe(response);
    },
  );
  onward.on('error', () => response.destroy());
  request.pipe(onward);
});

const persist = (page) => page.getByTestId('studio-persist');
const current = (page) => page.getByTestId('files').locator('.vs-file-name');
const dialog = (page) => page.getByRole('dialog', { name: 'Files in this browser' });
const row = (page, name) =>
  dialog(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Rename ${name}`, exact: true }) });
const state = (page, wanted) =>
  page.waitForFunction(
    (each) =>
      globalThis.document.querySelector('[data-testid="studio-persist"]')?.dataset.persist === each,
    wanted,
  );
const flush = (page) => page.evaluate(() => globalThis.__p5Host.persistence.flush());
const execute = (page, command) =>
  page.evaluate((each) => {
    const result = globalThis.__p5Host.editor.execute(each);
    if (!result.ok) throw new Error(`${result.code} at ${result.path}`);
    return result.ids;
  }, command);
const rectangle = (page, x = 100) =>
  execute(page, { type: 'createRectangle', frame: { x, y: 100, width: 40, height: 30 } });
const place = (page) =>
  page.evaluate(async ([r, g, b]) => {
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    context.fillStyle = `rgb(${r} ${g} ${b})`;
    context.fillRect(0, 0, 64, 32);
    const data = canvas.toDataURL('image/png').split(',')[1];
    const bytes = Uint8Array.from(globalThis.atob(data), (char) => char.charCodeAt(0));
    const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
    const key = [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const asset = { key, mimeType: 'image/png', width: 64, height: 32, data };
    const result = globalThis.__p5Host.editor.execute({
      type: 'insertImages',
      assets: [asset],
      at: { x: 20, y: 20 },
    });
    if (!result.ok) throw new Error(result.code);
    return key;
  }, PINK);
/** The colour of the picture with this key in the document on screen, decoded by the browser. */
const colour = (page, key) =>
  page.evaluate(async (hash) => {
    const { images = {} } = globalThis.__p5Host.editor.getSnapshot().document;
    const image = new globalThis.Image();
    image.src = `data:image/png;base64,${images[hash].data}`;
    await image.decode();
    const canvas = globalThis.document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(5, 5, 1, 1).data].slice(0, 3);
  }, key);
/** All that is stored, as [key, value] with the key as JSON. */
const dump = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opening = globalThis.indexedDB.open('vector-studio-next-host');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const entries = opening.result.transaction('envelopes').objectStore('envelopes');
          const keys = entries.getAllKeys();
          const values = entries.getAll();
          values.onsuccess = () => {
            opening.result.close();
            resolve(keys.result.map((key, index) => [JSON.stringify(key), values.result[index]]));
          };
        };
      }),
  );
const ofFile = (stored, file) =>
  stored.filter(([key]) => key === JSON.stringify(file) || key.startsWith(`["image","${file}"`));
const version = ([, text]) => JSON.parse(text).envelopeVersion;
const buttons = (page) => persist(page).getByRole('button').allTextContents();

const done = [];
const step = (what) => {
  done.push(what);
  console.log(`PASS ${what}`);
};

const servers = [serve(now, PORTS.now), serve(earlier, PORTS.earlier)];
const profile = await mkdtemp(path.join(tmpdir(), 'v179-two-builds-'));
let context;
try {
  await Promise.all([answers(PORTS.now), answers(PORTS.earlier)]);
  await new Promise((resolve) => proxy.listen(PORT, '127.0.0.1', resolve));
  const launch = async () => {
    context = await chromium.launchPersistentContext(profile, {
      headless: true,
      viewport: { width: 1280, height: 900 },
      ...(process.env.PLAYWRIGHT_CHROMIUM === undefined
        ? {}
        : { executablePath: process.env.PLAYWRIGHT_CHROMIUM }),
    });
    context.setDefaultTimeout(20_000);
  };
  const opened = async (wanted) => {
    const page = await context.newPage();
    await page.goto(URL_);
    await state(page, wanted);
    return page;
  };
  const relaunch = async (build) => {
    await context.close();
    served = build;
    await launch();
  };

  await launch();
  let page = await opened('empty');
  const key = await place(page);
  await state(page, 'saved');
  await flush(page);
  await page.getByTestId('new-file').click();
  await page.waitForFunction(
    () =>
      globalThis.document.querySelector('[data-testid="files"] .vs-file-name')?.textContent ===
      'Untitled 2',
  );
  await rectangle(page);
  await flush(page);
  const second = await page.evaluate(() =>
    globalThis.sessionStorage.getItem('vector-studio-next-host:tab-file'),
  );
  const split = ofFile(await dump(page), 'default');
  assert.equal(split.length, 2);
  assert.equal(version(split[0][0] === '"default"' ? split[0] : split[1]), 2);
  assert.equal(version(ofFile(await dump(page), second)[0]), 1);
  step('this build stored "Untitled" with a picture (split) and "Untitled 2" without one (whole)');

  await relaunch('earlier');
  page = await opened('restored');
  assert.equal(await current(page).textContent(), 'Untitled 2');
  await rectangle(page, 200);
  await state(page, 'saved');
  await flush(page);
  assert.equal(
    Object.keys(JSON.parse(ofFile(await dump(page), second)[0][1]).document.nodes).length,
    2,
  );
  step('the earlier build opens and saves "Untitled 2"');

  const sentence =
    '“Untitled” was saved by a newer version of Vector Studio. It cannot be opened here and is kept as it is.';
  await page.getByTestId('files').click();
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await dialog(page).getByText(sentence).waitFor();
  assert.equal(await current(page).textContent(), 'Untitled 2');
  step('it lists "Untitled", does not open it and says that a newer version saved it');
  await row(page, 'Untitled').getByRole('button', { name: 'Delete Untitled' }).click();
  await dialog(page).getByText(sentence).waitFor();
  assert.equal(await dialog(page).getByRole('button', { name: 'Delete', exact: true }).count(), 0);
  assert.deepEqual(ofFile(await dump(page), 'default'), split);
  step('its Delete is refused, and the entry and the picture are what they were');

  await relaunch('now');
  page = await opened('restored');
  await page.getByTestId('files').click();
  await row(page, 'Untitled').locator('.vs-file-open').click();
  await dialog(page).waitFor({ state: 'hidden' });
  assert.equal(await current(page).textContent(), 'Untitled');
  assert.deepEqual(await colour(page, key), PINK);
  assert.deepEqual(ofFile(await dump(page), 'default'), split);
  step('this build opens "Untitled" again with its picture');

  // The way back: `?images=inline`, then the earlier build.
  await page.goto(`${URL_}&images=inline`);
  await state(page, 'saved');
  const whole = ofFile(await dump(page), 'default');
  assert.equal(whole.length, 1);
  assert.equal(version(whole[0]), 1);
  await relaunch('earlier');
  page = await opened('restored');
  assert.equal(await current(page).textContent(), 'Untitled');
  assert.deepEqual(await colour(page, key), PINK);
  step('after ?images=inline the earlier build opens "Untitled" with its picture');

  // The tab left open across a relaunch.
  served = 'now';
  const other = await opened('restored');
  await rectangle(other, 300);
  await flush(other);
  const moved = ofFile(await dump(other), 'default');
  assert.equal(moved.length, 2);
  await rectangle(page, 400);
  await state(page, 'error');
  assert.match(
    await persist(page).textContent(),
    /A newer version of Vector Studio saved this file in another tab\. That copy is kept\./u,
  );
  assert.deepEqual(await buttons(page), []);
  await rectangle(page, 450);
  await flush(page);
  await wait(2500);
  assert.deepEqual(ofFile(await dump(other), 'default'), moved);
  step(
    'a tab of the earlier build left open is refused, offers neither button and changes nothing',
  );
  await rectangle(other, 500);
  await flush(other);
  await other.reload();
  await state(other, 'restored');
  assert.deepEqual(await colour(other, key), PINK);
  step('the tab of this build goes on saving, and opens again with the picture');
  console.log(`${done.length} steps passed`);
} finally {
  await context?.close();
  proxy.close();
  for (const server of servers) server.kill();
  await rm(profile, { recursive: true, force: true });
}
