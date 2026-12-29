import { overridePath, type DocumentV8, type TextNodeV8 } from '@vector-studio/model';
import { describe, expect, it } from 'vitest';
import {
  createEditor,
  eventChord,
  type Command,
  type Editor,
  type EditorEvent,
  type TextMatch,
} from '../../packages/editor-core/src/index.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import {
  chordOf,
  countText,
  currentIndex,
  endText,
  fieldWords,
  firstReplaceable,
  matchBehind,
  matchMarks,
  replacedText,
  stepMatch,
  wordsAround,
} from '../../packages/ui/src/find-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import {
  build,
  documentOf,
  fails,
  instance,
  nodeOf,
  ok,
  oneStep,
  symbol,
} from '../support/v122-nested.js';
import { base, box, run, solid, text } from '../support/v122-properties.js';

// V-154 contract (docs/plans/viz-v154-find-replace-text-contract.md): V154-A01 to A05.

const plain = (document: DocumentV8): DocumentV8 =>
  JSON.parse(JSON.stringify(document)) as DocumentV8;
const editorOn = (document: DocumentV8, options: object = {}): Editor =>
  createEditor({
    document: plain(document),
    textLayout: createFakeTextLayout(),
    ...options,
  });
type Find = Readonly<{ matchCase?: boolean; page?: string }>;
const found = (editor: Editor, find: string, more: Find = {}) =>
  editor.query({ type: 'findText', find, ...more });
/** Each match as its place and offsets. */
const places = (matches: readonly TextMatch[]) =>
  matches.map(({ id, layer, property, start, end }) => {
    const stored = layer ?? (property && [property.nested, property.id].filter(Boolean).join('.'));
    return `${id}${stored === undefined ? '' : `/${stored}`} ${start}-${end}`;
  });
const replace = (find: string, replacement: string, more: object = {}): Command => ({
  type: 'replaceText',
  find,
  with: replacement,
  ...more,
});
const textNode = (editor: Editor, id: string) => nodeOf(editor, id) as TextNodeV8;
const words = (editor: Editor, id: string) => textNode(editor, id).runs.map(({ text: t }) => t);
/** The variables of a document with the text variable `v`. */
const variables = (value: string) => ({
  modes: [{ id: 'm', name: 'M' }],
  mode: 'm',
  items: [{ id: 'v', name: 'V', type: 'string', values: { m: value } }],
});
const one = (...runs: object[]) => editorOn(build({ t: text(runs) }));

describe('V154-A01 findText', () => {
  it('compares across styles, by simple case folding, without overlaps', () => {
    const across = one(run('He'), run('llo he', { size: 12 }), run('LLO'));
    expect(places(found(across, 'hello'))).toEqual(['t 0-5', 't 6-11']);
    expect(places(found(across, 'Hello', { matchCase: true }))).toEqual(['t 0-5']);
    expect(places(found(one(run('aaaa')), 'aa'))).toEqual(['t 0-2', 't 2-4']);
    const cases = [
      ['가격 가격표', '가격', 2],
      ['Straße STRASSE', 'straße', 1],
      ['İi', 'i', 1],
      // Simple folding, which the older rule of a pattern does not know.
      ['ẞ', 'ß', 1],
      ['a😀b😀', '😀', 2],
      ['1+1 (a.b) [x] $^\\ {2}|-/', '1+1 (a.b) [x] $^\\ {2}|-/', 1],
      ['a.b axb', 'a.b', 1],
    ] as const;
    for (const [value, find, count] of cases) {
      expect(found(one(run(value)), find), find).toHaveLength(count);
    }
    // Half of a pair is dropped as typed text is; a tab is a space.
    expect(found(one(run('a😀')), '\ud83d')).toEqual([]);
    expect(found(one(run('a b')), 'a\tb')).toHaveLength(1);
    expect(found(one(run('a\nb')), 'a\r\nb')).toHaveLength(1);
  });

  it('finds what instances store, and what they only show once, in the component', () => {
    const nested = overridePath(['btn', 'label']);
    const editor = editorOn(
      base({
        label: { runs: [run('Go now')] },
        one: {
          textOverrides: { label: { runs: [run('go')] } },
          properties: { t: 'go go', x: 'go', b: true },
        },
        big: {
          textOverrides: {
            [nested]: { runs: [run('Go')] },
            [overridePath(['btn', 'none'])]: { runs: [run('go')] },
          },
          overrides: { btn: { properties: { t: 'let go' } } },
        },
      }),
    );
    // From the top: small, big, two, one, chips, card, button.
    expect(places(found(editor, 'go'))).toEqual([
      `big/${nested} 0-2`,
      'big/btn.t 4-6',
      'one/label 0-2',
      'one/t 0-2',
      'one/t 3-5',
      'label 0-2',
    ]);
  });

  it('does not take the ID of a swapped component for words', () => {
    const editor = editorOn(base({ one: { properties: { s: 'icon', t: 'an icon' } } }));
    expect(places(found(editor, 'icon'))).toEqual(['one/t 3-7']);
  });

  it('orders pages, containers and layers, and marks hidden, locked and bound ones', () => {
    const say = (more: object = {}) => text([run('word')], more);
    const document = {
      ...build(
        {
          low: say(),
          board: {
            type: 'frame',
            locked: true,
            children: { inLow: say(), inTop: say({ visible: false }) },
          },
          top: say({ bindings: { characters: { variable: 'v' } } }),
        },
        {
          far: say({ locked: true, bindings: { characters: { variable: 'v' } } }),
          veil: { type: 'group', visible: false, children: { under: say() } },
        },
      ),
      variables: variables('word'),
    };
    const editor = editorOn(document as unknown as DocumentV8);
    const all = found(editor, 'word');
    expect(all.map(({ page, id, hidden, blocked }) => [page, id, hidden, blocked])).toEqual([
      ['page-1', 'top', false, 'variable'],
      ['page-1', 'inTop', true, 'locked'],
      ['page-1', 'inLow', false, 'locked'],
      ['page-1', 'low', false, null],
      ['page-2', 'under', true, null],
      ['page-2', 'far', false, 'locked'],
    ]);
    expect(found(editor, 'word', { page: 'page-2' })).toEqual(all.slice(4));
    expect(ok(editor, replace('word', 'new'))).toEqual(['low', 'under']);
    expect(words(editor, 'under')).toEqual(['new']);
    expect(found(editor, 'word')).toHaveLength(4);
  });

  it('gives nothing for wrong arguments, and the same list for the same document', () => {
    const editor = one(run('a'));
    const list = found(editor, 'a');
    expect(found(editor, 'a')).toBe(list);
    ok(editor, { type: 'setSelection', ids: ['t'] });
    expect(found(editor, 'a')).toBe(list);
    for (const bad of [{ find: '' }, { find: 1 }, { matchCase: 1 }, { page: 1 }, { page: 'no' }]) {
      expect(editor.query({ type: 'findText', find: 'a', ...bad } as never)).toEqual([]);
    }
    expect(found(editor, 'a')).toEqual(list);
    expect(Object.isFrozen(found(editor, 'a')[0])).toBe(true);
  });
});

describe('V154-A02 replaceText', () => {
  const big = { size: 20, weight: 700, italic: true };

  it('gives the new words the style of the first replaced character', () => {
    const editor = one(run('Hello '), run('World', big), run(' of worlds'));
    oneStep(editor, replace('world', 'Sun'));
    expect(textNode(editor, 't').runs).toEqual([run('Hello '), run('Sun', big), run(' of Suns')]);
    const spans = one(run('ab', big), run('cd'));
    ok(spans, replace('bc', '-'));
    expect(textNode(spans, 't').runs).toEqual([run('a-', big), run('d')]);
    const whole = one(run('ab', big));
    ok(whole, replace('ab', ''));
    expect(textNode(whole, 't').runs).toEqual([run('', big)]);
  });

  it('keeps lists and levels, also over line breaks', () => {
    const paragraphs = [{ list: 'bullet' }, { list: 'number', level: 2 }, {}];
    const list = () => editorOn(build({ t: text([run('ax\nbx\ncx')], { paragraphs }) }));
    const editor = list();
    ok(editor, replace('x', 'yy'));
    expect(textNode(editor, 't').paragraphs).toEqual(paragraphs);
    const split = list();
    ok(split, replace('x', '\n'));
    expect(textNode(split, 't').paragraphs).toEqual([0, 0, 1, 1, 2, 2].map((k) => paragraphs[k]));
    const joined = list();
    ok(joined, replace('x\nb', ''));
    expect(textNode(joined, 't').paragraphs).toEqual([paragraphs[0], paragraphs[2]]);
  });

  it('writes the three places as one step, on every page', () => {
    const nested = overridePath(['btn', 'label']);
    const editor = editorOn(
      base({
        one: { textOverrides: { label: { runs: [run('go'), run(' Go', big)] } } },
        two: { properties: { t: 'Go go', b: true } },
        big: {
          textOverrides: { [nested]: { runs: [run('Go')] } },
          overrides: { btn: { visible: true, properties: { t: 'go' } } },
        },
      }),
    );
    expect(oneStep(editor, replace('go', 'Stop'))).toEqual(['big', 'two', 'one', 'label']);
    expect(nodeOf(editor, 'one')).toMatchObject({
      textOverrides: { label: { runs: [run('Stop'), run(' Stop', big)] } },
    });
    expect(nodeOf(editor, 'two')).toMatchObject({ properties: { t: 'Stop Stop', b: true } });
    expect(nodeOf(editor, 'big')).toMatchObject({
      textOverrides: { [nested]: { runs: [run('Stop')] } },
      overrides: { btn: { visible: true, properties: { t: 'Stop' } } },
    });
    expect(words(editor, 'label')).toEqual(['Stop', '!']);
  });

  it('takes the new words as typed text is taken', () => {
    const editor = one(run('q'));
    ok(editor, replace('q', 'x\ty\r\nz\u0007'));
    expect(words(editor, 't')).toEqual(['x y\nz']);
    expect(editor.execute(replace('x y', 'x\ty'))).toEqual({ ok: true, ids: [] });
  });

  it('fits a text that sizes itself, and an instance that hugs it', () => {
    const auto = () => editorOn(build({ t: text([run('ab')], { sizing: 'autoWidth' }) }));
    const editor = auto();
    ok(editor, replace('ab', 'abcdef'));
    const typed = auto();
    ok(typed, { type: 'setText', id: 't', start: 0, end: 2, text: 'abcdef' });
    expect(documentOf(editor)).toEqual(documentOf(typed));
    const cards = () => {
      const target = editorOn(
        build({
          card: symbol(
            { label: text([run('ab')], { sizing: 'autoWidth' }) },
            { frame: box(0, 0, 60, 40), fills: solid(1, 1, 1) },
          ),
          held: instance('card', {
            frame: box(100, 0, 60, 40),
            textOverrides: { label: { runs: [run('xy')] } },
          }),
        }),
      );
      ok(target, { type: 'addAutoLayout', ids: ['card'] });
      return target;
    };
    const replaced = cards();
    const before = nodeOf(replaced, 'held').frame.width;
    ok(replaced, replace('xy', 'xyxyxyxyxy'));
    const set = cards();
    ok(set, {
      type: 'setInstanceText',
      id: 'held',
      node: 'label',
      runs: [run('xyxyxyxyxy')] as never,
    });
    expect(nodeOf(replaced, 'held').frame.width).toBeGreaterThan(before);
    expect(documentOf(replaced)).toEqual(documentOf(set));
  });

  it('gives over random documents what one command for each match gives', () => {
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)]!;
    const runs = () => {
      const styles = [{}, big, { size: 14 }, { underline: true }, { case: 'upper' }];
      const out: object[] = [];
      let previous = -1;
      for (let count = 1 + Math.floor(next() * 4); count > 0; count -= 1) {
        let style = Math.floor(next() * styles.length);
        if (style === previous) style = (style + 1) % styles.length;
        previous = style;
        const value = Array.from({ length: 1 + Math.floor(next() * 5) }, () =>
          pick([...'abA\n ']),
        ).join('');
        out.push(run(value, styles[style]));
      }
      return out;
    };
    const value = () =>
      runs()
        .map((r) => (r as { text: string }).text)
        .join('');
    let changes = 0;
    for (let round = 0; round < 150; round += 1) {
      const top = runs();
      const lines = (top as { text: string }[])
        .map((r) => r.text)
        .join('')
        .split('\n').length;
      const base_ = base({
        one: { textOverrides: { label: { runs: runs() } }, properties: { t: value() } },
        two: { overrides: {}, properties: { t: value() } },
        big: {
          textOverrides: { [overridePath(['btn', 'hint'])]: { runs: runs() } },
          overrides: { btn: { properties: { t: value() } } },
        },
        label: { runs: runs(), sizing: pick(['fixed', 'autoWidth', 'autoHeight']) },
        hint: {
          runs: top,
          rotation: next(),
          paragraphs: Array.from({ length: lines }, () => pick<object>([{}, { list: 'bullet' }])),
        },
      });
      delete (base_.nodes.two as { overrides?: unknown }).overrides;
      const [find, replacement] = [pick(['a', 'ab', 'b ', 'a\n']), pick(['', 'x', 'ba', 'a\nb'])];
      const matchCase = next() < 0.5;
      const all = editorOn(base_);
      const each = editorOn(base_);
      const matches = found(all, find, { matchCase });
      ok(all, replace(find, replacement, { matchCase }));
      for (const match of [...matches].reverse()) {
        const { id, layer, property, start, end } = match;
        if (match.text.slice(start, end) === replacement) continue;
        changes += 1;
        if (property !== undefined) {
          const node = nodeOf(each, id) as unknown as Record<string, never>;
          const values = (
            property.nested === undefined
              ? node.properties
              : (node.overrides![property.nested] as Record<string, unknown>).properties
          ) as Record<string, string>;
          const old = values[property.id]!;
          ok(each, {
            type: 'setInstanceProperty',
            id,
            ...(property.nested === undefined ? {} : { node: property.nested }),
            property: property.id,
            value: old.slice(0, start) + replacement + old.slice(end),
          });
          continue;
        }
        const held =
          layer === undefined
            ? textNode(each, id).runs
            : (nodeOf(each, id) as { textOverrides: Record<string, { runs: TextNodeV8['runs'] }> })
                .textOverrides[layer]!.runs;
        // The first replaced character's full style.
        let at = 0;
        const { text: _text, ...style } = held.find((r) => (at += r.text.length) > start)!;
        void _text;
        const full = {
          ...{
            weight: 400 as const,
            italic: false,
            underline: false,
            strikethrough: false,
            case: 'none' as const,
          },
          ...style,
        };
        // Words taken out leave no text to style.
        const styled = replacement === '' ? {} : { style: full };
        if (layer === undefined) {
          ok(each, { type: 'setText', id, start, end, text: replacement, ...styled });
        } else {
          // `setInstanceText` takes runs: made by `setText` on a text of its own.
          const scratch = editorOn(build({ s: text([...held]) }));
          ok(scratch, { type: 'setText', id: 's', start, end, text: replacement, ...styled });
          ok(each, { type: 'setInstanceText', id, node: layer, runs: textNode(scratch, 's').runs });
        }
      }
      const left = plain(documentOf(all));
      const right = plain(documentOf(each));
      for (const id of Object.keys(left.nodes)) {
        const { frame: a, ...one_ } = left.nodes[id]!;
        const { frame: b, ...other } = right.nodes[id]!;
        expect(one_, `${round} ${id}`).toEqual(other);
        for (const key of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(a[key] - b[key]), `${round} ${id} ${key}`).toBeLessThan(1e-6);
        }
      }
    }
    expect(changes).toBeGreaterThan(300);
  });
});

describe('V154-A03 one match, no step and failures', () => {
  it('replaces the named match alone', () => {
    const editor = one(run('a a a'));
    const second = found(editor, 'a')[1]!;
    expect(oneStep(editor, replace('a', 'bb', { match: second }))).toEqual(['t']);
    expect(words(editor, 't')).toEqual(['a bb a']);
    // It stands there no more.
    fails(editor, replace('a', 'bb', { match: second }), 'editor.invalid-command', '/match');
    const stored = editorOn(
      base({ one: { properties: { t: 'a' } }, two: { properties: { t: 'a' } } }),
    );
    const [, last] = found(stored, 'a', { matchCase: true });
    ok(stored, replace('a', 'z', { match: { ...last!, page: 'any', text: '', end: -1 } }));
    expect(nodeOf(stored, 'one')).toMatchObject({ properties: { t: 'z' } });
    expect(nodeOf(stored, 'two')).toMatchObject({ properties: { t: 'a' } });
  });

  it('records no step when nothing changes', () => {
    const editor = editorOn({
      ...build({
        w: text([run('Pro')], { bindings: { characters: { variable: 'v' } } }),
        t: text([run('Pro')]),
        u: text([run('Pro')], { locked: true }),
      }),
      variables: variables('Pro'),
    } as unknown as DocumentV8);
    const before = documentOf(editor);
    const [locked, , bound] = found(editor, 'pro');
    expect([locked!.blocked, bound!.blocked]).toEqual(['locked', 'variable']);
    for (const command of [
      replace('none', 'x'),
      replace('Pro', 'Pro'),
      replace('Pro', 'x', { match: locked }),
      replace('Pro', 'x', { match: bound }),
    ]) {
      expect(editor.execute(command)).toEqual({ ok: true, ids: [] });
      expect(documentOf(editor)).toBe(before);
    }
    expect(editor.getSnapshot().history.undoDepth).toBe(0);
  });

  it('fails with the code and path of each fault, in order, and changes nothing', () => {
    const editor = one(run('abc'));
    const invalid = 'editor.invalid-command';
    const worst = { find: '', with: 1, matchCase: 1, page: 1, match: 1 };
    const steps = [
      [{}, '/find'],
      [{ find: '\u0007' }, '/find'],
      [{ find: 'a' }, '/with'],
      [{ with: 'x' }, '/matchCase'],
      [{ matchCase: true }, '/page'],
      [{ page: 'no' }, '/match'],
      [{ match: { id: 't' } }, '/match'],
      [{ match: { id: 't', start: 0, property: {} } }, '/match'],
    ] as const;
    let fields: object = worst;
    for (const [fix, at] of steps) {
      fields = { ...fields, ...fix };
      fails(editor, { type: 'replaceText', ...fields } as never, invalid, at);
    }
    const unknown = { ...fields, match: { id: 't', start: 5 } };
    expect(editor.execute({ type: 'replaceText', ...unknown } as never)).toEqual({
      ok: false,
      code: 'editor.unknown-page',
    });
    fails(editor, { type: 'replaceText', ...unknown, page: 'page-1' } as never, invalid, '/match');

    const long = editorOn(build({ t: text([run('a')]), u: text([run('a'.repeat(9000))]) }));
    const before = documentOf(long);
    expect(long.execute(replace('a', 'bb'))).toMatchObject({
      ok: false,
      code: 'document.invalid-field',
      path: expect.stringContaining('/nodes/u') as string,
    });
    expect(documentOf(long)).toBe(before);

    // The fixed text comes after the one that sizes itself.
    const auto = build({ u: text([run('a')]), t: text([run('a')], { sizing: 'autoWidth' }) });
    expect(createEditor({ document: plain(auto) }).execute(replace('a', 'b'))).toEqual({
      ok: false,
      code: 'editor.no-text-layout',
    });
  });
});

describe('V154-A04 the key and the view', () => {
  const none = { shift: false, alt: false, meta: false, ctrl: false };
  const press = (target: Editor, key: object, held: object) =>
    target.execute({
      type: 'input',
      event: { kind: 'keydown', key: 'f', code: 'KeyF', modifiers: { ...none, ...held }, ...key },
    } as never);
  const requests = (target: Editor, act: () => void) => {
    const seen: EditorEvent[] = [];
    const stop = target.subscribe((event) => seen.push(event));
    act();
    stop();
    return seen;
  };
  const asked = [{ type: 'request', request: 'showFind' }];

  it('asks once and changes nothing', () => {
    const cases = [
      ['other', {}, { ctrl: true }],
      ['mac', {}, { meta: true }],
      ['other', { key: 'ㄹ' }, { ctrl: true }],
      ['other', { key: 'Process' }, { ctrl: true }],
    ] as const;
    for (const [platform, key, held] of cases) {
      const target = editorOn(build({ t: text([run('ab')]) }), { platform });
      const before = target.getSnapshot();
      const seen = requests(target, () => {
        expect(press(target, key, held)).toMatchObject({ ok: true, consumed: true });
        press(target, { ...key, repeat: true }, held);
      });
      expect(seen).toEqual(asked);
      expect(target.getSnapshot()).toBe(before);
    }
  });

  it('asks in text edit mode, also during a composition, and not during a drag', () => {
    const target = editorOn(
      build({ t: text([run('ab')]), r: { frame: box(200, 0, 50, 50), fills: solid(1, 0, 0) } }),
    );
    ok(target, { type: 'enterTextEdit', id: 't' });
    expect(requests(target, () => press(target, {}, { ctrl: true }))).toEqual(asked);
    const input = (event: object) => target.execute({ type: 'input', event } as never);
    input({ kind: 'compositionstart' });
    input({ kind: 'compositionupdate', data: '가' });
    const during = target.getSnapshot().textEdit?.composition;
    expect(during).not.toBeNull();
    expect(requests(target, () => press(target, {}, { ctrl: true }))).toEqual(asked);
    expect(target.getSnapshot().textEdit?.composition).toEqual(during);
    ok(target, { type: 'exitTextEdit' });
    const point = (kind: string, x: number) =>
      input({ kind, point: { x, y: 20 }, button: 0, modifiers: none });
    point('pointerdown', 220);
    point('pointermove', 260);
    expect(
      requests(target, () => press(target, {}, { ctrl: true })).filter((e) => e.type === 'request'),
    ).toEqual([]);
    point('pointerup', 260);
    expect(nodeOf(target, 'r').frame.x).toBe(240);
  });

  it('has a name in the shortcut list and the command search', () => {
    const target = one(run('a'));
    const { keymap } = target.getSnapshot();
    const row = shortcutGroups(keymap)
      .find(({ title }) => title === 'Edit')!
      .rows.find(({ label }) => label === 'Find and replace text');
    expect(row?.chords).toEqual(['Ctrl+F']);
    const entry = commandEntries(target.getSnapshot()).find(({ id }) => id === 'showFind')!;
    expect(entry).toMatchObject({ group: 'Edit', shortcut: 'Ctrl+F', disabled: false });
    expect(requests(target, () => entry.run((command) => target.execute(command)))).toEqual(asked);
  });

  it('reveals the selection at the same zoom only when it is not wholly in view', () => {
    const at = (x: number, y: number, more: object = {}) => ({ frame: box(x, y, 20, 10), ...more });
    const target = editorOn(
      build({
        inside: at(5, 5),
        partly: at(90, 5),
        far: at(500, 300),
        hidden: at(500, 300, { visible: false }),
        locked: at(500, 300, { locked: true }),
        turned: at(45, 88, { rotation: Math.PI / 2 }),
        large: { frame: box(0, 0, 400, 10) },
      }),
    );
    const camera = { position: { x: 0, y: 0 }, zoom: 2 };
    expect(target.execute({ type: 'zoomTo', target: 'reveal' })).toMatchObject({
      code: 'editor.no-viewport-size',
    });
    ok(target, { type: 'setViewportSize', width: 200, height: 200 });
    const reveal = (...ids: string[]) => {
      ok(target, { type: 'setViewport', camera });
      ok(target, { type: 'setSelection', ids });
      ok(target, { type: 'zoomTo', target: 'reveal' });
      const { position, zoom } = target.getSnapshot().viewport;
      return [position.x, position.y, zoom];
    };
    expect(reveal()).toEqual([0, 0, 2]);
    expect(reveal('inside')).toEqual([0, 0, 2]);
    expect(reveal('partly')).toEqual([50, -40, 2]);
    for (const id of ['far', 'hidden', 'locked']) expect(reveal(id)).toEqual([460, 255, 2]);
    // Upright it would be inside.
    const [x, y] = reveal('turned');
    expect([x, y].map((v) => Math.round(v! * 1e6) / 1e6)).toEqual([5, 43]);
    expect(reveal('large')).toEqual([150, -45, 2]);
  });
});

describe('V154-A05 the panel', () => {
  const matchesOf = (editor: Editor, find: string) => found(editor, find);
  /** Presses "Replace" until the pass ends; the texts after each press. */
  const pass = (editor: Editor, find: string, replacement: string) => {
    let list = matchesOf(editor, find);
    let at = 0;
    let presses = 0;
    while (at >= 0) {
      const match = list[at]!;
      ok(editor, replace(find, replacement, { match }));
      const after = matchesOf(editor, find);
      at = matchBehind(list, match, after);
      list = after;
      presses += 1;
      if (presses > 50) throw new Error('the pass does not end');
    }
    return { presses, left: list.length };
  };

  it('ends a pass of replacements without touching its own words', () => {
    const pages = editorOn(
      build({ t: text([run('Pro')]) }, { u: text([run('a a')]), v: text([run('ba')]) }),
    );
    expect(pass(pages, 'Pro', 'Pro Max')).toEqual({ presses: 1, left: 1 });
    expect(words(pages, 't')).toEqual(['Pro Max']);
    expect(pass(pages, 'a', 'aa')).toEqual({ presses: 4, left: 8 });
    expect([words(pages, 't'), words(pages, 'u'), words(pages, 'v')]).toEqual([
      ['Pro Maax'],
      ['aa aa'],
      ['baa'],
    ]);
    // A replacement whose end joins the rest into a new match, and the empty one.
    const joined = one(run('aabb ab'));
    expect(pass(joined, 'ab', '')).toEqual({ presses: 2, left: 1 });
    expect(words(joined, 't')).toEqual(['ab ']);
  });

  it('passes over blocked matches', () => {
    const editor = editorOn(
      build({
        c: text([run('x')]),
        b: text([run('x')], { locked: true }),
        a: text([run('x')]),
      }),
    );
    expect(pass(editor, 'x', 'y')).toEqual({ presses: 2, left: 1 });
  });

  it('steps with a wrap, and goes on from the place of a match that is gone', () => {
    expect([stepMatch(3, -1, 0, 1), stepMatch(3, -1, 0, -1)]).toEqual([0, 2]);
    expect([stepMatch(3, 2, 2, 1), stepMatch(3, 0, 0, -1), stepMatch(0, -1, 0, 1)]).toEqual([
      0, 2, -1,
    ]);
    const editor = editorOn(
      build({ c: text([run('x')]), b: text([run('x')]), a: text([run('x x')]) }),
    );
    const list = matchesOf(editor, 'x');
    const second = list[1]!;
    expect(currentIndex(list, second)).toBe(1);
    expect(currentIndex(list, null)).toBe(-1);
    // An edit before it in the same text; then its undo.
    ok(editor, { type: 'setText', id: 'a', start: 0, end: 0, text: '..' });
    expect(currentIndex(matchesOf(editor, 'x'), second)).toBe(-1);
    ok(editor, { type: 'undo' });
    expect(currentIndex(matchesOf(editor, 'x'), second)).toBe(1);
    // An edit elsewhere leaves it.
    ok(editor, { type: 'setText', id: 'b', start: 0, end: 0, text: '..' });
    expect(currentIndex(matchesOf(editor, 'x'), second)).toBe(1);
    ok(editor, { type: 'deleteNodes', ids: ['a'] });
    const rest = matchesOf(editor, 'x');
    expect(currentIndex(rest, second)).toBe(-1);
    expect(stepMatch(rest.length, -1, 1, 1)).toBe(1);
    expect(stepMatch(rest.length, -1, 1, -1)).toBe(0);
    expect(stepMatch(rest.length, -1, 7, 1)).toBe(0);
  });

  it('says how many there are and what was done', () => {
    expect([countText('', 0, -1), countText('a', 0, -1), countText('a', 1, -1)]).toEqual([
      '',
      'No matches',
      '1 match',
    ]);
    expect([countText('a', 7, -1), countText('a', 7, 2)]).toEqual(['7 matches', '3 of 7']);
    expect([endText(0), endText(1), endText(2)]).toEqual([
      'Reached the end',
      'Reached the end, 1 match left',
      'Reached the end, 2 matches left',
    ]);
    const list = matchesOf(
      editorOn(build({ a: text([run('x X')]), b: text([run('x')], { locked: true }) })),
      'x',
    );
    expect(replacedText(list, 'y')).toBe(
      'Replaced 2 matches, 1 not replaced: locked or from a variable',
    );
    expect(replacedText(list.slice(1), 'x')).toBe('Replaced 1 match');
    expect(replacedText(list.slice(1, 2), 'x')).toBe('Nothing to change');
  });

  it('shows the words around a match in one line, without cutting a pair', () => {
    const around = (value: string, find: string) =>
      wordsAround(matchesOf(one(run(value)), find)[0]!);
    expect(around('only', 'only')).toEqual({ before: '', match: 'only', after: '' });
    expect(around('a\nb x c\nd', 'x')).toEqual({ before: 'a b ', match: 'x', after: ' c d' });
    expect(around('😀'.repeat(30) + 'x' + '😀'.repeat(24), 'x')).toEqual({
      before: `…${'😀'.repeat(24)}`,
      match: 'x',
      after: '😀'.repeat(24),
    });
    const match = matchesOf(one(run('x')), 'x')[0]!;
    expect(matchMarks(match)).toEqual([]);
    expect(matchMarks({ ...match, hidden: true, blocked: 'locked' })).toEqual(['Hidden', 'Locked']);
    expect(matchMarks({ ...match, blocked: 'variable' })).toEqual(['From a variable']);
  });

  it('names the first match that can be replaced', () => {
    const say = (more: object = {}) => text([run('x')], more);
    const mixed = editorOn(build({ c: say(), b: say(), a: say({ locked: true }) }));
    expect(firstReplaceable(matchesOf(mixed, 'x'))).toBe(1);
    const locked = editorOn(build({ a: say({ locked: true }) }));
    expect(firstReplaceable(matchesOf(locked, 'x'))).toBe(-1);
    expect(firstReplaceable([])).toBe(-1);
  });

  it('takes the words of a field as the editor does', () => {
    for (const value of ['a\tb', 'a\u0007b\u200e', '가 😀']) {
      const editor = one(run('q'));
      ok(editor, replace('q', value));
      expect(words(editor, 't')).toEqual([fieldWords(value)]);
    }
  });

  it('reads a key as the editor does, on every layout', () => {
    const none = { altKey: false, shiftKey: false, metaKey: false, ctrlKey: false };
    const cases = [
      // key, code, composing; German, Dvorak, French, Korean and input method keys.
      ['z', 'KeyY', false, 'KeyZ'],
      ['y', 'KeyZ', false, 'KeyY'],
      ['f', 'KeyY', false, 'KeyF'],
      ['u', 'KeyF', false, 'KeyU'],
      ['Z', 'KeyW', false, 'KeyZ'],
      ['ㄹ', 'KeyF', false, 'KeyF'],
      ['Process', 'KeyF', false, 'KeyF'],
      ['f', 'KeyF', true, 'KeyF'],
      ['é', 'Digit2', false, 'Digit2'],
      ['5', 'Numpad5', false, 'Digit5'],
      [' ', 'Space', false, 'Space'],
      ['F3', 'F3', false, 'F3'],
      ['+', 'Equal', false, '+'],
    ] as const;
    for (const [key, code, composing, token] of cases) {
      const event = { ...none, key, code };
      const modifiers = { ctrl: true, meta: false, alt: false, shift: true };
      const same = eventChord({ kind: 'keydown', key, code, modifiers, composing }, modifiers);
      expect(chordOf(event, composing)).toBe(token);
      expect(chordOf({ ...event, ctrlKey: true, shiftKey: true }, composing)).toBe(same);
    }
    expect(chordOf({ key: 'f', code: 'KeyF', ...none, altKey: true, metaKey: true })).toBe(
      'Meta+Alt+KeyF',
    );
  });
});
