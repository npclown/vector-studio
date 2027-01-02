import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@vector-studio/editor-core';
import { OBJECT_STORE_NAME } from '@vector-studio/persistence-idb';
import { IDBObjectStore } from 'fake-indexeddb';
import {
  abortPut,
  browser,
  DAMAGED,
  disposeAll,
  draw,
  drawnText,
  filesModule,
  filesOf,
  host,
  infoKey,
  newerText,
  ok,
  RECORD,
  shapes,
  shapesIn,
  textKey,
  textOf,
  tick,
  versionInfo,
  versionsOf,
  type Browser,
  type Tab,
} from '../support/v158-browser.js';

// V-158 U2 (docs/plans/viz-v158-named-versions-contract.md), V158-A09: deleting a file with its
// versions and undoing that (H8), and "Discard stored document" beside versions (H9).

const { failureText, removalQuestion } = filesModule;
const failed = (code: string) => expect.objectContaining({ ok: false, code }) as unknown;
const sentence = (result: { ok: boolean }) =>
  failureText(result as unknown as Parameters<typeof failureText>[0]);

const restores: (() => void)[] = [];
afterEach(() => {
  restores.splice(0).forEach((restore) => restore());
  disposeAll();
  vi.restoreAllMocks();
});

const LOGO = 'logo';
const RECORDED = JSON.stringify({ name: 'Logo', used: 5000 });

/** A tab on another file, and "Logo" with three versions, one damaged with one value only. */
async function withLogo(entry: unknown = drawnText()) {
  const page = browser();
  await page.put('default', drawnText(3));
  const tab = await page.tab();
  await page.put(LOGO, entry);
  page.local.setItem(`${RECORD}${LOGO}`, RECORDED);
  await page.putVersion('a', drawnText(1), {}, LOGO);
  await page.putVersion('b', drawnText(2), {}, LOGO);
  await page.put(infoKey('c', LOGO), { odd: true });
  return { page, tab };
}
async function ask(tab: Tab, key = LOGO) {
  const removal = await tab.files.askRemoval(key);
  if (!removal.ok) throw new Error(removal.code);
  return removal;
}
const keysOf = async (page: Browser, file = LOGO) =>
  [...(await page.dump()).keys()].filter((key) => key.includes(`"${file}"`));

describe('V158-A09 deleting a file with versions (H8)', () => {
  it.each([
    ['a readable entry', drawnText(), true, 'Delete “Logo” and its 3 versions?'],
    [
      'an unreadable entry',
      DAMAGED,
      false,
      'Delete “Logo” and its 3 versions? This cannot be undone.',
    ],
  ])('counts the versions for %s, and deletes all at once', async (_name, entry, undo, text) => {
    const { page, tab } = await withLogo(entry);
    const removal = await ask(tab);
    expect(removal).toMatchObject({ versions: 3, undoable: undo });
    expect(removalQuestion('Logo', removal)).toBe(text);
    const removed = await removal.confirm();
    expect(removed.ok && removed.undo !== null).toBe(undo);
    expect(await keysOf(page)).toEqual([]);
    expect(await page.get('default')).toBeDefined();
  });

  it('asks as before without versions, and for one', async () => {
    const { page, tab } = await withLogo();
    for (const id of ['b', 'c']) {
      await page.drop(infoKey(id, LOGO));
      await page.drop(textKey(id, LOGO));
    }
    expect(removalQuestion('Logo', await ask(tab))).toBe('Delete “Logo” and its 1 version?');
    await page.drop(infoKey('a', LOGO));
    const removal = await ask(tab);
    expect(removalQuestion('Logo', removal)).toBe('Delete “Logo”?');
    expect(removalQuestion('Logo', { ...removal, undoable: false })).toBe(
      'Delete “Logo”? This cannot be undone.',
    );
  });

  it('asks nothing when the versions cannot be listed', async () => {
    const { page, tab } = await withLogo();
    const before = await page.dump();
    // Only the version list reads all keys here.
    vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementationOnce(() => {
      throw new Error('UnknownError');
    });
    const result = await tab.files.askRemoval(LOGO);
    expect(result).toEqual(failed('file.versions-unlisted'));
    expect(sentence(result)).toBe(
      'The versions of this file cannot be read, so it was not deleted: persistence.read-failed',
    );
    expect(await page.dump()).toEqual(before);
  });

  it("deletes nothing after another tab's save", async () => {
    const { page, tab } = await withLogo();
    const removal = await ask(tab);
    await page.put(LOGO, drawnText(5));
    const before = await page.dump();
    const result = await removal.confirm();
    expect(result).toEqual(failed('persistence.conflict'));
    expect(sentence(result)).toBe('Another tab has saved this file since. It was not deleted.');
    expect(await page.dump()).toEqual(before);
    expect(page.local.getItem(`${RECORD}${LOGO}`)).toBe(RECORDED);
  });

  it.each([
    ['added', (page: Browser) => page.putVersion('d', drawnText(4), {}, LOGO)],
    ['removed', (page: Browser) => page.drop(infoKey('a', LOGO))],
  ])('deletes nothing when another tab %s a version since the question', async (_name, act) => {
    const { page, tab } = await withLogo();
    const removal = await ask(tab);
    await act(page);
    const before = await page.dump();
    const result = await removal.confirm();
    expect(result).toEqual(failed('persistence.versions-changed'));
    expect(sentence(result)).toBe("Another tab changed this file's versions. It was not deleted.");
    expect(await page.dump()).toEqual(before);
    // A new question counts again and deletes.
    expect((await (await ask(tab)).confirm()).ok).toBe(true);
    expect((await keysOf(page)).filter((key) => key.includes('info'))).toEqual([]);
    expect(await page.get(LOGO)).toBeUndefined();
  });

  it('counts versions another tab adds to a file that had none', async () => {
    const { page, tab } = await withLogo();
    await page.put('plain', drawnText());
    const removal = await ask(tab, 'plain');
    await page.putVersion('p', drawnText(), {}, 'plain');
    expect(await removal.confirm()).toEqual(failed('persistence.versions-changed'));
    expect(await page.get('plain')).toBeDefined();
  });

  it.each(['before', 'after'])(
    'keeps a file with a newer version, %s the question',
    async (when) => {
      const { page, tab } = await withLogo();
      const add = () => page.putVersion('n', newerText(), { formatRevision: 999 }, LOGO);
      if (when === 'before') await add();
      const asked = await tab.files.askRemoval(LOGO);
      if (when === 'after') await add();
      const before = await page.dump();
      const result = asked.ok ? await asked.confirm() : asked;
      expect(result).toEqual(failed('persistence.version-newer'));
      expect(sentence(result)).toBe(
        '“Logo” has a version saved by a newer version of Vector Studio, so it is kept.',
      );
      expect(await page.dump()).toEqual(before);
    },
  );

  it('never deletes a file that is being opened, at any moment', async () => {
    const outcomes = new Set<string>();
    for (let at = 0; at < 40; at += 1) {
      const { page, tab } = await withLogo();
      const removal = await ask(tab);
      draw(tab.editor, 100);
      const opening = tab.files.open(LOGO);
      for (let turn = 0; turn < at; turn += 1) await tick();
      const [opened, removed] = await Promise.all([opening, removal.confirm()]);
      expect(opened).toEqual({ ok: true });
      if (removed.ok) throw new Error('deleted');
      outcomes.add(removed.code);
      expect(await page.get(LOGO)).toBeDefined();
      expect(await versionsOf(tab)).toHaveLength(3);
      disposeAll();
    }
    expect(outcomes).toEqual(new Set(['file.busy', 'file.current']));
    expect(sentence({ ok: false, code: 'file.busy', path: '' } as { ok: boolean })).toBe(
      'Something else is still running, so nothing was deleted. Try again in a moment.',
    );
  });

  it('opens nothing while the delete runs, and finds the file gone after it', async () => {
    const { tab } = await withLogo();
    const removal = await ask(tab);
    const removing = removal.confirm();
    expect(await tab.files.open(LOGO)).toEqual(failed('file.busy'));
    expect((await removing).ok).toBe(true);
    expect(await tab.files.open(LOGO)).toEqual(failed('file.missing'));
    expect(shapes(tab.editor)).toBe(3);
  });

  it('drops versions above 64 MiB without Undo, by what their infos say', async () => {
    const { page, tab } = await withLogo();
    const limit = 64 * 1024 * 1024;
    const rest = drawnText(1).length;
    await page.putVersion('b', drawnText(2), { bytes: limit - rest }, LOGO);
    expect((await ask(tab)).undoable).toBe(true);
    await page.putVersion('b', drawnText(2), { bytes: limit - rest + 1 }, LOGO);
    const removal = await ask(tab);
    expect(removalQuestion('Logo', removal)).toBe(
      'Delete “Logo” and its 3 versions? This cannot be undone.',
    );
    // Their texts are not even read.
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    expect(await removal.confirm()).toEqual({ ok: true, undo: null });
    expect(get.mock.calls.filter(([key]) => Array.isArray(key) && key[2] === 'text')).toEqual([]);
    expect(await keysOf(page)).toEqual([]);
  });

  /** "Logo" deleted, with its Undo and what was stored before. */
  async function deleted() {
    const { page, tab } = await withLogo();
    const before = await page.dump();
    const removed = await (await ask(tab)).confirm();
    if (!removed.ok || removed.undo === null) throw new Error('no undo');
    return { page, tab, before, undo: removed.undo };
  }
  const versionValues = (dump: Map<string, unknown>) =>
    new Map([...dump].filter(([key]) => key.startsWith('["version"')));

  it('Undo brings back the entry, the record and the versions', async () => {
    const { page, before, undo } = await deleted();
    expect(await undo()).toEqual({ ok: true });
    expect(await page.dump()).toEqual(before);
    expect(JSON.parse(page.local.getItem(`${RECORD}${LOGO}`)!)).toEqual(JSON.parse(RECORDED));
  });

  it('Undo brings back the versions when the browser refuses the record', async () => {
    const { page, before, undo } = await deleted();
    page.local.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(await undo()).toEqual(failed('file.name-not-saved'));
    expect(await page.dump()).toEqual(before);
  });

  it.each([
    ['another tab', drawnText(7), 'persistence.conflict'],
    ['a newer build', newerText(7), 'document.newer-version'],
  ])('Undo puts the versions beside an entry of %s', async (_name, theirs, code) => {
    const { page, before, undo } = await deleted();
    await page.put(LOGO, theirs);
    expect(await undo()).toEqual(failed(code));
    expect(await page.get(LOGO)).toBe(theirs);
    expect(versionValues(await page.dump())).toEqual(versionValues(before));
  });

  it('Undo can be run again after the versions, or the entry, could not be stored', async () => {
    const { page, before, undo } = await deleted();
    restores.push(abortPut('QuotaExceededError'));
    expect(await undo()).toEqual(failed('persistence.write-failed'));
    expect(await keysOf(page)).toEqual([]);
    // The entry goes back, its versions do not.
    restores.push(abortPut('QuotaExceededError', 1));
    const result = await undo();
    expect(result).toEqual(failed('file.versions-not-back'));
    expect(sentence(result)).toBe(
      'The file is there again, without its versions: persistence.no-room',
    );
    expect(await keysOf(page)).toEqual([JSON.stringify(LOGO)]);
    expect(await undo()).toEqual({ ok: true });
    expect(await page.dump()).toEqual(before);
    expect(JSON.parse(page.local.getItem(`${RECORD}${LOGO}`)!)).toEqual(JSON.parse(RECORDED));
  });
});

const STUDIO = 'a studio tab';
const M8 = 'the M8 layout';

describe('V158-A09 discarding a damaged entry with versions (H9)', () => {
  type Discarding = Pick<Tab['files'], 'discard' | 'status' | 'attached' | 'unsaved' | 'flush'>;
  /** A session on a damaged entry; `versions` stores one readable version beside it. */
  async function damaged(kind = STUDIO, versions = true) {
    const page = browser();
    await page.put('default', DAMAGED);
    if (versions) await page.putVersion('a', drawnText(2));
    const { editor, session }: { editor: Editor; session: Discarding } =
      kind === STUDIO
        ? await page.tab().then(({ editor, files }) => ({ editor, session: files }))
        : await page.plain().then(({ editor, session }) => ({ editor, session }));
    expect(host.offersDiscard(session.status())).toBe(true);
    return { page, editor, session };
  }

  it.each([STUDIO, M8])('writes the canvas over the entry, in %s', async (kind) => {
    const { page, editor, session } = await damaged(kind);
    await session.discard();
    expect(await page.get('default')).toBe(textOf(editor));
    expect(session.status()).toEqual({ state: 'saved', count: 1 });
    expect(session.attached()).toBe(true);
    expect(session.unsaved()).toBe(false);
    // After a reload the file is listed and opens, and its version restores.
    const again = await page.tab();
    expect(again.files.status()).toEqual({ state: 'restored' });
    expect(await filesOf(again)).toMatchObject([{ key: 'default', stored: true }]);
    const [version] = await versionsOf(again);
    expect(await again.files.versions.restore(version!)).toEqual({ ok: true });
    expect(shapes(again.editor)).toBe(2);
  });

  it('writes what was drawn meanwhile, and autosave goes on', async () => {
    const { page, editor, session } = await damaged();
    draw(editor);
    await session.discard();
    expect(shapesIn(await page.get('default'))).toBe(1);
    draw(editor, 20);
    await session.flush();
    expect(shapesIn(await page.get('default'))).toBe(2);
  });

  it.each([true, false])('writes when the versions cannot be listed (any: %s)', async (any) => {
    const { page, editor, session } = await damaged(STUDIO, any);
    vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementationOnce(() => {
      throw new Error('UnknownError');
    });
    await session.discard();
    expect(await page.get('default')).toBe(textOf(editor));
    expect((await page.get(infoKey('a'))) !== undefined).toBe(any);
  });

  it.each([STUDIO, M8])('clears the entry of a file without versions, in %s', async (kind) => {
    const { page, editor, session } = await damaged(kind, false);
    await session.discard();
    expect((await page.dump()).size).toBe(0);
    expect(session.status()).toEqual({ state: 'empty' });
    expect(session.attached()).toBe(true);
    draw(editor);
    await session.flush();
    expect(session.status()).toEqual({ state: 'saved', count: 1 });
  });

  it.each([
    ['readable', {}],
    ['newer', { formatRevision: 999 }],
  ])('writes when a %s version came after the listing', async (_name, changes) => {
    const { page, editor, session } = await damaged(STUDIO, false);
    // The version arrives as the listing ends, before the clear begins.
    const { getAllKeys } = IDBObjectStore.prototype as unknown as {
      getAllKeys: (this: IDBObjectStore) => IDBRequest<IDBValidKey[]>;
    };
    vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementationOnce(function (
      this: IDBObjectStore,
    ) {
      const { transaction } = this;
      transaction.addEventListener('complete', () => {
        const entries = transaction.db
          .transaction(OBJECT_STORE_NAME, 'readwrite')
          .objectStore(OBJECT_STORE_NAME);
        entries.put(versionInfo('late', drawnText(2), changes), infoKey('late'));
        entries.put(drawnText(2), textKey('late'));
      });
      return getAllKeys.apply(this);
    });
    await session.discard();
    expect(await page.get('default')).toBe(textOf(editor));
    expect(await page.get(infoKey('late'))).toBeDefined();
    expect(session.status()).toEqual({ state: 'saved', count: 1 });
  });

  it.each([true, false])('is refused after another tab’s save (versions: %s)', async (versions) => {
    const { page, session } = await damaged(STUDIO, versions);
    await page.put('default', drawnText(4));
    const before = await page.dump();
    await session.discard();
    expect(await page.dump()).toEqual(before);
    expect(session.status()).toMatchObject({ stage: 'discard', code: 'persistence.conflict' });
    expect(session.attached()).toBe(false);
    expect(host.offersDiscard(session.status())).toBe(false);
    expect(host.offersOverwrite(session.status())).toBe(true);
  });

  it("keeps a newer build's entry", async () => {
    const { page, session } = await damaged();
    const newer = newerText();
    await page.put('default', newer);
    await session.discard();
    expect(await page.get('default')).toBe(newer);
    expect(session.status()).toMatchObject({ stage: 'write', code: 'document.newer-version' });
    expect(host.offersDiscard(session.status())).toBe(false);
  });

  it('can be pressed again after a failed write', async () => {
    const { page, editor, session } = await damaged();
    draw(editor);
    restores.push(abortPut('QuotaExceededError'));
    await session.discard();
    expect(await page.get('default')).toBe(DAMAGED);
    expect(session.status()).toMatchObject({
      stage: 'discard',
      code: 'persistence.write-failed',
    });
    expect(session.attached()).toBe(false);
    expect(session.unsaved()).toBe(true);
    expect(host.offersDiscard(session.status())).toBe(true);
    await session.discard();
    expect(await page.get('default')).toBe(textOf(editor));
  });

  it('leaves the bench its plain clear, with no look at versions', async () => {
    const page = browser();
    await page.put('default', DAMAGED);
    await page.putVersion('a', drawnText());
    const clears: unknown[][] = [];
    const { session } = await page.plain({
      detectConflicts: false,
      splitImages: false,
      wrapStore: (store) => ({
        ...store,
        clear: (...args) => {
          clears.push(args);
          return store.clear(...args);
        },
      }),
    });
    const listing = vi.spyOn(IDBObjectStore.prototype, 'getAllKeys');
    await session.discard();
    expect(clears).toEqual([[undefined]]);
    expect(listing).not.toHaveBeenCalled();
    listing.mockRestore();
    expect(await page.get('default')).toBeUndefined();
    expect(await page.get(infoKey('a'))).toBeDefined();
  });

  it('attaches nothing to a session disposed during the discard', async () => {
    const { page, editor, session } = await damaged(M8);
    const { put } = IDBObjectStore.prototype as unknown as {
      put: (this: IDBObjectStore, ...args: unknown[]) => IDBRequest<IDBValidKey>;
    };
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
      this: IDBObjectStore,
      ...args: unknown[]
    ) {
      this.transaction.addEventListener('complete', () => disposeAll());
      return put.apply(this, args);
    });
    await session.discard();
    expect(await page.get('default')).toBe(textOf(editor));
    expect(session.attached()).toBe(false);
  });

  it('saves an edit made at any moment of the discard', async () => {
    for (let at = 0; at < 30; at += 1) {
      const { page, editor, session } = await damaged();
      const discarding = session.discard();
      for (let turn = 0; turn < at; turn += 1) await tick();
      draw(editor);
      await discarding;
      expect(session.attached()).toBe(true);
      await session.flush();
      expect(await page.get('default')).toBe(textOf(editor));
      expect(session.unsaved()).toBe(false);
      disposeAll();
    }
  });

  it('saves a change of page made at any moment of the discard', async () => {
    for (let at = 0; at < 30; at += 1) {
      const { page, editor, session } = await damaged();
      const [second] = ok(editor, { type: 'addPage' });
      const discarding = session.discard();
      for (let turn = 0; turn < at; turn += 1) await tick();
      ok(editor, { type: 'setActivePage', id: second! });
      await discarding;
      await session.flush();
      expect(await page.get('default')).toBe(textOf(editor));
      disposeAll();
    }
  });

  it('writes nothing of another file opened at any moment of the discard', async () => {
    for (let at = 0; at < 30; at += 1) {
      const page = browser();
      await page.put('default', DAMAGED);
      await page.putVersion('a', drawnText(2));
      const { files } = await page.tab();
      const discarding = files.discard();
      for (let turn = 0; turn < at; turn += 1) await tick();
      expect(await files.openText(drawnText(5), 'x.json')).toEqual({ ok: true });
      await discarding;
      const entry = await page.get('default');
      if (entry !== DAMAGED) expect(shapesIn(entry)).toBe(0);
      disposeAll();
    }
  });
});
