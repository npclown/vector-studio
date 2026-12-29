import { validateDocument, type DocumentV8, type NodeV8 } from '@vector-studio/model';
import { expect, it } from 'vitest';
import { mulberry32 } from '../support/boolean-oracle.js';
import { documentOf, ok, textOf } from '../support/v122-nested.js';
import { randomStyled } from '../support/v157-random-styles.js';
import { editorOn, refs } from '../support/v157-styles.js';

// V-157 contract (docs/plans/viz-v157-paste-styles-across-files-contract.md), V157-A04: random
// layers bound to random styles, pasted into another random document.

const PAIRS = 300;
const TABLES = ['colorStyles', 'textStyles', 'effectStyles', 'gridStyles'] as const;
type Entry = { id: string; name: string };

/** The entry `id` names, with its table and without its ID. */
function entry(document: DocumentV8, id: string): unknown {
  for (const table of TABLES) {
    const found = (document[table] as readonly Entry[] | undefined)?.find((one) => one.id === id);
    if (found !== undefined) return { ...found, id: table };
  }
  return undefined;
}
/** `node` without what a paste may change in it. */
function kept(node: NodeV8, root: boolean): unknown {
  const { id, parent, frame, rotation, bindings, ...rest } = node;
  void [id, parent];
  const children = (rest as { children?: readonly string[] }).children?.length;
  const { width, height } = frame;
  return {
    ...rest,
    children,
    keys: Object.keys(bindings ?? {}),
    ...(root ? { width, height } : { frame, rotation }),
  };
}

it('V157-A04 keeps every binding and changes nothing else', () => {
  let [bindings, reused, added] = [0, 0, 0];
  for (let seed = 1; seed <= PAIRS; seed += 1) {
    const next = mulberry32(seed);
    const from = randomStyled(next);
    const to = randomStyled(next);
    const at = (what: string) => `pair ${seed}: ${what}`;
    const source = editorOn(from, 's');
    const layers = Object.keys(from.nodes).filter(() => next() < 0.4);
    const ids = layers.length > 0 ? layers : [from.pages[0]!.children[0]!];
    const copiedRoots = ok(source, { type: 'copy', ids });
    const text = source.query({ type: 'clipboard' })!;

    const target = editorOn(to, 'm');
    const before = textOf(target);
    if (next() < 0.3) {
      const holder = Object.values(to.nodes).find(({ type }) => type === 'frame');
      if (holder !== undefined) ok(target, { type: 'setScope', id: holder.id });
    }
    const roots = ok(target, { type: 'paste', text });
    const after = documentOf(target);
    expect(validateDocument(after).ok, at('valid')).toBe(true);

    // The copies against the copied layers, side by side.
    const walk = (one: string, copy: string, root: boolean) => {
      const [was, is] = [from.nodes[one]!, after.nodes[copy]!];
      expect(kept(is, root), at(one)).toEqual(kept(was, root));
      for (const [key, ref] of Object.entries(refs(was))) {
        const now = refs(is)[key] as { style: string };
        expect(entry(after, now.style), at(`${one} ${key}`)).toEqual(
          entry(from, (ref as { style: string }).style),
        );
        bindings += 1;
        if (entry(to, now.style) === undefined) added += 1;
        else reused += 1;
      }
      const inner = (node: NodeV8) => (node as { children?: readonly string[] }).children ?? [];
      inner(was).forEach((child, index) => walk(child, inner(is)[index]!, false));
    };
    expect(roots.length, at('roots')).toBe(copiedRoots.length);
    copiedRoots.forEach((one, index) => walk(one, roots[index]!, true));

    // What the target had: its layers but for a list that took the copies, and its styles.
    for (const [id, node] of Object.entries(to.nodes)) {
      const now = after.nodes[id]!;
      const list = (now as { children?: readonly string[] }).children;
      const own = list?.filter((child) => !roots.includes(child));
      expect(own === undefined ? now : { ...now, children: own }, at(id)).toEqual(node);
    }
    for (const table of TABLES) {
      const had = (to[table] ?? []) as readonly Entry[];
      const has = (after[table] ?? []) as readonly Entry[];
      expect(has.slice(0, had.length), at(table)).toEqual(had);
      // No added entry equals another one.
      const texts = has.map(({ id, ...rest }) => (void id, JSON.stringify(rest)));
      texts.slice(had.length).forEach((one, index) => {
        expect(texts.indexOf(one), at(`${table} ${one}`)).toBe(had.length + index);
      });
    }

    const once = textOf(target);
    ok(target, { type: 'paste', text });
    for (const table of TABLES) {
      expect(documentOf(target)[table], at(`second ${table}`)).toEqual(after[table]);
    }
    ok(target, { type: 'undo' });
    expect(textOf(target), at('undo of the second')).toBe(once);
    ok(target, { type: 'undo' });
    expect(textOf(target), at('undo')).toBe(before);
  }
  // The pairs reach both ways a style can resolve.
  expect(Math.min(bindings, reused, added)).toBeGreaterThan(100);
});
