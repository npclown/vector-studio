import { createEditor, type Editor } from '@vector-studio/editor-core';
import { MAX_VERSIONS } from '@vector-studio/persistence-idb';
import { IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  shown,
  textKey,
  textOf,
  tick,
  versionNamed,
  versionsOf,
  type Browser,
  type Tab,
} from '../support/v158-browser.js';

// V-158 U2 (docs/plans/viz-v158-named-versions-contract.md): adding a version (V158-A05), going
// back to one (A06; the cases are those of docs/evidence/v158/u2-restore-cases.md) and opening,
// saving, naming and deleting versions (A08). Deleting files and discarding entries (A09) are in
// v158-file-removal.test.ts, random sequences (A07) in v158-random-versions.test.ts.

const { sizeText, textRefusal, versionFailureText, versionsRoomText } = filesModule;
const failed = (code: string) => expect.objectContaining({ ok: false, code }) as unknown;
const sentence = (result: { ok: boolean }) =>
  versionFailureText(result as unknown as Parameters<typeof versionFailureText>[0]);

const restores: (() => void)[] = [];
afterEach(() => {
  restores.splice(0).forEach((restore) => restore());
  disposeAll();
  vi.restoreAllMocks();
});

const nudge = (id: string) =>
  ({
    type: 'setFrames',
    frames: [{ id, frame: { x: 7, y: 90, width: 10, height: 10 } }],
  }) as const;

/** A tab whose file has `count` shapes stored. */
async function withFile(count = 1, options: Parameters<Browser['tab']>[0] = {}) {
  const page = browser();
  const tab = await page.tab(options);
  for (let index = 0; index < count; index += 1) draw(tab.editor, index * 20);
  await tab.files.flush();
  return { page, tab };
}

/** Fills the file up to `count` versions, each of another text. */
async function fill(page: Browser, count: number) {
  for (let index = 0; index < count; index += 1) {
    await page.putVersion(`fill-${index}`, `${drawnText()}${' '.repeat(index + 1)}`);
  }
}

describe('V158-A05 adding a version', () => {
  it('stores the document and the page shown, with the name, the time and a new id', async () => {
    const { page, tab } = await withFile();
    const [second] = ok(tab.editor, { type: 'addPage' });
    ok(tab.editor, { type: 'setActivePage', id: second! });
    const text = textOf(tab.editor);
    expect(await tab.files.versions.add('  First ')).toEqual({ ok: true });
    expect(await versionsOf(tab)).toEqual([
      expect.objectContaining({ id: 'v1', name: 'First', automatic: false, state: 'readable' }),
    ]);
    expect((await versionsOf(tab))[0]!.saved).toBeGreaterThan(1000);
    expect(await page.get(textKey('v1'))).toBe(text);
    expect(await page.get('default')).toBe(text);
    expect(shapes(tab.editor)).toBe(1);
    ok(tab.editor, { type: 'undo' });
  });

  it('takes the committed document at the call, not a gesture or a later edit', async () => {
    const { page, tab } = await withFile();
    const text = textOf(tab.editor);
    const id = Object.keys(shown(tab.editor).nodes)[0]!;
    const gesture = tab.editor.beginGesture()!;
    expect(gesture.update(nudge(id)).ok).toBe(true);
    const added = tab.files.versions.add('Held');
    gesture.commit();
    draw(tab.editor, 100);
    expect(await added).toEqual({ ok: true });
    expect(await page.get(textKey('v1'))).toBe(text);
    expect(shapes(tab.editor)).toBe(2);
  });

  it('is of the file shown at the call; a change of file meanwhile answers busy', async () => {
    const { page, tab } = await withFile();
    const added = tab.files.versions.add('Mine');
    expect(await tab.files.create()).toEqual(failed('file.busy'));
    expect(await tab.files.openText(drawnText(4), 'x.json')).toEqual(failed('file.busy'));
    expect(await added).toEqual({ ok: true });
    expect(await page.get(infoKey('v1'))).toMatchObject({ name: 'Mine' });
    expect(await filesOf(tab)).toHaveLength(1);
  });

  it('stores the entry of a file drawn in a moment ago first', async () => {
    const page = browser();
    const tab = await page.tab();
    draw(tab.editor);
    expect(await page.get('default')).toBeUndefined();
    expect(await tab.files.versions.add('First')).toEqual({ ok: true });
    expect(await page.get('default')).toBe(textOf(tab.editor));
    expect(await versionsOf(tab)).toHaveLength(1);
  });

  it.each([
    ['', 'Untitled version'],
    ['   ', 'Untitled version'],
    [' a ', 'a'],
    ['n'.repeat(130), 'n'.repeat(100)],
  ])('names it: %j', async (typed, name) => {
    const { tab } = await withFile();
    expect(await tab.files.versions.add(typed)).toEqual({ ok: true });
    expect((await versionsOf(tab))[0]!.name).toBe(name);
  });

  it('keeps two versions of one name and one document', async () => {
    const { tab } = await withFile();
    await tab.files.versions.add('Same');
    await tab.files.versions.add('Same');
    expect(await versionsOf(tab)).toHaveLength(2);
  });

  it('keeps nothing of a blank canvas, and asks neither the store nor the browser', async () => {
    const page = browser();
    const estimate = vi.fn(() => Promise.resolve({}));
    const tab = await page.tab({ estimate });
    // A canvas that is blank again, with a change to store.
    draw(tab.editor);
    ok(tab.editor, { type: 'undo' });
    const result = await tab.files.versions.add('Nothing');
    expect(result).toEqual(failed('version.blank'));
    expect(sentence(result)).toBe('There is nothing on the canvas to keep.');
    expect(estimate).not.toHaveBeenCalled();
    expect((await page.dump()).size).toBe(0);
  });

  it('needs autosave: not after a failed restore', async () => {
    const page = browser();
    await page.put('default', DAMAGED);
    const tab = await page.tab();
    draw(tab.editor);
    expect(tab.files.versions.available()).toBe(false);
    const before = await page.dump();
    const result = await tab.files.versions.add('No');
    expect(result).toEqual(failed('version.not-saving'));
    expect(sentence(result)).toBe(
      'Changes to this file are not being saved in this browser, so versions cannot be added or restored.',
    );
    expect(await page.dump()).toEqual(before);
  });

  it("needs autosave: not when the flush meets a newer build's entry", async () => {
    const { page, tab } = await withFile();
    expect(tab.files.versions.available()).toBe(true);
    const newer = newerText();
    await page.put('default', newer);
    draw(tab.editor, 40);
    expect(await tab.files.versions.add('No')).toEqual(failed('version.not-saving'));
    expect(tab.files.versions.available()).toBe(false);
    expect(await page.dump()).toEqual(new Map([['"default"', newer]]));
  });

  it('says why it was refused, and stores nothing', async () => {
    const { page, tab } = await withFile();
    const refusal = async (code: string, text: string) => {
      const before = await page.dump();
      const result = await tab.files.versions.add('No');
      expect(result).toEqual(failed(code));
      expect(sentence(result)).toBe(text);
      expect(await page.dump()).toEqual(before);
      expect(shapes(tab.editor)).toBe(1);
    };
    const full =
      'The browser does not have enough room for this version. Delete versions or save the file to disk.';
    restores.push(abortPut('QuotaExceededError'));
    await refusal('persistence.no-room', full);
    restores.push(abortPut('AbortError'));
    await refusal('persistence.write-failed', 'That did not work: persistence.write-failed');
    await fill(page, MAX_VERSIONS);
    await refusal(
      'persistence.version-limit',
      'This file has 50 versions. Delete one to add another.',
    );
    for (const key of (await page.dump()).keys()) await page.drop(JSON.parse(key) as IDBValidKey);
    await refusal('persistence.no-entry', 'This file is not stored in this browser yet.');
  });

  it('adds beside a refused autosave, leaving the conflict', async () => {
    const { page, tab } = await withFile();
    const theirs = drawnText(5);
    await page.put('default', theirs);
    draw(tab.editor, 40);
    expect(await tab.files.versions.add('Mine')).toEqual({ ok: true });
    expect(host.offersOverwrite(tab.files.status())).toBe(true);
    expect(await page.get('default')).toBe(theirs);
    expect(shapesIn(await page.get(textKey('v1')))).toBe(2);
  });

  describe('the room the browser gives (H10)', () => {
    const length = drawnText().length;
    it.each([
      ['with just enough room', { usage: 100, quota: 100 + 4 * length }, true],
      ['with one byte less', { usage: 101, quota: 100 + 4 * length }, false],
      ['with plenty', { usage: 0, quota: 1e9 }, true],
      ['without a quota', { usage: 1e12 }, true],
      ['without a usage', { quota: 0 }, true],
    ])('%s', async (_name, estimated, fits) => {
      const { page, tab } = await withFile(1, { estimate: () => Promise.resolve(estimated) });
      expect(textOf(tab.editor)).toHaveLength(length);
      const result = await tab.files.versions.add('Room');
      expect(result).toEqual(fits ? { ok: true } : failed('persistence.no-room'));
      expect((await page.dump()).size).toBe(fits ? 3 : 1);
    });

    it.each([
      [
        'throws',
        () => {
          throw new Error('no');
        },
      ],
      ['is refused', () => Promise.reject(new Error('no'))],
      ['has no answer', () => undefined],
    ])('tries the add when the estimate %s', async (_name, estimate) => {
      const { tab } = await withFile(1, { estimate });
      expect(await tab.files.versions.add('Room')).toEqual({ ok: true });
    });
  });

  it("gives the dialog the browser's estimate, and nothing when there is none in time", async () => {
    const known = { usage: 5, quota: 10 };
    const { tab } = await withFile(1, { estimate: () => Promise.resolve(known) });
    expect(await tab.files.versions.room()).toEqual(known);
    for (const estimate of [() => undefined, () => Promise.reject(new Error('no'))]) {
      expect(await (await withFile(1, { estimate })).tab.files.versions.room()).toEqual({});
    }
    const late = (await withFile(1, { estimate: () => new Promise(() => undefined) })).tab;
    const asked = late.files.versions.room();
    await late.timers.run();
    expect(await asked).toEqual({});
  });

  it('waits for the estimate a moment only, so nothing else stays locked', async () => {
    const { tab } = await withFile(1, { estimate: () => new Promise(() => undefined) });
    const added = tab.files.versions.add('Room');
    for (let turn = 0; turn < 20; turn += 1) await tick();
    expect(await tab.files.create()).toEqual(failed('file.busy'));
    await tab.timers.run();
    expect(await added).toEqual({ ok: true });
    expect(await tab.files.create()).toEqual({ ok: true });
  });

  it('stores at most the version when the session is disposed at any moment', async () => {
    let stored = 0;
    for (let at = 0; at < 40; at += 1) {
      const { page, tab } = await withFile();
      const before = await page.dump();
      const added = tab.files.versions.add('Late');
      for (let round = 0; round < at; round += 1) await tick();
      tab.files.dispose();
      await added;
      const after = await page.dump();
      expect([before.size, before.size + 2]).toContain(after.size);
      if (after.size > before.size) stored += 1;
      expect(after.get('"default"')).toBe(before.get('"default"'));
      expect(shapes(tab.editor)).toBe(1);
    }
    expect(stored).toBeGreaterThan(0);
    expect(stored).toBeLessThan(40);
  });
});

const camera = { position: { x: 30, y: -4 }, zoom: 2 };

/** "First" holds one shape on a second page; the canvas then has three shapes, stored. */
async function withVersion(options: Parameters<Browser['tab']>[0] = {}) {
  const page = browser();
  const tab = await page.tab(options);
  const first = shown(tab.editor).pages[0]!.id;
  const [second] = ok(tab.editor, { type: 'addPage' });
  ok(tab.editor, { type: 'setActivePage', id: second! });
  draw(tab.editor);
  expect(await tab.files.versions.add('First')).toEqual({ ok: true });
  const version = await versionNamed(tab, 'First');
  const text = textOf(tab.editor);
  ok(tab.editor, { type: 'setActivePage', id: first });
  draw(tab.editor, 20);
  draw(tab.editor, 40);
  ok(tab.editor, { type: 'setViewport', camera });
  await tab.files.flush();
  return { page, tab, version, text, second: second! };
}
const canUndo = (editor: Editor) => editor.query({ type: 'history' }).undoDepth > 0;
const canRedo = (editor: Editor) => editor.query({ type: 'history' }).redoDepth > 0;

/** What a restore that stops must leave as it was. */
async function stateOf({ page, tab }: { page: Browser; tab: Tab }) {
  return {
    document: shown(tab.editor),
    page: tab.editor.getSnapshot().activePage,
    undo: canUndo(tab.editor),
    redo: canRedo(tab.editor),
    dump: await page.dump(),
  };
}

describe('V158-A06 going back to a version', () => {
  it('keeps what was on the canvas, then loads the version', async () => {
    const { page, tab, version, text, second } = await withVersion();
    const before = textOf(tab.editor);
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    expect(textOf(tab.editor)).toBe(text);
    expect(tab.editor.getSnapshot()).toMatchObject({
      activePage: second,
      selection: [],
      viewport: camera,
    });
    expect(tab.editor.query({ type: 'history' })).toEqual({ undoDepth: 0, redoDepth: 0 });
    const [automatic, ...others] = await versionsOf(tab);
    expect(automatic).toMatchObject({ name: 'Before restoring “First”', automatic: true });
    expect(automatic!.saved).toBeGreaterThan(version.saved);
    expect(others).toEqual([version]);
    expect(await page.get(textKey(automatic!.id))).toBe(before);
    expect(await page.get(textKey(version.id))).toBe(text);
    // Unsaved until autosave has written it.
    expect(tab.files.unsaved()).toBe(true);
    await tab.files.flush();
    expect(tab.files.unsaved()).toBe(false);
    expect(await page.get('default')).toBe(text);
    // A reload opens the version's page, with the camera.
    const again = await page.tab({ session: tab.session });
    expect(textOf(again.editor)).toBe(text);
    expect(again.editor.getSnapshot().viewport).toEqual(camera);
  });

  it('records the page even when the canvas shows it already', async () => {
    const { page, tab } = await withVersion();
    const key = `${RECORD}default`;
    const { activePage } = tab.editor.getSnapshot();
    await tab.files.versions.add('Here');
    draw(tab.editor, 60);
    // Another tab left another page in the record.
    page.local.setItem(key, JSON.stringify({ page: shown(tab.editor).pages[1]!.id }));
    await tab.files.versions.restore(await versionNamed(tab, 'Here'));
    expect(JSON.parse(page.local.getItem(key)!)).toMatchObject({ page: activePage });
  });

  it('starts no record for a file that has no entry before it is saved', async () => {
    const page = browser();
    // An earlier build deleted the file and left its version (section 8).
    await page.putVersion('a', drawnText(2));
    const tab = await page.tab();
    expect(await tab.files.versions.restore(await versionNamed(tab, 'Name a'))).toEqual({
      ok: true,
    });
    expect(page.local.items.size).toBe(0);
    await tab.files.flush();
    expect(shapesIn(await page.get('default'))).toBe(2);
    expect(page.local.items.size).toBe(1);
  });

  it('adds none when another tab stores the same state in between', async () => {
    let between = (): Promise<unknown> => Promise.resolve();
    const { page, tab, version } = await withVersion({
      estimate: async () => {
        await between();
        return {};
      },
    });
    between = () => page.putVersion('theirs', textOf(tab.editor));
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    expect((await versionsOf(tab)).map(({ id }) => id).sort()).toEqual(['theirs', version.id]);
  });

  it('writes the automatic version before it loads', async () => {
    const { page, tab, version } = await withVersion();
    let atLoad: Promise<Map<string, unknown>> | undefined;
    tab.editor.subscribe((event) => {
      if (event.type === 'document' && event.cause === 'load') atLoad ??= page.dump();
    });
    await tab.files.versions.restore(version);
    expect((await atLoad!).size).toBe(5);
  });

  it('cuts the name of the automatic version', async () => {
    const { tab, version } = await withVersion();
    const name = 'n'.repeat(100);
    await tab.files.versions.rename(version.id, name);
    await tab.files.versions.restore({ ...version, name });
    expect((await versionsOf(tab))[0]!.name).toBe(`Before restoring “${name}”`.slice(0, 100));
  });

  it('adds none for a state a version holds, also without room and at 50 versions', async () => {
    let quota = 1e9;
    const { page, tab, version, text } = await withVersion({
      estimate: () => Promise.resolve({ usage: 1, quota }),
    });
    quota = 1;
    await page.putVersion('held', textOf(tab.editor));
    await fill(page, MAX_VERSIONS - 2);
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    expect(textOf(tab.editor)).toBe(text);
    expect(await versionsOf(tab)).toHaveLength(MAX_VERSIONS);
  });

  it('adds none for a blank canvas', async () => {
    const page = browser();
    const tab = await page.tab({ estimate: () => Promise.resolve({ usage: 1, quota: 1 }) });
    draw(tab.editor);
    ok(tab.editor, { type: 'undo' });
    await tab.files.flush();
    await page.putVersion('a', drawnText(2));
    await fill(page, MAX_VERSIONS - 1);
    expect(await tab.files.versions.restore(await versionNamed(tab, 'Name a'))).toEqual({
      ok: true,
    });
    expect(shapes(tab.editor)).toBe(2);
    expect(await versionsOf(tab)).toHaveLength(MAX_VERSIONS);
  });

  it('restores the same version twice without another automatic one', async () => {
    const { tab, version, text } = await withVersion();
    await tab.files.versions.restore(version);
    const listed = await versionsOf(tab);
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    expect(await versionsOf(tab)).toEqual(listed);
    expect(textOf(tab.editor)).toBe(text);
  });

  type Setup = Awaited<ReturnType<typeof withVersion>>;
  it.each<[string, string, (setup: Setup) => unknown]>([
    [
      'is gone',
      'persistence.version-missing',
      async ({ tab, version }) => tab.files.versions.remove(version.id),
    ],
    [
      'is newer',
      'persistence.version-newer',
      ({ page, version }) => page.putVersion(version.id, drawnText(), { formatRevision: 999 }),
    ],
    [
      'is damaged',
      'persistence.version-damaged',
      ({ page, version }) => page.putVersion(version.id, drawnText(), { extra: 1 }),
    ],
    [
      'has a text that is none',
      'persistence.version-damaged',
      ({ page, version }) => page.put(textKey(version.id), 5),
    ],
    [
      'has a text that is no envelope',
      'envelope.malformed-json',
      ({ page, version }) => page.put(textKey(version.id), 'x'),
    ],
    [
      'has the text of a newer build',
      'document.newer-version',
      ({ page, version }) => page.put(textKey(version.id), newerText()),
    ],
    ['is one too many', 'persistence.version-limit', ({ page }) => fill(page, MAX_VERSIONS - 1)],
    ['needs an entry', 'persistence.no-entry', ({ page }) => page.drop('default')],
    [
      'meets a full disk',
      'persistence.no-room',
      () => restores.push(abortPut('QuotaExceededError')),
    ],
    [
      'meets a full disk at the second value',
      'persistence.no-room',
      () => restores.push(abortPut('QuotaExceededError', 1)),
    ],
    ['cannot be written', 'persistence.write-failed', () => restores.push(abortPut('AbortError'))],
  ])('changes nothing when the version or the automatic one %s', async (_name, code, spoil) => {
    const setup = await withVersion();
    await spoil(setup);
    ok(setup.tab.editor, { type: 'undo' });
    ok(setup.tab.editor, { type: 'redo' });
    const before = await stateOf(setup);
    const result = await setup.tab.files.versions.restore(setup.version);
    expect(result).toEqual(failed(code));
    expect(sentence(result)).not.toBe('');
    expect(await stateOf(setup)).toEqual(before);
  });

  it('changes nothing when the browser says there is no room', async () => {
    let quota = 1e9;
    const setup = await withVersion({ estimate: () => Promise.resolve({ usage: 0, quota }) });
    quota = 10;
    const before = await stateOf(setup);
    expect(await setup.tab.files.versions.restore(setup.version)).toEqual(
      failed('persistence.no-room'),
    );
    expect(await stateOf(setup)).toEqual(before);
  });

  it('keeps an edit whose own save fails, in the automatic version', async () => {
    const { page, tab, version, text } = await withVersion();
    draw(tab.editor, 60);
    const unsaved = textOf(tab.editor);
    const entry = await page.get('default');
    // The flush's write aborts; the version's write goes through.
    restores.push(abortPut('QuotaExceededError'));
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    expect(await page.get('default')).toBe(entry);
    expect(await page.get(textKey((await versionsOf(tab))[0]!.id))).toBe(unsaved);
    expect(textOf(tab.editor)).toBe(text);
    // The restored document stays unsaved until a write succeeds.
    restores.push(abortPut('QuotaExceededError'));
    await tab.files.flush();
    expect(tab.files.status()).toMatchObject({ state: 'error', stage: 'write' });
    expect(tab.files.unsaved()).toBe(true);
    await tab.files.flush();
    expect(await page.get('default')).toBe(text);
  });

  it('reports a document the editor refuses, and changes nothing on screen', async () => {
    const setup = await withVersion();
    const { tab } = setup;
    const refused = vi.spyOn(tab.editor, 'execute').mockImplementation((command) => {
      refused.mockRestore();
      expect(command.type).toBe('loadDocument');
      return { ok: false, code: 'document.unknown-custom-type', path: '/nodes/x' };
    });
    const before = await stateOf(setup);
    expect(await tab.files.versions.restore(setup.version)).toEqual({
      ok: false,
      code: 'document.unknown-custom-type',
      path: '/document/nodes/x',
    });
    const after = await stateOf(setup);
    expect({ ...after, dump: null }).toEqual({ ...before, dump: null });
    expect(after.dump.get('"default"')).toBe(before.dump.get('"default"'));
    // What was kept stays.
    expect(after.dump.size).toBe(before.dump.size + 2);
  });

  describe('something else during the restore', () => {
    /** Runs `act` a number of turns after the restore began, for every number up to its end. */
    async function atEveryMoment(
      act: (setup: Setup) => unknown,
      check: (
        setup: Setup,
        result: Awaited<ReturnType<Tab['files']['versions']['restore']>>,
        before: string,
      ) => Promise<void> | void,
    ) {
      const outcomes = new Set<string>();
      for (let at = 0; ; at += 1) {
        const setup = await withVersion();
        const before = textOf(setup.tab.editor);
        let over = false;
        const restoring = setup.tab.files.versions.restore(setup.version).then((result) => {
          over = true;
          return result;
        });
        for (let turn = 0; turn < at; turn += 1) await tick();
        const late = over;
        await act(setup);
        const result = await restoring;
        outcomes.add(result.ok ? 'ok' : result.code);
        await check(setup, result, before);
        setup.tab.files.dispose();
        if (late) return outcomes;
      }
    }
    /** The state before is held by a version, on the canvas or both. */
    const isHeld = async ({ page }: Setup, before: string) =>
      [...(await page.dump()).entries()].some(
        ([key, value]) => key.includes('"text"') && value === before,
      );

    it('an edit stops it, with that edit on the canvas', async () => {
      const outcomes = await atEveryMoment(
        ({ tab }) => draw(tab.editor, 300),
        async (setup, result, before) => {
          const { editor } = setup.tab;
          if (result.ok) {
            // The edit came after the load.
            expect(shapes(editor)).toBe(2);
            expect(await isHeld(setup, before)).toBe(true);
            return;
          }
          expect(shapes(editor)).toBe(4);
          expect(canUndo(editor)).toBe(true);
          expect(sentence(result)).toBe(
            'The canvas changed in the meantime, so the version was not restored.',
          );
        },
      );
      expect(outcomes).toEqual(new Set(['version.changed', 'ok']));
    });

    it('an edit in the turn of the last answer stops it or comes after the load', async () => {
      const outcomes = new Set<boolean>();
      for (let at = 0; at < 24; at += 1) {
        const setup = await withVersion();
        const { editor, files } = setup.tab;
        const before = textOf(editor);
        const { put } = IDBObjectStore.prototype as unknown as {
          put: (this: IDBObjectStore, ...args: unknown[]) => IDBRequest;
        };
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
          this: IDBObjectStore,
          ...args: unknown[]
        ) {
          this.transaction.addEventListener('complete', () => {
            let turn = Promise.resolve();
            for (let index = 0; index < at; index += 1) turn = turn.then(() => undefined);
            void turn.then(() => draw(editor, 300));
          });
          return put.apply(this, args) as IDBRequest<IDBValidKey>;
        });
        const result = await files.versions.restore(setup.version);
        await tick();
        spy.mockRestore();
        expect([at, shapes(editor)]).toEqual([at, result.ok ? 2 : 4]);
        expect(await isHeld(setup, before)).toBe(true);
        outcomes.add(result.ok);
        files.dispose();
      }
      expect(outcomes).toEqual(new Set([true, false]));
    });

    it('a drag stops it, and goes on', async () => {
      const outcomes = await atEveryMoment(
        ({ tab: { editor } }) => {
          const id = Object.keys(shown(editor).nodes)[0]!;
          const gesture = editor.beginGesture()!;
          gesture.update(nudge(id));
          restores.push(() => gesture.commit());
        },
        ({ tab: { editor } }, result) => {
          expect(editor.query({ type: 'committedDocument' })).not.toBe(shown(editor));
          expect(shapes(editor)).toBe(result.ok ? 1 : 3);
        },
      );
      expect(outcomes).toEqual(new Set(['version.press', 'ok']));
    });

    it('an autosave that comes due loses nothing', async () => {
      const outcomes = await atEveryMoment(
        ({ tab }) => tab.timers.run(),
        async (setup, result, before) => {
          expect(result).toEqual({ ok: true });
          expect(await isHeld(setup, before)).toBe(true);
          await setup.tab.files.flush();
          expect(await setup.page.get('default')).toBe(setup.text);
        },
      );
      expect(outcomes).toEqual(new Set(['ok']));
    });

    it('a disposed session loads nothing', async () => {
      const outcomes = await atEveryMoment(
        ({ tab }) => tab.files.dispose(),
        async ({ page, tab }, result) => {
          if (result.ok) return;
          expect(shapes(tab.editor)).toBe(3);
          expect(canUndo(tab.editor)).toBe(true);
          expect([3, 5]).toContain((await page.dump()).size);
        },
      );
      expect(outcomes).toEqual(new Set(['file.busy', 'ok']));
    });

    it("another tab's delete of the file and its versions leaves a whole canvas", async () => {
      await atEveryMoment(
        async ({ page }) => page.raw((store) => store.clear()),
        ({ tab }, result) => {
          expect(shapes(tab.editor)).toBe(result.ok ? 1 : 3);
        },
      );
    });
  });

  it('answers busy to a version delete, so the only holder of the canvas stays', async () => {
    const { tab, version } = await withVersion();
    expect(await tab.files.versions.add('Holder')).toEqual({ ok: true });
    const holder = await versionNamed(tab, 'Holder');
    const restoring = tab.files.versions.restore(version);
    expect(await tab.files.versions.remove(holder.id)).toEqual(failed('file.busy'));
    expect(await restoring).toEqual({ ok: true });
    expect((await versionsOf(tab)).map(({ name }) => name)).toEqual(['Holder', 'First']);
  });

  it("stops when the flush meets a newer build's entry", async () => {
    const setup = await withVersion();
    const { page, tab, version } = setup;
    draw(tab.editor, 60);
    const newer = newerText();
    await page.put('default', newer);
    const before = await stateOf(setup);
    expect(await tab.files.versions.restore(version)).toEqual(failed('version.not-saving'));
    expect(await stateOf(setup)).toEqual(before);
    expect(await page.get('default')).toBe(newer);
  });

  it("keeps a newer build's entry met only by the restored document's save", async () => {
    const { page, tab, version, text } = await withVersion();
    const before = textOf(tab.editor);
    const newer = newerText();
    await page.put('default', newer);
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    await tab.files.flush();
    expect(await page.get('default')).toBe(newer);
    expect(textOf(tab.editor)).toBe(text);
    expect(tab.files.versions.available()).toBe(false);
    expect(await page.get(textKey((await versionsOf(tab))[0]!.id))).toBe(before);
  });

  it('waits for a press in progress to end', async () => {
    let pressed = false;
    const setup = await withVersion({ pressed: () => pressed });
    const { tab, version } = setup;
    pressed = true;
    const before = await stateOf(setup);
    const result = await tab.files.versions.restore(version);
    expect(result).toEqual(failed('version.press'));
    expect(sentence(result)).toBe('Finish what you are drawing or typing, then restore again.');
    expect(await stateOf(setup)).toEqual(before);
    pressed = false;
    const id = Object.keys(shown(tab.editor).nodes)[0]!;
    const gesture = tab.editor.beginGesture()!;
    gesture.update(nudge(id));
    expect(await tab.files.versions.restore(version)).toEqual(failed('version.press'));
    gesture.commit();
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
  });

  it('leaves a conflict one, until "Save this version" stores the restored document', async () => {
    const { page, tab, version, text } = await withVersion();
    const theirs = drawnText(6);
    await page.put('default', theirs);
    draw(tab.editor, 60);
    await tab.files.flush();
    expect(host.offersOverwrite(tab.files.status())).toBe(true);
    const mine = textOf(tab.editor);
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    await tab.files.flush();
    expect(await page.get('default')).toBe(theirs);
    expect(host.offersOverwrite(tab.files.status())).toBe(true);
    expect(await page.get(textKey((await versionsOf(tab))[0]!.id))).toBe(mine);
    await tab.files.overwrite();
    expect(await page.get('default')).toBe(text);
  });

  it('meets a conflict with another tab at the restored document’s save', async () => {
    const { page, tab, version } = await withVersion();
    const other = await page.tab();
    draw(other.editor, 500);
    await other.files.flush();
    const theirs = await page.get('default');
    expect(await tab.files.versions.restore(version)).toEqual({ ok: true });
    await tab.files.flush();
    expect(await page.get('default')).toBe(theirs);
    expect(host.offersOverwrite(tab.files.status())).toBe(true);
  });

  it('runs one request at a time, in every pair', async () => {
    const requests: Record<string, (setup: Setup) => Promise<{ ok: boolean; code?: string }>> = {
      add: ({ tab }) => tab.files.versions.add('Pair'),
      restore: ({ tab, version }) => tab.files.versions.restore(version),
      open: ({ tab, version }) => tab.files.versions.open(version),
      create: ({ tab }) => tab.files.create(),
      openText: ({ tab }) => tab.files.openText(drawnText(7), 'x.json'),
      change: ({ tab }) => tab.files.open('other'),
      remove: ({ tab, version }) => tab.files.versions.remove(version.id),
    };
    for (const [one, first] of Object.entries(requests)) {
      for (const [two, second] of Object.entries(requests)) {
        const setup = await withVersion();
        await setup.page.put('other', drawnText(9));
        const [a, b] = await Promise.all([first(setup), second(setup)]);
        expect([one, two, a.ok, b.code]).toEqual([one, two, true, 'file.busy']);
        // The files do not mix: the first one's entry is one of its own states.
        await setup.tab.files.flush();
        expect([1, 3]).toContain(shapesIn(await setup.page.get('default')));
        expect(shapesIn(await setup.page.get('other'))).toBe(9);
        setup.tab.files.dispose();
      }
    }
  });
});

describe('V158-A08 opening, saving, naming and deleting versions', () => {
  it('opens a version as a new file and leaves the earlier one as it is', async () => {
    const { page, tab, version, text } = await withVersion();
    tab.files.rename('default', 'Logo');
    const before = await page.dump();
    expect(await tab.files.versions.open(version)).toEqual({ ok: true });
    await tab.files.flush();
    expect(textOf(tab.editor)).toBe(text);
    expect(tab.names.at(-1)).toBe('Logo (First)');
    expect(await versionsOf(tab)).toEqual([]);
    const after = await page.dump();
    for (const [key, value] of before) expect(after.get(key)).toEqual(value);
    expect(after.size).toBe(before.size + 1);
    // Again: the name is taken.
    await tab.files.open('default');
    await tab.files.versions.open(version);
    expect(tab.names.at(-1)).toBe('Logo (First) 2');
  });

  it('cuts the new name at 100 characters', async () => {
    const { tab, version } = await withVersion();
    tab.files.rename('default', 'L'.repeat(100));
    await tab.files.versions.open(version);
    expect(tab.names.at(-1)).toBe(`${'L'.repeat(100)} 2`);
  });

  it('asks first when work is not saved; "Leave" then opens it', async () => {
    const { page, tab, version, text } = await withVersion();
    const theirs = drawnText(8);
    await page.put('default', theirs);
    draw(tab.editor, 60);
    const before = await page.dump();
    const asked = await tab.files.versions.open(version);
    if (asked.ok || asked.code !== 'file.unsaved') throw new Error('did not ask');
    // Cancel: nothing has changed.
    expect(shapes(tab.editor)).toBe(4);
    expect(await page.dump()).toEqual(before);
    expect(await tab.files.versions.open(version, asked.document)).toEqual({ ok: true });
    expect(textOf(tab.editor)).toBe(text);
    expect(await page.get('default')).toBe(theirs);
  });

  it('works while the entry on screen is damaged', async () => {
    const page = browser();
    await page.put('default', DAMAGED);
    await page.putVersion('a', drawnText(2));
    const tab = await page.tab();
    const version = await versionNamed(tab, 'Name a');
    expect(await tab.files.versions.open(version)).toEqual({ ok: true });
    expect(shapes(tab.editor)).toBe(2);
    expect(await page.get('default')).toBe(DAMAGED);
  });

  it('changes nothing when the version cannot be read or the editor refuses it', async () => {
    const setup = await withVersion();
    const { page, tab, version } = setup;
    const refuse = vi
      .spyOn(tab.editor, 'execute')
      .mockReturnValueOnce({ ok: false, code: 'document.unknown-custom-type', path: '' });
    const before = await stateOf(setup);
    expect(await tab.files.versions.open(version)).toEqual(failed('document.unknown-custom-type'));
    refuse.mockRestore();
    await page.put(textKey(version.id), 'x');
    expect(await tab.files.versions.open(version)).toEqual(failed('envelope.malformed-json'));
    await page.put(textKey(version.id), before.dump.get(JSON.stringify(textKey(version.id))));
    expect(await stateOf(setup)).toEqual(before);
    expect(await filesOf(tab)).toHaveLength(1);
  });

  it('says that a version another tab removed is gone, for every button', async () => {
    const { page, tab, version } = await withVersion();
    const other = await page.tab();
    expect(await other.files.versions.remove(version.id)).toEqual({ ok: true });
    const { versions } = tab.files;
    for (const result of [
      await versions.restore(version),
      await versions.open(version),
      await versions.download(version),
      await versions.rename(version.id, 'New'),
      await versions.remove(version.id),
    ]) {
      expect(result).toEqual(failed('persistence.version-missing'));
      expect(sentence(result)).toBe('This version is no longer in this browser.');
    }
  });

  it('saves the text as stored, under the names of the file and the version', async () => {
    const { page, tab, version, text } = await withVersion();
    tab.files.rename('default', 'Lo/go');
    expect(await tab.files.versions.download(version)).toEqual({
      ok: true,
      text,
      fileName: 'Lo-go - First.vstudio.json',
    });
    const newer = `${newerText()}  `;
    await page.putVersion('newer', newer, { formatRevision: 999 });
    await page.putVersion('damaged', 'not an envelope', { name: 7 });
    const listed = await versionsOf(tab);
    for (const [id, stored] of [
      ['newer', newer],
      ['damaged', 'not an envelope'],
    ] as const) {
      const row = listed.find((each) => each.id === id)!;
      expect(await tab.files.versions.download(row)).toEqual({
        ok: true,
        text: stored,
        fileName: 'Lo-go - version.vstudio.json',
      });
    }
    await page.put(textKey(version.id), 5);
    expect(await tab.files.versions.download(version)).toEqual(
      failed('persistence.version-damaged'),
    );
  });

  it('renames by the rules of a file, and deletes', async () => {
    const { page, tab, version } = await withVersion();
    const { versions } = tab.files;
    expect(await versions.rename(version.id, '  Logo  ')).toEqual({ ok: true });
    expect(await versionNamed(tab, 'Logo')).toEqual({ ...version, name: 'Logo' });
    expect(await versions.rename(version.id, '   ')).toEqual({ ok: true });
    await versionNamed(tab, 'Logo');
    expect(await versions.rename(version.id, 'x'.repeat(120))).toEqual({ ok: true });
    await versionNamed(tab, 'x'.repeat(100));
    await page.putVersion('newer', newerText(), { formatRevision: 999 });
    const refused = await versions.remove('newer');
    expect(refused).toEqual(failed('persistence.version-newer'));
    expect(sentence(refused)).toBe('Saved by a newer version of Vector Studio');
    expect(await versions.remove(version.id)).toEqual({ ok: true });
    expect((await versionsOf(tab)).map(({ id }) => id)).toEqual(['newer']);
  });

  it('reports a list that cannot be read', async () => {
    const factory = {
      open: () => {
        throw new Error('SecurityError');
      },
    } as unknown as IDBFactory;
    const files = filesModule.attachStoredFiles(createEditor(), {
      indexedDB: factory,
      databaseName: 'none',
      records: {
        get: () => ({}),
        update: () => false,
        remove: () => undefined,
        tabFile: () => null,
        setTabFile: () => undefined,
      },
    });
    await files.ready;
    expect(await files.versions.list()).toEqual(failed('persistence.unavailable'));
    expect(files.versions.available()).toBe(false);
    files.dispose();
  });
});

describe('V158-H1 what the dialog shows', () => {
  it.each([
    [0, '0 kB'],
    [1, '1 kB'],
    [1001, '2 kB'],
    [999_000, '999 kB'],
    [999_500, '1.0 MB'],
    [20_400_000, '20.4 MB'],
    [999_949_999, '999.9 MB'],
    [2_500_000_000, '2.5 GB'],
  ])('writes %i bytes as %s', (bytes, text) => {
    expect(sizeText(bytes)).toBe(text);
  });

  it('counts two bytes a code unit, and names the room when the browser does', () => {
    const rows = [{ bytes: 3000 }, { bytes: 4000 }];
    const own = 'These versions use 14 kB in this browser. A file keeps at most 50.';
    expect(versionsRoomText(rows, {})).toBe(own);
    expect(versionsRoomText(rows, { usage: 3 })).toBe(own);
    expect(versionsRoomText(rows, { usage: 3_000_000, quota: 2_000_000_000 })).toBe(
      `${own} This site uses 3.0 MB of the 2.0 GB the browser gives it.`,
    );
  });

  it.each([
    ['document.newer-version', 'newer', 'Saved by a newer version of Vector Studio'],
    ['envelope.newer-version', 'newer', 'Saved by a newer version of Vector Studio'],
    ['persistence.version-damaged', 'damaged', 'This version cannot be read'],
    ['envelope.malformed-json', 'damaged', 'This version cannot be read: envelope.malformed-json'],
    // The editor's own refusal: the version itself can be read.
    ['document.unknown-custom-type', null, 'That did not work: document.unknown-custom-type'],
    ['document.invalid-custom-data', null, 'That did not work: document.invalid-custom-data'],
    ['persistence.read-failed', null, 'That did not work: persistence.read-failed'],
    ['persistence.version-missing', null, 'This version is no longer in this browser.'],
  ])('tells a refused text from another failure: %s', (code, state, text) => {
    expect(textRefusal(code)).toBe(state);
    expect(sentence({ ok: false, code, path: '' } as { ok: boolean })).toBe(text);
  });
});
