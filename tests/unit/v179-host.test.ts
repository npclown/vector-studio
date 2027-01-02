import {
  isSplitEnvelopeText,
  parseEnvelope,
  serializeEnvelope,
  type DocumentV8,
} from '@vector-studio/model';
import type { Editor } from '@vector-studio/editor-core';
import { openDocumentStore } from '@vector-studio/persistence-idb';
import { afterEach, describe, expect, it } from 'vitest';
import { makeAsset } from '../support/v32-images.js';
import {
  abortPut,
  browser,
  DB,
  disposeAll,
  draw,
  filesOf,
  host,
  idle,
  ok,
  shown,
  textOf,
  versionNamed,
  versionsOf,
  type Browser,
  type Tab,
} from '../support/v158-browser.js';

// V-179 U2 (docs/plans/viz-v179-stored-images-contract.md, section 5): the page's persistence
// session and its stored files with the images of a file kept apart, over fake-indexeddb.

afterEach(disposeAll);

const A = makeAsset(1);
const B = makeAsset(2);

const place = (editor: Editor, asset = A): string =>
  ok(editor, { type: 'insertImages', assets: [asset], at: { x: 0, y: 0 } })[0]!;
const remove = (editor: Editor, id: string) => ok(editor, { type: 'deleteNodes', ids: [id] });
const tableOf = (document: DocumentV8): string[] => Object.keys(document.images ?? {}).sort();

/** The hashes stored for a file. */
const imagesOf = (dump: Map<string, unknown>, file = 'default'): string[] =>
  [...dump.keys()]
    .map((key) => JSON.parse(key) as unknown)
    .filter((key): key is string[] => Array.isArray(key) && key[0] === 'image' && key[1] === file)
    .map((key) => key[2]!)
    .sort();

/** V179-S4 for every file, and that each can be read; answers the files' documents. */
async function checkStored(page: Browser): Promise<Map<string, DocumentV8>> {
  const dump = await page.dump();
  const documents = new Map<string, DocumentV8>();
  const files = new Set<string>();
  for (const [raw, value] of dump) {
    const key = JSON.parse(raw) as unknown;
    if (typeof key !== 'string') {
      files.add((key as string[])[1]!);
      continue;
    }
    const text = value as string;
    const listed = isSplitEnvelopeText(text)
      ? (JSON.parse(text) as { images: string[] }).images
      : [];
    expect(imagesOf(dump, key), key).toEqual(listed);
    const opened = await openDocumentStore({
      indexedDB: page.factory,
      databaseName: DB,
      key,
    });
    if (!opened.ok) throw new Error(opened.code);
    const read = await opened.store.read();
    opened.store.close();
    if (!read.ok || read.envelope === null) throw new Error(`${key}: ${JSON.stringify(read)}`);
    documents.set(key, read.envelope.document);
  }
  for (const file of files) if (!documents.has(file)) expect(imagesOf(dump, file)).toEqual([]);
  return documents;
}

const split = async (page: Browser, file = 'default') =>
  isSplitEnvelopeText((await page.get(file)) as string);

/** A browser with "Untitled" stored with the image A, in the whole form when `inline`. */
async function stored(inline = false) {
  const page = browser();
  const tab = await page.tab({ splitImages: !inline });
  const id = place(tab.editor);
  await tab.files.flush();
  tab.files.dispose();
  return { page, id };
}

/** A tab that has opened the file of `stored`. */
const reopened = (page: Browser, from?: Tab, splitImages = true) =>
  page.tab({ splitImages, ...(from === undefined ? {} : { session: from.session }) });

describe('V179-H1 the studio keeps images apart', () => {
  it('in the file on screen, a new file, and the one page of the M8 layout', async () => {
    const page = browser();
    const one = await page.tab();
    place(one.editor);
    await one.files.flush();
    expect(await split(page)).toBe(true);
    expect(await one.files.openText(textOf(one.editor), 'Copy.vstudio.json')).toEqual({ ok: true });
    await one.files.flush();
    const files = await filesOf(one);
    expect(files).toHaveLength(2);
    for (const { key } of files) {
      expect(await split(page, key)).toBe(true);
      expect(imagesOf(await page.dump(), key)).toEqual([A.key]);
    }
    await checkStored(page);

    const other = browser();
    const plain = await other.plain();
    place(plain.editor);
    await plain.session.flush();
    expect(await split(other)).toBe(true);
  });

  it('leaves the whole form of a file without images, and the saved file, as they are', async () => {
    const page = browser();
    const { editor, files } = await page.tab();
    draw(editor);
    await files.flush();
    expect(await page.get('default')).toBe(textOf(editor));
    place(editor);
    await files.flush();
    const text = textOf(editor);
    expect(parseEnvelope(text).ok).toBe(true);
    const again = await reopened(page);
    expect(textOf(again.editor)).toBe(text);
    expect(text).toBe(serializeEnvelope(host.persistenceEnvelope(again.editor)));
  });

  it('moves a whole entry at its next save, not when it is opened (S6)', async () => {
    const { page } = await stored(true);
    const before = await page.dump();
    expect(before.size).toBe(1);
    const { editor, files, timers } = await reopened(page);
    expect(files.status().state).toBe('restored');
    await timers.run();
    await files.flush();
    expect(await page.dump()).toEqual(before);
    draw(editor);
    await files.flush();
    expect(await split(page)).toBe(true);
    expect((await checkStored(page)).get('default')).toEqual(shown(editor));
  });
});

describe('V179-H2 no picture is lost', () => {
  it('over undo and redo, each saved', async () => {
    const page = browser();
    const { editor, files } = await page.tab();
    const id = place(editor);
    await files.flush();
    remove(editor, id);
    await files.flush();
    expect(imagesOf(await page.dump())).toEqual([]);
    for (const [type, images] of [
      ['undo', [A.key]],
      ['redo', []],
      ['undo', [A.key]],
    ] as const) {
      ok(editor, { type });
      await files.flush();
      expect(imagesOf(await page.dump())).toEqual(images);
      expect((await checkStored(page)).get('default')).toEqual(shown(editor));
    }
  });

  it('by a delete of the file and its Undo, in one piece each', async () => {
    const { page } = await stored();
    const tab = await reopened(page);
    const before = await page.dump();
    expect(await tab.files.create()).toEqual({ ok: true });
    await tab.files.flush();
    const asked = await tab.files.askRemoval('default');
    if (!asked.ok) throw new Error(asked.code);
    const removed = await asked.confirm();
    if (!removed.ok || removed.undo === null) throw new Error('not removed');
    expect(imagesOf(await page.dump())).toEqual([]);
    expect(await page.get('default')).toBeUndefined();
    // A failed Undo stores nothing and can be run again.
    const restorePut = abortPut('QuotaExceededError', 1);
    expect((await removed.undo()).ok).toBe(false);
    restorePut();
    expect(imagesOf(await page.dump())).toEqual([]);
    expect(await removed.undo()).toEqual({ ok: true });
    const after = await page.dump();
    for (const [key, value] of before) expect(after.get(key)).toEqual(value);
    expect(await tab.files.open('default')).toEqual({ ok: true });
    expect(tableOf(shown(tab.editor))).toEqual([A.key]);
  });

  it('by "Save this version" after the other tab removed the image', async () => {
    const { page, id } = await stored();
    const [one, two] = [await reopened(page), await reopened(page)];
    remove(one.editor, id);
    await one.files.flush();
    expect(imagesOf(await page.dump())).toEqual([]);
    draw(two.editor);
    await two.files.flush();
    expect(two.files.status()).toMatchObject({ code: 'persistence.conflict' });
    expect(host.offersOverwrite(two.files.status())).toBe(true);
    expect(imagesOf(await page.dump())).toEqual([]);
    await two.files.overwrite();
    expect(two.files.status().state).toBe('saved');
    expect((await checkStored(page)).get('default')).toEqual(shown(two.editor));
    expect(imagesOf(await page.dump())).toEqual([A.key]);
  });

  it('by a version restored or opened as a new file', async () => {
    const page = browser();
    const tab = await page.tab();
    const { editor, files } = tab;
    const id = place(editor);
    expect(await files.versions.add('With A')).toEqual({ ok: true });
    const text = (await page.dump()).get(
      JSON.stringify(['version', 'default', 'text', (await versionNamed(tab, 'With A')).id]),
    );
    expect(text).toBe(textOf(editor));
    remove(editor, id);
    place(editor, B);
    await files.flush();
    expect(imagesOf(await page.dump())).toEqual([B.key]);
    expect(await files.versions.restore(await versionNamed(tab, 'With A'))).toEqual({ ok: true });
    await files.flush();
    expect(imagesOf(await page.dump())).toEqual([A.key]);
    const kept = (await versionsOf(tab)).find(({ automatic }) => automatic)!;
    expect(await files.versions.open(kept)).toEqual({ ok: true });
    await files.flush();
    const { key } = (await filesOf(tab)).find(({ current }) => current)!;
    expect(key).not.toBe('default');
    expect(imagesOf(await page.dump(), key)).toEqual([B.key]);
    expect(imagesOf(await page.dump())).toEqual([A.key]);
    await checkStored(page);
  });

  it('by a discard of a damaged file with versions, for the same picture', async () => {
    const page = browser();
    const first = await page.tab();
    place(first.editor);
    expect(await first.files.versions.add('Kept')).toEqual({ ok: true });
    await first.files.flush();
    first.files.dispose();
    await page.put(['image', 'default', A.key], { mimeType: 'image/png' });
    const { editor, files } = await reopened(page);
    expect(files.status()).toMatchObject({ stage: 'restore', code: 'document.invalid-field' });
    place(editor);
    await files.discard();
    expect(files.status().state).toBe('saved');
    expect((await checkStored(page)).get('default')).toEqual(shown(editor));
  });
});

describe('V179-H3 the way back', () => {
  it('is not taken without the parameter: a split file opens and is not written', async () => {
    const { page } = await stored();
    const before = await page.dump();
    const tab = await reopened(page);
    expect(tab.files.status()).toEqual({ state: 'restored' });
    expect(tab.files.unsaved()).toBe(false);
    await tab.timers.run();
    expect(tab.files.status()).toEqual({ state: 'restored' });
    expect(await page.dump()).toEqual(before);
  });

  it('reads the query', () => {
    expect(host.inlineImages('?images=inline')).toBe(true);
    expect(host.inlineImages('?images=1')).toBe(false);
    expect(host.inlineImages('')).toBe(false);
  });

  it('stores a split file whole when it is opened, on both paths, and says so only then', async () => {
    const { page } = await stored();
    const plain = await page.plain({ splitImages: false });
    expect(plain.session.status()).toEqual({ state: 'restoring' });
    expect(plain.session.unsaved()).toBe(true);
    expect(await split(page)).toBe(true);
    plain.session.dispose();

    const tab = await reopened(page, undefined, false);
    expect(tab.files.status()).toEqual({ state: 'restoring' });
    expect(tab.files.unsaved()).toBe(true);
    await tab.timers.run();
    expect(tab.files.status()).toEqual({ state: 'saved', count: 1 });
    expect(tab.files.unsaved()).toBe(false);
    expect(await page.get('default')).toBe(textOf(tab.editor));
    expect(imagesOf(await page.dump())).toEqual([]);

    // A file opened from the Files dialog.
    const other = await reopened(page, undefined, true);
    draw(other.editor);
    await other.files.flush();
    expect(await split(page)).toBe(true);
    other.files.dispose();
    expect(await tab.files.create()).toEqual({ ok: true });
    expect(await tab.files.open('default')).toEqual({ ok: true });
    expect(tab.files.status()).toEqual({ state: 'restoring' });
    expect(tab.files.unsaved()).toBe(true);
    await tab.files.flush();
    expect(tab.files.unsaved()).toBe(false);
    expect(await split(page)).toBe(false);
    await checkStored(page);
  });

  it('leaves the view of the file as it was', async () => {
    const { page } = await stored();
    const first = await reopened(page);
    const camera = { position: { x: 40, y: 50 }, zoom: 2 };
    ok(first.editor, { type: 'setViewport', camera });
    const [second] = ok(first.editor, { type: 'addPage', name: 'Two' });
    ok(first.editor, { type: 'setActivePage', id: second! });
    await first.files.flush();
    first.files.dispose();
    const tab = await reopened(page, undefined, false);
    expect(tab.files.status()).toEqual({ state: 'restoring' });
    expect(tab.editor.getSnapshot()).toMatchObject({ viewport: camera, activePage: second });
    await tab.files.flush();
    tab.files.dispose();
    const again = await reopened(page);
    expect(again.editor.getSnapshot()).toMatchObject({ viewport: camera, activePage: second });
  });

  it('does not write a whole file again', async () => {
    const { page } = await stored(true);
    const before = await page.dump();
    const tab = await reopened(page, undefined, false);
    expect(tab.files.status()).toEqual({ state: 'restored' });
    expect(tab.files.unsaved()).toBe(false);
    await tab.timers.run();
    await tab.files.flush();
    expect(tab.files.status()).toEqual({ state: 'restored' });
    expect(await page.dump()).toEqual(before);
  });

  it('stays unsaved after a failed write, which changes nothing, until one succeeds', async () => {
    const { page } = await stored();
    const before = await page.dump();
    const tab = await reopened(page, undefined, false);
    const restorePut = abortPut('QuotaExceededError');
    await tab.files.flush();
    restorePut();
    expect(tab.files.status()).toMatchObject({ stage: 'write', code: 'persistence.write-failed' });
    expect(tab.files.unsaved()).toBe(true);
    expect(await page.dump()).toEqual(before);
    await tab.files.flush();
    expect(tab.files.unsaved()).toBe(false);
    expect(await split(page)).toBe(false);
  });

  it('is over when a newer version took the file meanwhile', async () => {
    const { page } = await stored();
    const tab = await reopened(page, undefined, false);
    const text = ((await page.get('default')) as string).replace(
      '"envelopeVersion": 2',
      '"envelopeVersion": 3',
    );
    await page.put('default', text);
    await tab.files.flush();
    expect(tab.files.status()).toMatchObject({ code: 'envelope.newer-version' });
    expect(tab.files.unsaved()).toBe(false);
    expect(await page.get('default')).toBe(text);
    expect(imagesOf(await page.dump())).toEqual([A.key]);
  });
});

describe('V179-A12 failures (H4, H5)', () => {
  it('keeps the whole entry when a move has no room, and tries again at the next edit', async () => {
    const { page } = await stored(true);
    const before = await page.dump();
    for (const skip of [0, 1]) {
      const tab = await reopened(page);
      draw(tab.editor);
      // The image's put, then the text's.
      const restorePut = abortPut('QuotaExceededError', skip);
      await tab.files.flush();
      restorePut();
      expect(tab.files.status()).toMatchObject({
        stage: 'write',
        code: 'persistence.write-failed',
      });
      expect(tab.files.unsaved()).toBe(true);
      expect(await page.dump()).toEqual(before);
      if (skip === 1) {
        draw(tab.editor, 20);
        await tab.timers.run();
        expect(tab.files.status().state).toBe('saved');
        expect((await checkStored(page)).get('default')).toEqual(shown(tab.editor));
        expect(await split(page)).toBe(true);
      }
      tab.files.dispose();
    }
  });

  it('offers the discard for a missing image, and writes nothing before the choice', async () => {
    const { page } = await stored();
    await page.drop(['image', 'default', A.key]);
    const before = await page.dump();
    const tab = await reopened(page);
    expect(tab.files.status()).toEqual({
      state: 'error',
      stage: 'restore',
      code: 'envelope.missing-image',
      path: '/images/0',
    });
    expect(host.offersDiscard(tab.files.status())).toBe(true);
    draw(tab.editor);
    await tab.timers.run();
    await tab.files.flush();
    await idle();
    expect(await page.dump()).toEqual(before);
    await tab.files.discard();
    await tab.files.flush();
    expect((await checkStored(page)).get('default')).toEqual(shown(tab.editor));
  });
});

/** A small generator with a fixed seed (mulberry32). */
function random(seed: number) {
  let state = seed;
  return (limit: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return (((value ^ (value >>> 14)) >>> 0) / 4294967296) * limit;
  };
}

describe('V179-A08 to A10 in any order', () => {
  // Two tabs of one browser, each opened again now and then with or without `?images=inline`.
  // After every step each file has exactly the images it lists, and after a successful save the
  // file on screen is stored as the editor has it.
  const SEQUENCES = 200;
  const STEPS = 30;

  it.each(Array.from({ length: 4 }, (_, group) => group))(
    'group %i loses nothing',
    { timeout: 30_000 },
    async (group) => {
      const seen = new Map<string, number>();
      for (let sequence = 0; sequence < SEQUENCES / 4; sequence += 1) {
        const below = random(group * 1000 + sequence);
        const pick = <T>(all: readonly T[]): T | undefined => all[Math.floor(below(all.length))];
        const page = browser();
        const tabs = [await page.tab(), await page.tab()];
        for (let step = 0; step < STEPS; step += 1) {
          const at = below(1) < 0.7 ? 0 : 1;
          const tab = tabs[at]!;
          const { editor, files } = tab;
          const steps: Record<string, () => unknown> = {
            place: () => place(editor, makeAsset(1 + Math.floor(below(4)))),
            draw: () => draw(editor, below(500)),
            remove: () => {
              const id = pick(Object.keys(shown(editor).nodes));
              if (id !== undefined) editor.execute({ type: 'deleteNodes', ids: [id] });
            },
            undo: () => editor.execute({ type: 'undo' }),
            redo: () => editor.execute({ type: 'redo' }),
            save: () => files.flush(),
            timers: () => tab.timers.run(),
            stopped: async () => {
              const restorePut = abortPut('QuotaExceededError', Math.floor(below(3)));
              await files.flush();
              restorePut();
            },
            overwrite: () => files.overwrite(),
            create: () => files.create(shown(editor)),
            open: async () => {
              const file = pick(await filesOf(tab));
              if (file?.stored) await files.open(file.key, shown(editor));
            },
            copy: () => files.openText(textOf(editor), 'Copy.vstudio.json', shown(editor)),
            version: () => files.versions.add('V'),
            restore: async () => {
              const version = pick(await versionsOf(tab));
              if (version !== undefined) await files.versions.restore(version);
            },
            openVersion: async () => {
              const version = pick(await versionsOf(tab));
              if (version !== undefined) await files.versions.open(version, shown(editor));
            },
            removeFile: async () => {
              const file = pick((await filesOf(tab)).filter((each) => !each.current));
              if (file === undefined) return;
              const before = await page.dump();
              const asked = await files.askRemoval(file.key);
              if (!asked.ok) return;
              const removed = await asked.confirm();
              if (!removed.ok) return;
              expect(imagesOf(await page.dump(), file.key)).toEqual([]);
              if (removed.undo === null || below(1) < 0.3) return;
              expect((await removed.undo()).ok).toBe(true);
              // The form may change with the mode of this tab, the document never.
              const listed = imagesOf(before, file.key);
              const now = (await checkStored(page)).get(file.key)!;
              if (listed.length > 0) expect(tableOf(now)).toEqual(listed);
            },
            reload: async () => {
              await files.flush();
              files.dispose();
              tabs[at] = await page.tab({ session: tab.session, splitImages: below(1) < 0.75 });
            },
          };
          const name = pick(Object.keys(steps))!;
          const was = files.status();
          await steps[name]!();
          seen.set(name, (seen.get(name) ?? 0) + 1);
          const documents = await checkStored(page);
          // A save of this step; an older one may since have been replaced by the other tab.
          if (name === 'save' && files.status() !== was && files.status().state === 'saved') {
            const { key } = (await filesOf(tab)).find((each) => each.current)!;
            seen.set('compared', (seen.get('compared') ?? 0) + 1);
            expect(documents.get(key)).toEqual(shown(editor));
          }
        }
        disposeAll();
      }
      // Every step was reached, and a save compared with the editor.
      expect(seen.size).toBe(18);
    },
  );
});
