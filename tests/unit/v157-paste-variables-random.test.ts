import {
  boundValue,
  resolvedVariableValue,
  sameBindingValue,
  validateDocument,
  variableModes,
  type BindingKey,
  type DocumentV8,
  type NodeV8,
  type VariableSet,
} from '@vector-studio/model';
import { expect, it } from 'vitest';
import { mulberry32 } from '../support/boolean-oracle.js';
import { documentOf, ok, textOf } from '../support/v122-nested.js';
import { randomVariables } from '../support/v157-random-variables.js';
import { editorOn, refs } from '../support/v157-styles.js';

// V-157 contract (docs/plans/viz-v157-paste-styles-across-files-contract.md), V157-A07: random
// layers bound to random variables, pasted into another random document.

const PAIRS = 400;
const childrenOf = (node: NodeV8) => (node as { children?: readonly string[] }).children ?? [];
const modesOf = (document: DocumentV8) =>
  variableModes((id) => document.nodes[id], document.variables?.mode);
const valueIn = (variables: VariableSet, id: string, mode: string) =>
  resolvedVariableValue({ variables }, id, mode)!;

/** `node` without its place in the document and, unless `values`, what variables can give it. */
function kept(node: NodeV8, root: boolean, values: boolean): unknown {
  const { id, parent, frame, bindings, ...rest } = node as NodeV8 & Record<string, unknown>;
  void [id, parent];
  const fields: Record<string, unknown> = { ...rest, children: childrenOf(node).length };
  delete fields.variableMode;
  if (!values)
    for (const key of ['opacity', 'visible', 'fills', 'stroke', 'runs']) delete fields[key];
  const { width, height } = frame;
  return { ...fields, keys: Object.keys(bindings ?? {}), at: root ? { width, height } : frame };
}

/** The mode of `after` that each mode of `from` became, by R4 read off the finished document. */
function partnersOf(from: VariableSet, after: VariableSet): Map<string, string | undefined> {
  const free = [...after.modes];
  return new Map(
    from.modes.map(({ id, name }) => {
      const at = free.findIndex((mode) => mode.name === name);
      return [id, at < 0 ? undefined : free.splice(at, 1)[0]!.id];
    }),
  );
}

it('V157-A07 keeps every binding in the mode of its place and changes nothing else', () => {
  const seen = { bindings: 0, reused: 0, added: 0, modes: 0, same: 0, dropped: 0, kept: 0 };
  for (let seed = 1; seed <= PAIRS; seed += 1) {
    const next = mulberry32(seed);
    const from = randomVariables(next);
    const to = randomVariables(next);
    const at = (what: string) => `pair ${seed}: ${what}`;
    const source = editorOn(from, 's');
    const layers = Object.keys(from.nodes).filter(() => next() < 0.4);
    const ids = layers.length > 0 ? layers : [from.pages[0]!.children[0]!];
    const copiedRoots = ok(source, { type: 'copy', ids });
    const text = source.query({ type: 'clipboard' })!;

    const target = editorOn(to, 'm');
    const before = textOf(target);
    if (next() < 0.4) {
      const holder = Object.values(to.nodes).find(({ type }) => type === 'frame');
      if (holder !== undefined) ok(target, { type: 'setScope', id: holder.id });
    }
    const roots = ok(target, { type: 'paste', text });
    const after = documentOf(target);
    expect(validateDocument(after).ok, at('valid')).toBe(true);

    const [was, now] = [from.variables, after.variables];
    const partners = was && now ? partnersOf(was, now) : new Map<string, string | undefined>();
    const carries = text.includes('"tables"');
    const [modeIn, modeAfter] = [modesOf(from), modesOf(after)];
    const active = was !== undefined && partners.get(was.mode) === now?.mode;
    const walk = (one: string, copy: string, root: boolean, inMode: boolean) => {
      const [old, made] = [from.nodes[one]!, after.nodes[copy]!];
      const own = (old as { variableMode?: string }).variableMode;
      const holds = inMode || own !== undefined;
      const outside =
        !holds && variableModes((id) => after.nodes[id], undefined)(copy) === undefined;
      const alike = outside && active && modeIn(one) === was.mode;
      if (alike) seen.same += 1;
      expect(kept(made, root, alike), at(one)).toEqual(kept(old, root, alike));
      if (own !== undefined && carries) {
        const mode = (made as { variableMode?: string }).variableMode;
        expect(mode, at(`mode of ${one}`)).toBe(partners.get(own));
        if (mode === undefined) seen.dropped += 1;
        else seen.kept += 1;
      }
      for (const [key, ref] of Object.entries(refs(old))) {
        const name = at(`${one} ${key}`);
        const [first, second] = [ref, refs(made)[key]!].map(
          (r) => (r as { variable: string }).variable,
        );
        const [a, b] = [
          was!.items.find(({ id }) => id === first)!,
          now!.items.find(({ id }) => id === second)!,
        ];
        expect([b.name, b.type], name).toEqual([a.name, a.type]);
        // R5: equal in every mode of the copy, a mode that did not come counting as the active one.
        for (const { id } of was!.modes) {
          expect(valueIn(now!, second!, partners.get(id) ?? now!.mode), name).toEqual(
            valueIn(was!, first!, id),
          );
        }
        const shown = boundValue(made, key as BindingKey)!;
        expect(sameBindingValue(shown, valueIn(now!, second!, modeAfter(copy)!)), name).toBe(true);
        seen.bindings += 1;
        if (to.variables?.items.some(({ id }) => id === second)) seen.reused += 1;
        else seen.added += 1;
      }
      childrenOf(old).forEach((child, index) =>
        walk(child, childrenOf(made)[index]!, false, holds),
      );
    };
    expect(roots.length, at('roots')).toBe(copiedRoots.length);
    copiedRoots.forEach((one, index) => walk(one, roots[index]!, true, false));

    // What the target had: its layers but for a list that took the copies, and its variables but
    // for the values in added modes, which are those of its active mode.
    for (const [id, node] of Object.entries(to.nodes)) {
      const same = after.nodes[id]!;
      const list = (same as { children?: readonly string[] }).children;
      const own = list?.filter((child) => !roots.includes(child));
      expect(own === undefined ? same : { ...same, children: own }, at(id)).toEqual(node);
    }
    if (to.variables !== undefined) {
      const { modes, mode, items } = to.variables;
      const more = now!.modes.slice(modes.length);
      expect([now!.modes.slice(0, modes.length), now!.mode], at('modes')).toEqual([modes, mode]);
      items.forEach((item, index) => {
        const values: Record<string, unknown> = { ...item.values };
        for (const { id } of more) values[id] = item.values[mode];
        expect(now!.items[index], at(item.id)).toEqual({ ...item, values });
      });
      if (more.length > 0) expect(now!.items.length, at('needed')).toBeGreaterThan(items.length);
      seen.modes += more.length;
    }

    const once = textOf(target);
    ok(target, { type: 'paste', text });
    expect(documentOf(target).variables, at('second')).toEqual(now);
    ok(target, { type: 'undo' });
    expect(textOf(target), at('undo of the second')).toBe(once);
    ok(target, { type: 'undo' });
    expect(textOf(target), at('undo')).toBe(before);
  }
  // The pairs reach each way a variable and a mode can go.
  const { dropped, ...often } = seen;
  expect(dropped).toBeGreaterThan(2);
  for (const [what, count] of Object.entries(often)) expect(count, what).toBeGreaterThan(20);
}, 30_000);
