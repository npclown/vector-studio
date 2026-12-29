import { parseEnvelope } from '@vector-studio/model';
import { MAX_VERSIONS } from '@vector-studio/persistence-idb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  browser,
  disposeAll,
  draw,
  drawnText,
  shapes,
  textOf,
  versionsOf,
  type Browser,
  type Tab,
} from '../support/v158-browser.js';

// V-158 U2 (docs/plans/viz-v158-named-versions-contract.md), V158-A07: random steps of two tabs
// over one file. What a restore replaced on the canvas is always held by a version, and nothing
// but a delete removes one.

const SEQUENCES = 200;
const STEPS = 30;
const GROUPS = 4;

afterEach(disposeAll);

/** A small generator with a fixed seed (mulberry32). */
function random(seed: number) {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const below = (limit: number): number => Math.floor(next() * limit);
  return { next, below, pick: <T>(all: readonly T[]): T | undefined => all[below(all.length)] };
}

const TEXT = '["version","default","text"';
const INFO = '["version","default","info"';
/** The texts of the file's versions by their key. */
const textsIn = (dump: Map<string, unknown>) =>
  new Map([...dump].filter(([key]) => key.startsWith(TEXT)) as [string, string][]);
const countIn = (dump: Map<string, unknown>) =>
  [...dump.keys()].filter((key) => key.startsWith(INFO)).length;
const keyOf = (id: string) => JSON.stringify(['version', 'default', 'text', id]);

type State = {
  page: Browser;
  one: Tab;
  two: Tab;
  rng: ReturnType<typeof random>;
  /** An Undo put versions back, which passes the limit (V158-P7). */
  putBack: boolean;
  seen: Record<string, number>;
};
/** What a step may have removed: nothing, one version, or the file's all. */
type Removed = Readonly<{ key: string }> | 'all' | null;

const note = ({ seen }: State, what: string): void => {
  seen[what] = (seen[what] ?? 0) + 1;
};

const ONE: Record<string, (state: State) => Promise<Removed>> = {
  async edit({ one, rng }) {
    draw(one.editor, rng.below(1000));
    return Promise.resolve(null);
  },
  async undo({ one }) {
    one.editor.execute({ type: 'undo' });
    return Promise.resolve(null);
  },
  async add(state) {
    const result = await state.one.files.versions.add(`Name ${state.rng.below(9)}`);
    note(state, result.ok ? 'added' : result.code);
    return null;
  },
  async restore(state) {
    const { page, one, rng } = state;
    const version = rng.pick(await versionsOf(one));
    if (version === undefined) return null;
    const before = textOf(one.editor);
    const blank = shapes(one.editor) === 0;
    const wanted = (await page.dump()).get(keyOf(version.id));
    // Sometimes the same tab asks for something else in the same moment.
    const beside = rng.pick(await versionsOf(one))!;
    const [result, removed] = await Promise.all([
      one.files.versions.restore(version),
      rng.next() < 0.3 ? one.files.versions.remove(beside.id) : null,
      rng.next() < 0.3 ? one.timers.run() : null,
    ]);
    if (removed !== null) expect(removed).toMatchObject({ code: 'file.busy' });
    note(state, result.ok ? 'restored' : result.code);
    if (!result.ok) {
      expect(textOf(one.editor)).toBe(before);
      return null;
    }
    expect(textOf(one.editor)).toBe(wanted);
    const held = [...textsIn(await page.dump()).values()].includes(before);
    expect(blank || held).toBe(true);
    if (!blank) note(state, 'held');
    return null;
  },
  async rename({ one, rng }) {
    const version = rng.pick(await versionsOf(one));
    if (version !== undefined) await one.files.versions.rename(version.id, `New ${rng.below(9)}`);
    return null;
  },
  async remove({ one, rng }) {
    const version = rng.pick(await versionsOf(one));
    if (version === undefined) return null;
    expect(await one.files.versions.remove(version.id)).toEqual({ ok: true });
    return { key: keyOf(version.id) };
  },
  async flush({ one }) {
    await one.files.flush();
    return null;
  },
  async overwrite(state) {
    if (state.one.files.status().state === 'error') note(state, 'overwritten');
    await state.one.files.overwrite();
    return null;
  },
};

const TWO: Record<string, (state: State) => Promise<Removed>> = {
  /** A save of the file by the other tab, which is a conflict for the first. */
  async save(state) {
    const { two, rng } = state;
    // Work of the other tab is not what this test looks at, so it is left behind.
    const opened = await two.files.open('default');
    if (!opened.ok && opened.code === 'file.unsaved') {
      await two.files.open('default', opened.document);
    }
    draw(two.editor, 2000 + rng.below(1000));
    await two.files.flush();
    await two.files.overwrite();
    note(state, 'saved elsewhere');
    return null;
  },
  async delete(state) {
    const { page, two, rng } = state;
    const opened = await two.files.open('other');
    if (!opened.ok && opened.code === 'file.unsaved') {
      await two.files.open('other', opened.document);
    }
    const removal = await two.files.askRemoval('default');
    if (!removal.ok) {
      expect(removal.code).toBe('file.missing');
      return null;
    }
    const before = await page.dump();
    const removed = await removal.confirm();
    if (!removed.ok || removed.undo === null) throw new Error('not deleted');
    note(state, 'deleted');
    expect(countIn(await page.dump())).toBe(0);
    if (rng.next() < 0.4) return 'all';
    // The first tab may store the file again, with a version, before the Undo.
    if (rng.next() < 0.5) {
      draw(state.one.editor, rng.below(1000));
      await state.one.files.flush();
      await state.one.files.overwrite();
      await state.one.files.versions.add('Between');
    }
    await removed.undo();
    note(state, 'put back');
    state.putBack = true;
    const after = textsIn(await page.dump());
    for (const [key, text] of textsIn(before)) expect(after.get(key)).toBe(text);
    return null;
  },
};

const WEIGHTED = [
  ...['edit', 'edit', 'edit', 'undo', 'add', 'add', 'restore', 'restore', 'restore', 'restore'],
  ...['rename', 'remove', 'flush', 'flush', 'overwrite', 'save', 'delete'],
];

async function sequence(seed: number, seen: Record<string, number>): Promise<void> {
  const rng = random(seed);
  const page = browser();
  await page.put('default', drawnText(1 + rng.below(3)));
  await page.put('other', drawnText(1));
  if (seed % 2 === 0) {
    const count = 45 + rng.below(5);
    for (let index = 0; index < count; index += 1) {
      await page.putVersion(`old-${index}`, drawnText(1 + (index % 3), index));
    }
  }
  const tabs = { one: await page.tab(), two: await page.tab() };
  // Neither tab has a record yet, so both opened the file.
  const state: State = { page, ...tabs, rng, putBack: false, seen };
  const steps: string[] = [];
  try {
    let before = await page.dump();
    for (let index = 0; index < STEPS; index += 1) {
      const step = rng.pick(WEIGHTED)!;
      steps.push(step);
      const removed = await (ONE[step] ?? TWO[step]!)(state);
      const after = await page.dump();
      const texts = textsIn(after);
      for (const [key, text] of textsIn(before)) {
        if (removed === 'all' || removed?.key === key) expect(texts.has(key)).toBe(false);
        else expect(texts.get(key)).toBe(text);
      }
      if (!state.putBack) expect(countIn(after)).toBeLessThanOrEqual(MAX_VERSIONS);
      for (const text of texts.values()) {
        if (![...textsIn(before).values()].includes(text)) {
          expect(parseEnvelope(text).ok).toBe(true);
        }
      }
      const entry = after.get('"default"');
      if (entry !== undefined) expect(parseEnvelope(entry as string).ok).toBe(true);
      before = after;
    }
  } catch (error) {
    throw new Error(`seed ${seed}, steps ${steps.join(' ')}: ${String(error)}`, { cause: error });
  }
}

describe('V158-A07 random steps of two tabs', () => {
  it.each(Array.from({ length: GROUPS }, (_, group) => group))(
    'lose nothing that was on the canvas, group %i',
    async (group) => {
      const seen: Record<string, number> = {};
      for (let index = 0; index < SEQUENCES / GROUPS; index += 1) {
        await sequence(group * 1000 + index, seen);
        disposeAll();
      }
      // The steps did reach the cases they are for.
      for (const what of [
        'restored',
        'held',
        'added',
        'persistence.version-limit',
        'persistence.no-entry',
        'overwritten',
        'saved elsewhere',
        'deleted',
        'put back',
      ]) {
        expect([what, (seen[what] ?? 0) > 0]).toEqual([what, true]);
      }
    },
    120_000,
  );
});
