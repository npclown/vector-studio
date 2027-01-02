// V-182 contract (docs/plans/viz-v182-file-previews-contract.md): when a preview is made and of
// what (V182-A3), that no failure of it reaches a file (A4), and its order, delete, undo and
// clean-up (A5). The pictures here are texts that name what was on the canvas.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createEditor, type Command, type Editor } from '@vector-studio/editor-core';
import { OBJECT_STORE_NAME } from '@vector-studio/persistence-idb';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import type * as RecordsModule from '../../apps/next-host/src/v66-file-records';
import type * as FilesModule from '../../apps/next-host/src/v66-stored-files';
import type * as PreviewsModule from '../../apps/next-host/src/v182-file-previews';

const source = (name: string) =>
  path.join(path.resolve(import.meta.dirname, '../..'), `apps/next-host/src/${name}`);
const { createFileRecords } = (await import(source('v66-file-records.ts'))) as typeof RecordsModule;
const { attachStoredFiles } = (await import(source('v66-stored-files.ts'))) as typeof FilesModule;
const { browserPreviewStore } = (await import(
  source('v182-file-previews.ts')
)) as typeof PreviewsModule;

type Files = FilesModule.StoredFiles;
type Store = PreviewsModule.PreviewStore;
type Paint = typeof PreviewsModule.paintPreview;
const DB = 'v182';
const PREVIEWS = `${DB}-previews`;

/** Lets every promise and database request that can end do so. */
const settle = async () => {
  for (let round = 0; round < 12; round += 1) await new Promise((next) => setImmediate(next));
};

/** One clock for the autosave, the view and the previews. */
function clock() {
  let time = 100_000;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => time,
    timers: {
      set(run: () => void, ms: number): unknown {
        timers.set((next += 1), { at: time + ms, run });
        return next;
      },
      clear: (handle: unknown) => void timers.delete(handle as number),
    },
    /** Moves the time on, running what is due in order. */
    async pass(ms: number) {
      const end = time + ms;
      await settle();
      for (;;) {
        const due = [...timers].filter(([, { at }]) => at <= end).sort((a, b) => a[1].at - b[1].at);
        if (due.length === 0) break;
        const [id, { at, run }] = due[0]!;
        timers.delete(id);
        time = Math.max(time, at);
        run();
        await settle();
      }
      time = end;
    },
  };
}

function storage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

/** All of an object store of `factory`, or null when the database is not there. */
async function dump(factory: IDBFactory, database: string, name: string) {
  if (!(await factory.databases()).some((each) => each.name === database)) return null;
  return new Promise<Map<string, unknown>>((resolve, reject) => {
    const opening = factory.open(database);
    opening.onerror = () => reject(new Error('open'));
    opening.onsuccess = () => {
      const store = opening.result.transaction(name).objectStore(name);
      const keys = store.getAllKeys();
      const values = store.getAll() as IDBRequest<unknown[]>;
      values.onsuccess = () => {
        opening.result.close();
        resolve(
          new Map(keys.result.map((key, at) => [JSON.stringify(key), values.result[at]] as const)),
        );
      };
    };
  });
}

/** What the picture shows: the widths of the shapes on the page. */
const widths = (editor: Editor) => {
  const { document, activePage } = editor.getSnapshot();
  return document.pages
    .find(({ id }) => id === activePage)!
    .children.map((id) => document.nodes[id]!)
    .map((node) => ('frame' in node ? node.frame.width : 0))
    .join(' ');
};
const ok = (editor: Editor, command: Command) => {
  const result = editor.execute(command);
  if (!result.ok) throw new Error(result.code);
};
const draw = (editor: Editor, width: number) =>
  ok(editor, { type: 'createRectangle', frame: { x: 0, y: 0, width, height: 10 } });

const open: Files[] = [];
afterEach(() => open.splice(0).forEach((files) => files.dispose()));

function browser() {
  const factory = new IDBFactory();
  const local = storage();
  const time = clock();
  const tab = async (
    options: {
      store?: Store;
      paint?: Paint;
      session?: ReturnType<typeof storage>;
      estranged?: boolean;
    } = {},
  ) => {
    const { session = storage() } = options;
    const editor = createEditor();
    const state = { pressed: false };
    const painted: string[] = [];
    const paint: Paint = async (from, beforePaint) => {
      const shown = widths(from);
      await beforePaint();
      painted.push(shown);
      return new Blob([shown]);
    };
    const files = attachStoredFiles(editor, {
      indexedDB: factory,
      databaseName: DB,
      records: createFileRecords(
        () => local,
        () => session,
      ),
      timers: time.timers,
      now: time.now,
      previewNow: time.now,
      pressed: () => state.pressed,
      paintPreview: options.paint ?? paint,
      ...(options.store === undefined ? {} : { previewStore: options.store }),
    });
    open.push(files);
    await settle();
    await files.ready;
    return { editor, files, painted, state, session };
  };
  const pictures = async () => {
    const stored = (await dump(factory, PREVIEWS, 'previews')) ?? new Map<string, unknown>();
    const out: Record<string, string> = {};
    for (const [key, value] of stored) {
      out[JSON.parse(key) as string] = await (value as { image: Blob }).image.text();
    }
    return out;
  };
  const entries = () => dump(factory, DB, OBJECT_STORE_NAME);
  const key = async (files: Files, name?: string) => {
    const listed = await files.list();
    if (!listed.ok) throw new Error(listed.code);
    return listed.files.find((file) => (name === undefined ? file.current : file.name === name))!
      .key;
  };
  return { factory, local, time, tab, pictures, entries, key };
}

describe('V182-A3 when the person pauses', () => {
  it('makes one after 5 s of quiet, and none again without a change', async () => {
    const { time, tab, pictures } = browser();
    const { editor, painted } = await tab();
    draw(editor, 11);
    await time.pass(4_900);
    expect(painted).toEqual([]);
    await time.pass(300);
    expect(painted).toEqual(['11']);
    expect(await pictures()).toEqual({ default: '11' });
    await time.pass(600_000);
    expect(painted).toHaveLength(1);
  });

  it('waits while anything happens, a moved view included', async () => {
    const { time, tab } = browser();
    const { editor, painted } = await tab();
    draw(editor, 11);
    for (let step = 1; step <= 5; step += 1) {
      await time.pass(3_000);
      editor.execute({
        type: 'setViewport',
        camera: { position: { x: step, y: 0 }, zoom: 1 },
      });
    }
    expect(painted).toEqual([]);
    await time.pass(5_200);
    expect(painted).toEqual(['11']);
  });

  it('keeps 60 s between two of one file, and not for the next file', async () => {
    const { time, tab } = browser();
    const { editor, files, painted } = await tab();
    draw(editor, 11);
    await time.pass(5_200);
    draw(editor, 12);
    await time.pass(50_000);
    expect(painted).toEqual(['11']);
    await time.pass(11_000);
    expect(painted).toEqual(['11', '11 12']);
    expect(await files.create()).toEqual({ ok: true });
    draw(editor, 13);
    await time.pass(6_000);
    expect(painted).toEqual(['11', '11 12', '13']);
  });

  it('gives a file without a picture one after it is opened, without an edit', async () => {
    const { factory, time, tab, pictures } = browser();
    const first = await tab();
    draw(first.editor, 11);
    await first.files.flush();
    first.files.dispose();
    expect((await factory.databases()).map(({ name }) => name)).toEqual([DB]);
    const second = await tab({ session: first.session });
    await time.pass(5_200);
    expect(second.painted).toEqual(['11']);
    expect(await pictures()).toEqual({ default: '11' });
  });

  it('follows a change of page alone', async () => {
    const { time, tab } = browser();
    const { editor, painted } = await tab();
    draw(editor, 11);
    await time.pass(5_200);
    expect(editor.execute({ type: 'addPage' }).ok).toBe(true);
    const other = editor.getSnapshot().document.pages.at(-1)!.id;
    editor.execute({ type: 'setActivePage', id: other });
    await time.pass(61_000);
    expect(painted).toEqual(['11', '']);
  });

  it('waits for a press that holds the save and the picture, without a further event', async () => {
    const { time, tab } = browser();
    const { editor, files, painted, state } = await tab();
    draw(editor, 11);
    state.pressed = true;
    await time.pass(20_000);
    expect(painted).toEqual([]);
    state.pressed = false;
    files.release();
    await time.pass(7_000);
    expect(painted).toEqual(['11']);
  });

  it('takes nothing from the document during a press', async () => {
    const { time, tab } = browser();
    let taken = 0;
    const { editor, files, state } = await tab({
      paint: () => Promise.resolve(((taken += 1), null)),
    });
    draw(editor, 11);
    await files.flush();
    state.pressed = true;
    await time.pass(20_000);
    expect(taken).toBe(0);
    state.pressed = false;
    await time.pass(1_100);
    expect(taken).toBe(1);
  });

  it('does not repeat a failed try until something changes', async () => {
    const { time, tab, pictures } = browser();
    let tries = 0;
    const { editor } = await tab({
      paint: () => Promise.reject(new Error(`no canvas ${(tries += 1)}`)),
    });
    draw(editor, 11);
    await time.pass(300_000);
    expect(tries).toBe(1);
    draw(editor, 12);
    await time.pass(300_000);
    expect(tries).toBe(2);
    expect(await pictures()).toEqual({});
  });

  it('makes none after dispose, one being painted included', async () => {
    const { time, tab, pictures } = browser();
    const { editor, files, painted } = await tab();
    draw(editor, 11);
    await files.flush();
    files.previews.update();
    files.dispose();
    await time.pass(60_000);
    expect(painted).toEqual([]);
    expect(await pictures()).toEqual({});
  });
});

describe('V182-A3 only of stored work', () => {
  it.each(['a page change alone', 'an edit since undone'])(
    'none after a conflict met by %s',
    async (met) => {
      const { local, time, tab, pictures } = browser();
      const one = await tab();
      draw(one.editor, 11);
      ok(one.editor, { type: 'addPage' });
      await one.files.flush();
      const two = await tab();
      draw(one.editor, 12);
      await one.files.flush();
      one.files.previews.update();
      if (met === 'a page change alone') {
        const other = two.editor.getSnapshot().document.pages[1]!.id;
        ok(two.editor, { type: 'setActivePage', id: other });
      } else draw(two.editor, 99);
      await two.files.flush();
      expect(two.files.status()).toMatchObject({ code: 'persistence.conflict' });
      if (met !== 'a page change alone') ok(two.editor, { type: 'undo' });
      expect(two.files.unsaved()).toBe(false);
      // The `used` time is put back, so that the conflict alone has to hold the picture.
      const record = 'vector-studio-next-host:file:default';
      local.setItem(
        record,
        JSON.stringify({ ...(JSON.parse(local.getItem(record)!) as object), used: 0 }),
      );
      two.files.previews.update();
      await time.pass(61_000);
      expect(two.painted).toEqual([]);
      expect(await pictures()).toEqual({ default: '11 12' });
    },
  );

  it('none of unsaved work, nor of a blank file without an entry', async () => {
    const { time, tab, pictures } = browser();
    const { editor, files, painted } = await tab();
    files.previews.update();
    await time.pass(200);
    expect(painted).toEqual([]);
    draw(editor, 11);
    await files.flush();
    draw(editor, 12);
    files.previews.update();
    await time.pass(150);
    expect(painted).toEqual([]);
    expect(await pictures()).toEqual({});
  });

  it('keeps a picture that this tab saves over while it is made', async () => {
    const { time, tab, pictures } = browser();
    const { editor, files } = await tab();
    draw(editor, 11);
    await files.flush();
    files.previews.update();
    draw(editor, 12);
    await time.pass(10);
    await files.flush();
    await time.pass(200);
    expect(await pictures()).toEqual({ default: '11' });
  });

  it('keeps one of a file that this tab leaves and opens again at once', async () => {
    const { time, tab, pictures } = browser();
    const { editor, files } = await tab();
    draw(editor, 11);
    await files.create();
    await settle();
    await time.pass(10);
    expect(await files.open('default')).toEqual({ ok: true });
    await time.pass(200);
    expect(await pictures()).toMatchObject({ default: '11' });
  });

  it('drops one when another tab saves before this one opens the file again', async () => {
    const { time, tab, pictures } = browser();
    const one = await tab();
    draw(one.editor, 11);
    await one.files.flush();
    const two = await tab();
    await one.files.create();
    await time.pass(10);
    draw(two.editor, 12);
    await two.files.flush();
    await time.pass(10);
    expect(await one.files.open('default')).toEqual({ ok: true });
    draw(one.editor, 13);
    await one.files.flush();
    await time.pass(200);
    expect(one.painted).toContain('11');
    expect((await pictures()).default).toBeUndefined();
  });

  it('none over the picture of a tab that saved meanwhile', async () => {
    const { time, tab, pictures } = browser();
    const one = await tab();
    draw(one.editor, 11);
    await one.files.flush();
    const two = await tab();
    await time.pass(1);
    draw(one.editor, 12);
    await one.files.flush();
    await time.pass(5_200);
    expect(two.painted).toEqual([]);
    two.files.previews.update();
    await time.pass(200);
    expect(two.painted).toEqual([]);
    expect(await pictures()).toEqual({ default: '11 12' });
  });

  it('none when another tab saves while this one is painting', async () => {
    const { time, tab, pictures } = browser();
    const one = await tab();
    draw(one.editor, 11);
    await one.files.flush();
    const two = await tab();
    two.files.previews.update();
    await time.pass(10);
    draw(one.editor, 12);
    await one.files.flush();
    await time.pass(1_000);
    expect(two.painted).toEqual(['11']);
    expect(await pictures()).toEqual({});
  });

  it('none after a failed restore', async () => {
    const { factory, time, tab } = browser();
    const first = await tab();
    draw(first.editor, 11);
    await first.files.flush();
    first.files.dispose();
    await new Promise<void>((resolve) => {
      const opening = factory.open(DB);
      opening.onsuccess = () => {
        const tx = opening.result.transaction(OBJECT_STORE_NAME, 'readwrite');
        tx.objectStore(OBJECT_STORE_NAME).put('{', 'default');
        tx.oncomplete = () => {
          opening.result.close();
          resolve();
        };
      };
    });
    const { editor, files, painted } = await tab();
    expect(files.status()).toMatchObject({ state: 'error', stage: 'restore' });
    draw(editor, 12);
    await time.pass(61_000);
    expect(painted).toEqual([]);
  });
});

describe('V182-A3 when another file takes its place', () => {
  it('pictures the left document under its own key, later than the switch', async () => {
    const { time, tab, pictures, key } = browser();
    const { editor, files, painted } = await tab();
    draw(editor, 11);
    expect(await files.create()).toEqual({ ok: true });
    await settle();
    expect(painted).toEqual([]);
    draw(editor, 12);
    await time.pass(150);
    expect(painted).toEqual(['11']);
    const other = await key(files);
    expect(await files.open('default')).toEqual({ ok: true });
    await time.pass(150);
    expect(await pictures()).toEqual({ default: '11', [other]: '12' });
  });

  it('holds the painting for a press until 100 ms after its release', async () => {
    const { time, tab } = browser();
    const { editor, files, painted, state } = await tab();
    draw(editor, 11);
    await files.create();
    state.pressed = true;
    await time.pass(950);
    expect(painted).toEqual([]);
    state.pressed = false;
    files.release();
    await time.pass(95);
    expect(painted).toEqual([]);
    await time.pass(200);
    expect(painted).toEqual(['11']);
  });

  it('holds it also after a press between two looks', async () => {
    const { time, tab } = browser();
    const { editor, files, painted } = await tab();
    draw(editor, 11);
    await files.create();
    await time.pass(60);
    files.release();
    await time.pass(95);
    expect(painted).toEqual([]);
    await time.pass(100);
    expect(painted).toEqual(['11']);
  });

  it('tells the open list of each picture as it is made', async () => {
    const { time, tab } = browser();
    const { editor, files } = await tab();
    const told: string[] = [];
    const stop = files.previews.subscribe(({ key }) => told.push(key));
    draw(editor, 11);
    await files.create();
    await time.pass(200);
    expect(told).toEqual(['default']);
    stop();
    draw(editor, 12);
    await files.open('default');
    await time.pass(200);
    expect(told).toEqual(['default']);
  });

  it('makes none when the work is given up', async () => {
    const { time, tab, pictures } = browser();
    const one = await tab();
    draw(one.editor, 11);
    await one.files.flush();
    const two = await tab();
    draw(one.editor, 12);
    await one.files.flush();
    draw(two.editor, 99);
    const asked = await two.files.create();
    if (asked.ok || asked.code !== 'file.unsaved') throw new Error('not asked');
    expect(await two.files.create(asked.document)).toEqual({ ok: true });
    await time.pass(200);
    expect(two.painted).toEqual([]);
    expect(await pictures()).toEqual({});
  });
});

describe('V182-A4 failures stay with the pictures', () => {
  const never = <T>() => new Promise<T>(() => {});
  const fail = () => Promise.reject(new Error('no room'));
  const each = (run: () => Promise<never>): Store => ({
    all: run,
    keys: run,
    put: run,
    add: run,
    take: run,
    remove: run,
  });
  const throws = (): never => {
    throw new Error('blocked');
  };

  /** A day with files; answers what each step said and what is stored. */
  async function day(options: { store?: Store; paint?: Paint }) {
    const { tab, entries, key } = browser();
    const { editor, files } = await tab(options);
    const said: unknown[] = [];
    draw(editor, 11);
    await files.flush();
    void files.previews.stored();
    files.previews.update();
    said.push(files.status(), await files.create());
    draw(editor, 12);
    await files.flush();
    said.push(await files.open('default'), await files.create());
    draw(editor, 13);
    await files.flush();
    const removal = await files.askRemoval('default');
    if (!removal.ok) throw new Error(removal.code);
    const removed = await removal.confirm();
    if (!removed.ok || removed.undo === null) throw new Error('not deleted');
    said.push([...(await entries())!.keys()].includes('"default"'), await removed.undo());
    const listed = await files.list();
    said.push(listed.ok && listed.files.map(({ name, stored }) => [name, stored]));
    said.push(await files.open(await key(files, 'Untitled')), widths(editor));
    return { said, stored: [...(await entries())!.values()] };
  }
  /** The random file keys decide the order of the entries, so the values are compared sorted. */
  const plain = ({ said, stored }: Awaited<ReturnType<typeof day>>) => ({
    said,
    stored: stored.map(String).sort(),
  });

  it.each<[string, { store?: Store; paint?: Paint }]>([
    ['a database that refuses', { store: each(fail) }],
    ['one that never answers', { store: each(never) }],
    ['one that throws', { store: each(throws) }],
    ['a painter that rejects', { paint: fail }],
    ['one that never ends', { paint: never }],
    ['one that throws', { paint: throws }],
    ['the real painter without a canvas', {}],
  ])('%s', async (_, options) => {
    const expected = plain(await day({ paint: () => Promise.resolve(null) }));
    expect(expected.said[4]).toBe(false);
    expect(expected.stored).toHaveLength(3);
    expect(plain(await day(options))).toEqual(expected);
  });

  it('a stored value that is no preview leaves the row without one', async () => {
    const good = { image: null, background: 'rgb(1 2 3)' };
    const values = [null, 7, {}, { ...good, image: 'x' }, { ...good, background: 'url(x)' }, good];
    const store: Store = {
      ...each(never),
      all: () => Promise.resolve(new Map(values.map((value, at) => [`f${at}`, value]))),
    };
    const { files } = await browser().tab({ store });
    expect([...(await files.previews.stored())]).toEqual([['f5', good]]);
  });

  it('the host opens no database for them outside the stored files', async () => {
    const page = await readFile(path.resolve(source('.'), '../app/page.tsx'), 'utf8');
    expect(page).not.toContain('v182-file-previews');
  });
});

describe('V182-A5 order, delete, undo and clean-up', () => {
  /** A painter whose pictures end when told to. */
  function slowly() {
    const ends: { shown: string; end: () => void; fail: () => void }[] = [];
    const paint: Paint = (editor) =>
      new Promise((resolve, reject) => {
        const shown = widths(editor);
        ends.push({
          shown,
          end: () => resolve(new Blob([shown])),
          fail: () => reject(new Error('no')),
        });
      });
    return { ends, paint };
  }

  it('keeps the picture started later, and the earlier one if the later fails', async () => {
    const { tab, pictures } = browser();
    const { ends, paint } = slowly();
    const { editor, files } = await tab({ paint });
    for (const width of [11, 12, 13]) {
      draw(editor, width);
      await files.flush();
      files.previews.update();
    }
    expect(ends.map(({ shown }) => shown)).toEqual(['11', '11 12', '11 12 13']);
    ends[2]!.fail();
    ends[1]!.end();
    await settle();
    ends[0]!.end();
    await settle();
    expect(await pictures()).toEqual({ default: '11 12' });
  });

  /** Two files with pictures; the second is on screen. */
  async function pair() {
    const page = browser();
    const one = await page.tab();
    draw(one.editor, 11);
    await one.files.create();
    draw(one.editor, 12);
    await one.files.flush();
    one.files.previews.update();
    await page.time.pass(200);
    const second = await page.key(one.files);
    expect(await page.pictures()).toEqual({ default: '11', [second]: '12' });
    const remove = async () => {
      const removal = await one.files.askRemoval('default');
      if (!removal.ok) throw new Error(removal.code);
      const removed = await removal.confirm();
      if (!removed.ok || removed.undo === null) throw new Error('not deleted');
      return removed.undo;
    };
    return { ...page, one, second, remove };
  }

  it('goes with the file and comes back with Undo, pressed at once or later', async () => {
    const { remove, pictures, second, entries } = await pair();
    const undo = await remove();
    expect(await undo()).toEqual({ ok: true });
    await settle();
    expect(await pictures()).toEqual({ default: '11', [second]: '12' });
    const again = await remove();
    await settle();
    expect(await pictures()).toEqual({ [second]: '12' });
    expect(await again()).toEqual({ ok: true });
    await settle();
    expect(await pictures()).toEqual({ default: '11', [second]: '12' });
    expect([...(await entries())!.keys()].sort()).toEqual(['"default"', JSON.stringify(second)]);
  });

  it('an Undo that meets another tab stores none', async () => {
    const { remove, pictures, second, factory, tab, one } = await pair();
    const session = storage();
    session.setItem('vector-studio-next-host:tab-file', 'default');
    const other = await tab({ session });
    const undo = await remove();
    draw(other.editor, 77);
    await other.files.flush();
    await other.files.overwrite();
    await settle();
    expect(await undo()).toMatchObject({ code: 'persistence.conflict' });
    await settle();
    expect(await pictures()).toEqual({ [second]: '12' });
    // And a picture that is there again stays.
    const own = browserPreviewStore({ indexedDB: factory, databaseName: DB });
    await own.put('default', { image: new Blob(['77']), background: 'rgb(0 0 0)' });
    await own.add('default', { image: new Blob(['11']), background: 'rgb(0 0 0)' });
    expect(await pictures()).toMatchObject({ default: '77' });
    expect(one.files.status().state).toBe('saved');
  });

  it('an Undo waits for the delete of the picture, and leaves one that is there again', async () => {
    const picture = (text: string) => ({ image: new Blob([text]), background: 'rgb(0 0 0)' });
    const kept = new Map<string, unknown>([['default', picture('11')]]);
    let endTake = () => {};
    const store: Store = {
      all: () => Promise.resolve(new Map(kept)),
      keys: () => Promise.resolve([...kept.keys()]),
      put: (key, preview) => Promise.resolve(void kept.set(key, preview)),
      add: (key, preview) => {
        if (!kept.has(key)) kept.set(key, preview);
        return Promise.resolve();
      },
      take: (key) =>
        new Promise((resolve) => {
          endTake = () => {
            const value = kept.get(key);
            kept.delete(key);
            resolve(value);
          };
        }),
      remove: () => Promise.resolve(),
    };
    const { editor, files } = await browser().tab({
      store,
      paint: () => Promise.reject(new Error()),
    });
    draw(editor, 11);
    await files.create();
    const remove = async () => {
      const removal = await files.askRemoval('default');
      if (!removal.ok) throw new Error(removal.code);
      const removed = await removal.confirm();
      if (!removed.ok || removed.undo === null) throw new Error('not deleted');
      await settle();
      return removed.undo;
    };
    const text = () => (kept.get('default') as { image: Blob } | undefined)?.image.text();
    expect(await (await remove())()).toEqual({ ok: true });
    await settle();
    endTake();
    await settle();
    expect(await text()).toBe('11');
    const undo = await remove();
    endTake();
    await settle();
    expect(kept.size).toBe(0);
    kept.set('default', picture('77'));
    expect(await undo()).toEqual({ ok: true });
    await settle();
    expect(await text()).toBe('77');
  });

  it('a delete drops a picture still being made', async () => {
    const { tab, pictures } = browser();
    const { ends, paint } = slowly();
    const { editor, files } = await tab({ paint });
    draw(editor, 11);
    await files.create();
    expect(ends).toHaveLength(1);
    const removal = await files.askRemoval('default');
    if (!removal.ok) throw new Error(removal.code);
    expect((await removal.confirm()).ok).toBe(true);
    ends[0]!.end();
    await settle();
    expect(await pictures()).toEqual({});
  });

  it('cleans up after files that are gone, when the list opens', async () => {
    const { factory, one, pictures, second } = await pair();
    const own = browserPreviewStore({ indexedDB: factory, databaseName: DB });
    await own.put('file-gone', { image: new Blob(['5']), background: 'rgb(0 0 0)' });
    expect([...(await one.files.previews.stored()).keys()]).toContain('file-gone');
    await settle();
    expect(await pictures()).toEqual({ default: '11', [second]: '12' });
  });

  it('lists the files after the pictures, and deletes none when that fails', async () => {
    const removed: (readonly string[])[] = [];
    const page = browser();
    let keys: () => Promise<readonly string[]> = () => Promise.resolve([]);
    const store: Store = {
      all: () => Promise.resolve(new Map()),
      keys: () => keys(),
      put: () => Promise.resolve(),
      add: () => Promise.resolve(),
      take: () => Promise.resolve(null),
      remove: (gone) => Promise.resolve(void removed.push(gone)),
    };
    const { editor, files } = await page.tab({ store });
    // A file that another tab creates while the pictures' keys are read.
    keys = async () => {
      draw(editor, 11);
      await files.flush();
      return ['default', 'file-gone'];
    };
    await files.previews.stored();
    await settle();
    expect(removed).toEqual([['file-gone']]);
    keys = () => {
      page.factory.open = () => {
        throw new Error('refused');
      };
      return Promise.resolve(['default', 'file-gone']);
    };
    await files.previews.stored();
    await settle();
    expect(removed).toHaveLength(1);
  });
});
