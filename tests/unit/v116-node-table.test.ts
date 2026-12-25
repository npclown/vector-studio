import { createCounterIdSource, createEditor, type Command } from '@vector-studio/editor-core';
import type { DocumentV8, NodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import { Draft } from '../../packages/editor-core/src/draft.js';
import { ExpansionCache, expansionFailure } from '../../packages/editor-core/src/expansion.js';
import { NodeTable } from '../../packages/editor-core/src/node-table.js';

// V-116 (docs/evidence/v116/record.md): a draft no longer copies the node record when it starts.
// `NodeTable` must read, iterate and write out exactly as the Map it replaces, and a finished
// document must be frozen as before.

const KEYS = ['a', 'b', 'c', 'd', 'e', '7', '3', '__proto__', 'toString', 'n-1', 'n-2'];

function node(id: string, mark: number): NodeV8 {
  return { id, name: `${id}/${mark}` } as unknown as NodeV8;
}

/** A base record with own keys only, "__proto__" among them. */
function record(keys: readonly string[]): Record<string, NodeV8> {
  return Object.fromEntries(keys.map((key) => [key, node(key, 0)]));
}

/** A small deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('V-116 NodeTable behaves as a Map of the record', () => {
  it('matches a Map after random writes, in reads, order and the written record', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = random(seed);
      const pick = () => KEYS[Math.floor(next() * KEYS.length)]!;
      const base = Object.freeze(record(KEYS.filter(() => next() < 0.6)));
      const table = new NodeTable(base);
      const map = new Map(Object.entries(base));
      const steps = Math.floor(next() * 12);
      for (let step = 1; step <= steps; step += 1) {
        const key = pick();
        if (next() < 0.35) {
          table.delete(key);
          map.delete(key);
        } else {
          const value = node(key, step);
          table.set(key, value);
          map.set(key, value);
        }
      }
      for (const key of KEYS) {
        expect(table.get(key), `seed ${seed} get ${key}`).toBe(map.get(key));
        expect(table.has(key), `seed ${seed} has ${key}`).toBe(map.has(key));
      }
      expect([...table], `seed ${seed} entries`).toEqual([...map]);
      expect([...table.keys()]).toEqual([...map.keys()]);
      expect([...table.values()]).toEqual([...map.values()]);
      const written = table.toRecord();
      const expected = Object.fromEntries(map);
      expect(Object.keys(written), `seed ${seed} key order`).toEqual(Object.keys(expected));
      for (const key of Object.keys(expected)) expect(written[key]).toBe(expected[key]);
      expect(Object.getPrototypeOf(written)).toBe(Object.prototype);
      expect(Object.hasOwn(written, '__proto__')).toBe(map.has('__proto__'));
    }
  });

  it('reads as a Map does between writes, so a read never keeps an older node', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = random(seed);
      const pick = () => KEYS[Math.floor(next() * KEYS.length)]!;
      const base = Object.freeze(record(KEYS.filter(() => next() < 0.7)));
      const table = new NodeTable(base);
      const map = new Map(Object.entries(base));
      for (let step = 1; step <= 40; step += 1) {
        const key = pick();
        const roll = next();
        if (roll < 0.2) {
          table.delete(key);
          map.delete(key);
        } else if (roll < 0.5) {
          const value = node(key, step);
          table.set(key, value);
          map.set(key, value);
        }
        // Reads of every key after each step: the ones before a write must not show after it.
        for (const each of KEYS) {
          // 132,000 keys, two reads each: an `expect` for each read takes seconds, so only a
          // difference gets one, on the values read here (a second read could differ).
          const got = table.get(each);
          const had = table.has(each);
          if (got !== map.get(each) || had !== map.has(each)) {
            const at = `seed ${seed} step ${step} ${each}`;
            expect(got, `${at} get`).toBe(map.get(each));
            expect(had, `${at} has`).toBe(map.has(each));
          }
        }
      }
      expect([...table], `seed ${seed} entries`).toEqual([...map]);
      expect(Object.keys(table.toRecord())).toEqual(Object.keys(Object.fromEntries(map)));
    }
  });

  it('gives the written node after a read, nothing after a delete, and the new one set again', () => {
    const base = Object.freeze(record(['a', 'b']));
    const table = new NodeTable(base);
    expect(table.get('a')).toBe(base.a);
    const second = node('a', 1);
    table.set('a', second);
    expect(table.get('a')).toBe(second);
    table.delete('a');
    expect(table.get('a')).toBeUndefined();
    expect(table.has('a')).toBe(false);
    const third = node('a', 2);
    table.set('a', third);
    expect(table.get('a')).toBe(third);
    expect([...table.keys()]).toEqual(['b', 'a']);
    expect(table.get('toString')).toBeUndefined();
    expect(table.get('toString')).toBeUndefined();
  });

  it('shows a write made during a walk as a Map does', () => {
    const base = record(['a', 'b', 'c']);
    const table = new NodeTable(base);
    const map = new Map(Object.entries(base));
    const walk = (target: NodeTable | Map<string, NodeV8>) => {
      const seen: string[] = [];
      for (const [id, value] of target) {
        seen.push(`${id}:${(value as unknown as { name: string }).name}`);
        if (id === 'a') {
          target.set('c', node('c', 1));
          target.set('z', node('z', 1));
          target.delete('b');
        }
      }
      return seen;
    };
    expect(walk(table)).toEqual(walk(map));
  });

  it('leaves the base record as it was', () => {
    const base = record(['a', 'b']);
    const before = { ...base };
    const table = new NodeTable(base);
    table.set('a', node('a', 1));
    table.delete('b');
    table.set('c', node('c', 1));
    table.toRecord();
    expect(base).toEqual(before);
    expect(Object.keys(base)).toEqual(['a', 'b']);
  });
});

function deeplyFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(deeplyFrozen);
}

describe('V-116 a finished document stays frozen and shares its unchanged nodes', () => {
  const frame = { x: 10, y: 20, width: 30, height: 40 };

  function scene() {
    const target = createEditor({ ids: createCounterIdSource('n') });
    const run = (command: Command) => {
      const result = target.execute(command);
      if (!result.ok) throw new Error(`${command.type}: ${result.code}`);
      return result.ids;
    };
    const a = run({ type: 'createRectangle', frame, name: 'A' })[0]!;
    const b = run({ type: 'createRectangle', frame, name: 'B' })[0]!;
    return { target, run, a, b };
  }

  it('shows the node of each step after a command, an undo and a redo', () => {
    const { target, run, a, b } = scene();
    const xOf = (id: string) => target.getSnapshot().document.nodes[id]?.frame.x;
    for (let step = 1; step <= 3; step += 1) {
      // Each command reads the node it moves before it writes it.
      run({ type: 'setFrames', frames: [{ id: a, frame: { ...frame, x: 100 * step } }] });
      expect(xOf(a)).toBe(100 * step);
      expect(xOf(b)).toBe(10);
    }
    run({ type: 'undo' });
    expect(xOf(a)).toBe(200);
    run({ type: 'setFrames', frames: [{ id: b, frame: { ...frame, x: 7 } }] });
    expect(xOf(a)).toBe(200);
    run({ type: 'undo' });
    run({ type: 'undo' });
    expect(xOf(a)).toBe(100);
    run({ type: 'redo' });
    run({ type: 'redo' });
    expect(xOf(a)).toBe(200);
    expect(xOf(b)).toBe(7);
    run({ type: 'deleteNodes', ids: [a] });
    expect(xOf(a)).toBeUndefined();
    run({ type: 'undo' });
    expect(xOf(a)).toBe(200);
  });

  it('freezes every level after a create, a change and a delete', () => {
    const { target, run, a, b } = scene();
    expect(deeplyFrozen(target.getSnapshot().document)).toBe(true);
    const before = target.getSnapshot().document;
    run({ type: 'setFrames', frames: [{ id: a, frame: { ...frame, x: 50 } }] });
    const moved = target.getSnapshot().document;
    expect(deeplyFrozen(moved)).toBe(true);
    expect(moved.nodes[b]).toBe(before.nodes[b]);
    expect(moved.nodes[a]).not.toBe(before.nodes[a]);
    expect(Object.keys(moved.nodes)).toEqual(Object.keys(before.nodes));
    run({ type: 'deleteNodes', ids: [a] });
    const deleted = target.getSnapshot().document;
    expect(deeplyFrozen(deleted)).toBe(true);
    expect(Object.keys(deleted.nodes)).toEqual([b]);
    // The earlier documents, which the history holds, are untouched.
    expect(Object.keys(moved.nodes)).toEqual(Object.keys(before.nodes));
  });

  it('freezes every node of a base that was not frozen', () => {
    const { target, a } = scene();
    const loose = JSON.parse(JSON.stringify(target.getSnapshot().document)) as DocumentV8;
    const draft = new Draft(loose);
    draft.set({ ...loose.nodes[a]!, name: 'renamed' });
    expect(deeplyFrozen(draft.document())).toBe(true);
  });

  it('still checks an instance added to a document that had none', () => {
    const { target, run, a } = scene();
    const symbol = run({ type: 'createSymbol', ids: [a] })[0]!;
    const without = target.getSnapshot().document;
    const instance = run({ type: 'createInstance', symbol })[0]!;
    const withOne = target.getSnapshot().document;
    expect(withOne.nodes[instance]!.type).toBe('instance');
    const cache = new ExpansionCache();
    // The first call remembers that `without` holds no instance; the second is told its base.
    expect(expansionFailure(without, cache)).toBeNull();
    expect(cache.computed).toBe(0);
    expect(
      expansionFailure(withOne, cache, { base: without, touched: [instance, symbol] }),
    ).toBeNull();
    expect(cache.computed).toBeGreaterThan(0);
    // A document with an instance is never remembered as one without: asked again, and for a
    // document made from it by an edit of another layer, the check still runs.
    const second = new ExpansionCache();
    expect(expansionFailure(withOne, second)).toBeNull();
    expect(second.computed).toBeGreaterThan(0);
    const other = run({ type: 'createRectangle', frame, name: 'C' })[0]!;
    const third = new ExpansionCache();
    expect(
      expansionFailure(target.getSnapshot().document, third, { base: withOne, touched: [other] }),
    ).toBeNull();
    expect(third.computed).toBeGreaterThan(0);
    // Removing it again is seen too: the document after is one without instances.
    run({ type: 'deleteNodes', ids: [instance] });
    const again = new ExpansionCache();
    expect(expansionFailure(target.getSnapshot().document, again)).toBeNull();
    expect(again.computed).toBe(0);
  });
});
