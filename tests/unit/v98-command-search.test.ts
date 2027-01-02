import { describe, expect, it } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type CommandResult,
  type Editor,
  type EditorEvent,
  type KeyBinding,
  type Modifiers,
} from '../../packages/editor-core/src/index.js';
import { BUILTIN_ACTIONS, DEFAULT_KEYMAP } from '../../packages/editor-core/src/keymap.js';
import {
  NEEDS_SELECTION,
  NOT_SEARCHED,
  commandEntries,
  nextCommandIndex,
  searchCommands,
  type CommandEntry,
} from '../../packages/ui/src/command-search-model.js';
import { NAMED_ACTIONS, shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { makeAsset } from '../support/v32-images.js';
import {
  box,
  documentOf,
  frame,
  ok,
  rect,
  text,
  type Loose,
} from '../support/v78-layout-documents.js';

// V-98 contract (docs/plans/viz-v98-command-search-contract.md): V98-A01 to A06.

const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
const RED = { r: 1, g: 0, b: 0, a: 1 };
const nothing = { ok: true, ids: [] };

type Options = Parameters<typeof createEditor>[0];
const editorOf = (nodes: readonly Loose[], options: Options = {}) => {
  const target = createEditor({
    document: documentOf(nodes),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    platform: 'other',
    ...options,
  });
  ok(target, { type: 'setViewportSize', width: 800, height: 600 });
  return target;
};

const LAYERS: Loose[] = [
  rect('a', 'p1', box(0, 0, 40, 20)),
  // A stroke for Swap and Outline stroke to act on.
  rect('b', 'p1', box(100, 70, 60, 50), {
    stroke: { color: RED, width: 2, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
  }),
  rect('c', 'p1', box(300, 10, 20, 20)),
  { ...frame('g', 'p1', box(400, 0, 90, 90), ['in', 'in2']), type: 'group' },
  rect('in', 'g', box(0, 0, 40, 40)),
  rect('in2', 'g', box(50, 50, 40, 40)),
  text('t', 'p1', box(0, 200, 40, 20), 'abcd'),
].map((node) => {
  if (node.type !== 'group') return node;
  const { fill, stroke, ...rest } = node;
  void fill;
  void stroke;
  return rest;
});

type Key = Readonly<{ key: string; code?: string; repeat?: boolean; composing?: boolean }>;
const press = (target: Editor, key: Key, modifiers: Partial<Modifiers> = {}): CommandResult =>
  target.execute({
    type: 'input',
    event: { kind: 'keydown', ...key, modifiers: { ...none, ...modifiers } },
  });
const act = (target: Editor, action: string, args?: unknown): CommandResult =>
  target.execute({ type: 'runAction', action, ...(args === undefined ? {} : { args }) } as Command);
const select = (target: Editor, ...ids: string[]) => ok(target, { type: 'setSelection', ids });

/** The key event of a canonical chord, as the `keymap` query writes it. */
function pressChord(target: Editor, chord: string): CommandResult {
  const parts = chord === '+' ? ['+'] : chord.split('+');
  const token = parts.pop()!;
  const held = Object.fromEntries(parts.map((name) => [name.toLowerCase(), true]));
  const letter = /^Key([A-Z])$/u.exec(token);
  const digit = /^Digit([0-9])$/u.exec(token);
  const key: Key =
    letter !== null
      ? { key: letter[1]!.toLowerCase(), code: token }
      : digit !== null
        ? { key: digit[1]!, code: token }
        : token === 'Slash'
          ? { key: 'Process', code: 'Slash' }
          : { key: token };
  return press(target, key, held);
}

/** Runs `run` and returns the events it raised. */
function eventsOf(target: Editor, run: () => void): EditorEvent[] {
  const seen: EditorEvent[] = [];
  const stop = target.subscribe((event) => seen.push(event));
  run();
  stop();
  return seen;
}
const requests = (events: readonly EditorEvent[]) =>
  events.filter((event) => event.type === 'request');

/** The state a command can change, without the overlay objects that are rebuilt each time. */
function stateOf(target: Editor) {
  const { overlay, snap, keymap, revision, ...rest } = target.getSnapshot();
  void overlay;
  void snap;
  void keymap;
  void revision;
  return rest;
}

describe('V98-A01 the key', () => {
  it('asks for the command search and changes nothing', () => {
    const cases = [
      ['other', { key: '/', code: 'Slash' }, { ctrl: true }],
      ['mac', { key: '/', code: 'Slash' }, { meta: true }],
      // Under an input method the key comes without its character.
      ['other', { key: 'Process', code: 'Slash' }, { ctrl: true }],
      ['other', { key: '/', code: 'Slash', composing: true }, { ctrl: true }],
    ] as const;
    for (const [platform, key, held] of cases) {
      const target = editorOf(LAYERS, { platform });
      select(target, 'a');
      const before = target.getSnapshot();
      const seen = eventsOf(target, () => {
        expect(press(target, key, held)).toEqual({ ...nothing, consumed: true });
        // A held key asks once.
        expect(press(target, { ...key, repeat: true }, held)).toEqual({
          ...nothing,
          consumed: true,
        });
      });
      expect(seen).toEqual([{ type: 'request', request: 'showCommands' }]);
      expect(target.getSnapshot()).toBe(before);
    }
  });

  it('does nothing in text edit mode and during a drag', () => {
    const target = editorOf(LAYERS);
    const idle = () =>
      expect(requests(eventsOf(target, () => press(target, { key: '/' }, { ctrl: true })))).toEqual(
        [],
      );
    ok(target, { type: 'enterTextEdit', id: 't' });
    idle();
    ok(target, { type: 'exitTextEdit' });
    select(target, 'a');
    drag(target, 'pointerdown', 20);
    drag(target, 'pointermove', 60);
    idle();
    drag(target, 'pointerup', 60);
  });
});

const drag = (target: Editor, kind: string, x: number) =>
  target.execute({
    type: 'input',
    event: { kind, point: { x, y: 10 }, button: 0, modifiers: none } as never,
  });

/** V98-E4: what only a key event decides. */
const KEY_ONLY: ReadonlySet<string> = new Set(['opacityDigit', 'selectSibling', 'releaseTab']);

describe('V98-A02 runAction runs what the key runs', () => {
  const STARTS: readonly (readonly string[])[] = [[], ['a', 'b'], ['g'], ['t'], ['a', 'b', 'c']];
  const keymap = editorOf([]).query({ type: 'keymap' });

  it.each(keymap.filter(({ action }) => !KEY_ONLY.has(action!)))(
    '$chord $action',
    ({ chord, action, args }) => {
      for (const ids of STARTS) {
        const byKey = editorOf(LAYERS);
        const byName = editorOf(LAYERS);
        select(byKey, ...ids);
        select(byName, ...ids);
        let keyResult: CommandResult | undefined;
        let nameResult: CommandResult | undefined;
        const keyEvents = eventsOf(byKey, () => (keyResult = pressChord(byKey, chord)));
        const nameEvents = eventsOf(byName, () => (nameResult = act(byName, action!, args)));
        expect(keyResult, ids.join()).toMatchObject({ consumed: true });
        expect({ ...nameResult, consumed: true }, ids.join()).toEqual(keyResult);
        expect(nameResult).not.toHaveProperty('consumed');
        expect(stateOf(byName), ids.join()).toEqual(stateOf(byKey));
        expect(requests(nameEvents)).toEqual(requests(keyEvents));
      }
    },
  );

  it('covers every default binding', () => {
    const actions = new Set(DEFAULT_KEYMAP.map(({ action }) => action));
    expect(
      [...actions].filter((action) => !keymap.some((entry) => entry.action === action)),
    ).toEqual([]);
  });

  it('runs actions that have no chord', () => {
    const target = editorOf(LAYERS);
    select(target, 'a', 'b', 'c');
    const expected = editorOf(LAYERS);
    ok(expected, { type: 'distributeNodes', ids: ['a', 'b', 'c'], axis: 'horizontal' });
    expect(act(target, 'distribute', { axis: 'horizontal' })).toEqual(nothing);
    expect(target.getSnapshot().document).toEqual(expected.getSnapshot().document);

    select(target, 'a');
    expect(act(target, 'copy')).toMatchObject({ ok: true });
    const pasted = act(target, 'paste');
    expect(pasted).toMatchObject({ ok: true });
    expect((pasted as { ids: readonly string[] }).ids).toHaveLength(1);
    expect(target.getSnapshot().selection).toEqual((pasted as { ids: readonly string[] }).ids);

    expect(act(target, 'setTool', { tool: 'polygon' })).toEqual(nothing);
    expect(target.getSnapshot().tool).toBe('polygon');
  });

  it('refuses what is no built-in action, and bad args, and changes nothing', () => {
    const log: string[] = [];
    const target = editorOf(LAYERS, {
      extensions: [
        {
          id: 'acme',
          commands: [
            {
              id: 'acme.count',
              run: () => {
                log.push('ran');
                return { ok: true, ids: [] };
              },
            },
          ],
        },
      ],
    });
    select(target, 'a', 'b');
    const before = target.getSnapshot();
    const at = (path: string) => ({ ok: false, code: 'editor.invalid-command', path });
    expect(act(target, 'nope')).toEqual(at('/action'));
    expect(act(target, 'acme.count')).toEqual(at('/action'));
    expect(target.execute({ type: 'runAction', action: 5 } as never)).toEqual(at('/action'));
    expect(target.execute({ type: 'runAction', action: null } as never)).toEqual(at('/action'));
    expect(target.execute({ type: 'runAction' } as never)).toEqual(at('/action'));
    expect(act(target, 'align', { edge: 'up' })).toEqual(at('/args'));
    expect(act(target, 'align')).toEqual(at('/args'));
    expect(act(target, 'setTool', { tool: 'acme.none' })).toEqual(at('/args'));
    expect(act(target, 'opacityDigit', { digit: 12 })).toEqual(at('/args'));
    expect(act(target, 'undo', () => 1)).toEqual(at('/args'));
    expect(target.getSnapshot()).toBe(before);
    expect(log).toEqual([]);
  });
});

describe('V98-A03 modes, drags and what a key adds', () => {
  const twins = (enter: (target: Editor) => void) => {
    const pair = [editorOf(LAYERS), editorOf(LAYERS)] as const;
    pair.forEach(enter);
    return pair;
  };

  it('delete in path edit mode removes the selected anchors, as the key', () => {
    const [byKey, byName] = twins((target) => {
      const [id] = ok(target, {
        type: 'createPath',
        verbs: ['move', 'line', 'line', 'line', 'close'],
        points: [0, 0, 50, 0, 50, 50, 0, 50],
        fill: RED,
      });
      select(target, id!);
      ok(target, { type: 'enterPathEdit', id: id! });
      ok(target, { type: 'setPathSelection', anchors: [{ subpath: 0, anchor: 1 }] });
    });
    expect(press(byKey, { key: 'Delete' })).toMatchObject({ ok: true, consumed: true });
    expect(act(byName, 'delete')).toMatchObject({ ok: true });
    expect(stateOf(byName)).toEqual(stateOf(byKey));
    const edited = byName.getSnapshot().pathEdit!.id;
    expect(byName.query({ type: 'node', id: edited })).toMatchObject({ type: 'path' });
  });

  it('a layer action does nothing in crop mode, and Escape there ends the mode', () => {
    const target = editorOf([]);
    const [id] = ok(target, { type: 'createRectangle', frame: box(0, 0, 50, 50) });
    ok(target, { type: 'setImageFill', ids: [id!], asset: makeAsset(1, 200, 100) });
    select(target, id!);
    ok(target, { type: 'enterImageCrop', id: id! });
    const before = target.getSnapshot();
    const seen = eventsOf(target, () => {
      for (const action of ['rename', 'frameSelection', 'sectionSelection', 'swapFillStroke']) {
        expect(act(target, action)).toEqual(nothing);
      }
    });
    expect(seen).toEqual([]);
    expect(target.getSnapshot()).toBe(before);
    expect(act(target, 'exitScope')).toEqual(nothing);
    expect(target.getSnapshot().imageCrop).toBeNull();
    expect(target.getSnapshot().selection).toEqual([id]);
  });

  it('fails during a drag, which goes on', () => {
    const target = editorOf(LAYERS);
    select(target, 'a');
    drag(target, 'pointerdown', 20);
    drag(target, 'pointermove', 60);
    const during = target.getSnapshot();
    for (const [action, args] of [
      ['delete'],
      ['zoomIn'],
      ['opacityDigit', { digit: 3 }],
    ] as const) {
      expect(act(target, action, args)).toEqual({ ok: false, code: 'editor.gesture-active' });
    }
    expect(target.getSnapshot()).toBe(during);
    drag(target, 'pointermove', 70);
    drag(target, 'pointerup', 70);
    expect(target.query({ type: 'node', id: 'a' })).toMatchObject({ frame: { x: 50, y: 0 } });
    expect(target.getSnapshot().history.undoDepth).toBe(1);
  });

  it('fails during a pan with Space held', () => {
    const target = editorOf(LAYERS);
    press(target, { key: ' ', code: 'Space' });
    drag(target, 'pointerdown', 20);
    expect(act(target, 'selectAll')).toEqual({ ok: false, code: 'editor.gesture-active' });
    drag(target, 'pointerup', 20);
    expect(act(target, 'selectAll')).toMatchObject({ ok: true });
  });

  it('opacity digits never pair; siblings and an empty clipboard action are no-ops', () => {
    const target = editorOf(LAYERS);
    select(target, 'a');
    expect(act(target, 'opacityDigit', { digit: 4 })).toMatchObject({ ok: true });
    expect(act(target, 'opacityDigit', { digit: 5 })).toMatchObject({ ok: true });
    expect(target.query({ type: 'node', id: 'a' })).toMatchObject({ opacity: 0.5 });
    expect(target.getSnapshot().history.undoDepth).toBe(2);
    // The next real digit starts its own pair.
    press(target, { key: '2', code: 'Digit2' });
    expect(target.query({ type: 'node', id: 'a' })).toMatchObject({ opacity: 0.2 });

    expect(act(target, 'selectSibling', { direction: 'next' })).toMatchObject({ ok: true });
    expect(target.getSnapshot().selection).toEqual(['t']);
    select(target);
    const before = target.getSnapshot();
    expect(act(target, 'selectSibling', { direction: 'next' })).toEqual(nothing);
    expect(act(target, 'copy')).toEqual(nothing);
    expect(act(target, 'cut')).toEqual(nothing);
    expect(act(target, 'releaseTab')).toEqual(nothing);
    expect(target.getSnapshot()).toBe(before);
  });

  it('raises the three requests', () => {
    const target = editorOf(LAYERS);
    select(target, 'a');
    const seen = eventsOf(target, () => {
      for (const action of ['rename', 'showShortcuts', 'showCommands']) {
        expect(act(target, action)).toEqual(nothing);
      }
    });
    expect(seen).toEqual([
      { type: 'request', request: 'rename', id: 'a' },
      { type: 'request', request: 'showShortcuts' },
      { type: 'request', request: 'showCommands' },
    ]);
  });

  it('acts on the edited text in text edit mode, after a composition is committed', () => {
    const target = editorOf(LAYERS);
    ok(target, { type: 'enterTextEdit', id: 't' });
    const input = (event: object) => target.execute({ type: 'input', event } as Command);
    input({ kind: 'compositionstart' });
    input({ kind: 'compositionupdate', data: '가' });
    expect(target.getSnapshot().textEdit?.composition).not.toBeNull();
    expect(act(target, 'toggleTextStyle', { key: 'bold' })).toMatchObject({ ok: true });
    expect(target.getSnapshot().textEdit).toMatchObject({ id: 't', composition: null });
    expect(JSON.stringify(target.query({ type: 'node', id: 't' }))).toContain('가');
    // On a selected range the style shows in the text.
    const ranged = editorOf(LAYERS);
    ok(ranged, { type: 'enterTextEdit', id: 't' });
    expect(act(ranged, 'toggleTextStyle', { key: 'bold' })).toMatchObject({ ok: true });
    expect(ranged.getSnapshot().textEdit?.id).toBe('t');
    expect(JSON.stringify(ranged.query({ type: 'node', id: 't' }))).toContain('"weight":700');
  });

  it('fails while a press is held that is no drag yet: a marquee, a waiting press', () => {
    const refused = { ok: false, code: 'editor.gesture-active' };
    const point = (target: Editor, kind: string, x: number, y: number, ctrl = false) =>
      target.execute({
        type: 'input',
        event: { kind, point: { x, y }, button: 0, modifiers: { ...none, ctrl } } as never,
      });
    // A marquee from an empty place.
    const marquee = editorOf(LAYERS);
    point(marquee, 'pointerdown', 600, 400);
    point(marquee, 'pointermove', 650, 450);
    expect(act(marquee, 'selectAll')).toEqual(refused);
    point(marquee, 'pointerup', 650, 450);
    expect(act(marquee, 'selectAll')).toMatchObject({ ok: true });
    // V93-D8: a press with Ctrl on a layer waits for its release.
    const waiting = editorOf(LAYERS);
    select(waiting, 'g');
    point(waiting, 'pointerdown', 410, 10, true);
    const before = waiting.getSnapshot().document;
    expect(act(waiting, 'delete')).toEqual(refused);
    expect(waiting.getSnapshot().document).toBe(before);
    point(waiting, 'pointerup', 410, 10, true);
    expect(waiting.getSnapshot().selection).toEqual(['in']);
    expect(act(waiting, 'delete')).toMatchObject({ ok: true });
    // A press that the page lost.
    const lost = editorOf(LAYERS);
    point(lost, 'pointerdown', 600, 400);
    expect(
      lost.execute({ type: 'input', event: { kind: 'pointercancel', modifiers: none } }),
    ).toMatchObject({
      ok: true,
    });
    expect(act(lost, 'selectAll')).toMatchObject({ ok: true });
  });

  it("leaves the active tool's own keys to the tool", () => {
    // Escape in the eyedropper goes back to Select; the action is the keymap's, on the selection.
    const target = editorOf(LAYERS);
    select(target, 'a');
    ok(target, { type: 'setTool', tool: 'eyedropper' });
    expect(act(target, 'exitScope')).toEqual(nothing);
    expect(target.getSnapshot()).toMatchObject({ tool: 'eyedropper', selection: [] });
  });
});

const entriesOf = (target: Editor, placeImage = true) =>
  commandEntries(target.getSnapshot(), placeImage);
const entry = (entries: readonly CommandEntry[], id: string) => {
  const found = entries.find((value) => value.id === id);
  expect(found, id).toBeDefined();
  return found!;
};
const runIn = (target: Editor, value: CommandEntry) =>
  value.run((command) => target.execute(command));

describe('V98-A04 the list', () => {
  it('places every built-in action: an entry, or a named exclusion', () => {
    const ids = new Set(entriesOf(editorOf([])).map(({ id }) => id));
    for (const action of BUILTIN_ACTIONS) {
      const named = NAMED_ACTIONS.filter((value) => value.action === action);
      expect(named.length, action).toBeGreaterThan(0);
      if (NOT_SEARCHED.has(action)) continue;
      for (const { args = {} } of named) {
        expect(ids.has([action, ...Object.values(args).map(String)].join('-')), action).toBe(true);
      }
    }
    for (const action of [...NOT_SEARCHED, ...NEEDS_SELECTION]) {
      expect(action === 'pan' || BUILTIN_ACTIONS.has(action), action).toBe(true);
    }
  });

  it('has unique IDs and names, in the groups of the shortcut list', () => {
    const entries = entriesOf(editorOf([]));
    expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
    expect(new Set(entries.map(({ label }) => label)).size).toBe(entries.length);
    expect([...new Set(entries.map(({ group }) => group))]).toEqual([
      'Tools',
      'View',
      'Selection',
      'Edit',
      'Arrange',
      'Groups and layout',
      'Shape',
      'Text',
      'Components',
    ]);
    expect(entries.some(({ label }) => label === 'Search commands')).toBe(false);
    expect(entries.some(({ label }) => label.startsWith('Move by'))).toBe(false);
  });

  it('sends commands the editor takes, for every entry', () => {
    for (const ids of [[], ['a', 'b'], ['g']]) {
      const count = entriesOf(editorOf(LAYERS)).length;
      for (let index = 0; index < count; index += 1) {
        const target = editorOf(LAYERS);
        select(target, ...ids);
        const value = entriesOf(target)[index]!;
        // Place image and the "Copy as" entries (V-104) send no command.
        if (value.placeImage === true || value.copyAs !== undefined) continue;
        const result = value.run((command) => {
          const done = target.execute(command);
          const refused =
            !done.ok &&
            (done.code === 'editor.invalid-command' || done.code === 'editor.unknown-command');
          expect(refused, value.id).toBe(false);
          return done;
        });
        // A disabled component button sends nothing.
        if (result === null) expect(value.disabled, value.id).toBe(true);
      }
    }
  });

  it('shows the live chord, none for an unbound action, and the fixed ones', () => {
    const target = editorOf([]);
    const entries = entriesOf(target);
    expect(entry(entries, 'align-left').shortcut).toBe('Alt+A');
    expect(entry(entries, 'distribute-horizontal').shortcut).toBe('Alt+Shift+H');
    expect(entry(entries, 'setTool-polygon').shortcut).toBeNull();
    expect(entry(entries, 'copy').shortcut).toBe('Ctrl+C');
    expect(entry(entries, 'showShortcuts').shortcut).toBe('Ctrl+Shift+/');
    expect(entry(entries, 'placeImage')).toMatchObject({
      shortcut: 'Ctrl+Shift+K',
      placeImage: true,
    });
    expect(entry(entriesOf(target, false), 'placeImage').shortcut).toBeNull();
    expect(entry(entriesOf(editorOf([], { platform: 'mac' })), 'copy').shortcut).toBe('⌘+C');
    ok(target, {
      type: 'setKeymap',
      bindings: [
        { chord: 'Alt+A', action: null },
        { chord: 'Mod+J', action: 'align', args: { edge: 'left' } },
        { chord: 'Mod+Shift+C', action: 'copy' },
      ],
    });
    expect(entry(entriesOf(target), 'align-left').shortcut).toBe('Ctrl+J');
    expect(entry(entriesOf(target), 'copy').shortcut).toBe('Ctrl+Shift+C');
    // A binding of the action with other args does something else than the entry.
    ok(target, {
      type: 'setKeymap',
      bindings: [{ chord: 'Mod+J', action: 'duplicate', args: { offset: { x: 50, y: 0 } } }],
    });
    expect(entry(entriesOf(target), 'duplicate').shortcut).toBe('Ctrl+D');
    ok(target, {
      type: 'setKeymap',
      bindings: [
        { chord: 'Mod+D', action: null },
        { chord: 'Mod+J', action: 'duplicate', args: { offset: { x: 50, y: 0 } } },
        { chord: 'Mod+K', action: 'align', args: { edge: 'right' } },
      ],
    });
    expect(entry(entriesOf(target), 'duplicate').shortcut).toBeNull();
    expect(entry(entriesOf(target), 'align-left').shortcut).toBe('Alt+A');
    expect(entry(entriesOf(target), 'align-right').shortcut).toBe('Alt+D');
  });

  it("lists an extension's bindings under Other and runs them", () => {
    const log: string[] = [];
    const target = editorOf(LAYERS, {
      extensions: [
        {
          id: 'acme',
          commands: [
            {
              id: 'acme.count',
              run: (args) => {
                log.push(JSON.stringify(args));
                return { ok: true, ids: [] };
              },
            },
          ],
          bindings: [{ chord: 'F8', action: 'acme.count', args: { by: 2 } }],
        },
      ],
    });
    const other = entriesOf(target).filter(({ group }) => group === 'Other');
    expect(other).toMatchObject([
      { id: 'other-F8', label: 'acme.count', shortcut: 'F8', disabled: false },
    ]);
    expect(runIn(target, other[0]!)).toEqual(nothing);
    expect(log).toEqual(['{"by":2}']);
    // The shortcut list and the search agree on what has no name.
    const keymap: KeyBinding[] = [
      ...target.query({ type: 'keymap' }),
      { chord: 'F9', action: 'setTool', args: { tool: 'acme.tool' } },
    ];
    const listed = shortcutGroups(keymap)
      .at(-1)!
      .rows.map(({ label }) => label);
    const searched = commandEntries({ ...target.getSnapshot(), keymap })
      .filter(({ group }) => group === 'Other')
      .map(({ label }) => label);
    expect(searched).toEqual(listed);
  });

  it('snapping and the component entries act', () => {
    const target = editorOf(LAYERS);
    expect(runIn(target, entry(entriesOf(target), 'setSnapping'))).toEqual(nothing);
    expect(target.getSnapshot().snapping).toBe(false);
    expect(runIn(target, entry(entriesOf(target), 'setSnapping'))).toEqual(nothing);
    expect(target.getSnapshot().snapping).toBe(true);
    expect(entry(entriesOf(target), 'create-symbol')).toMatchObject({
      label: 'Create component',
      group: 'Components',
      disabled: true,
    });
    select(target, 'a');
    const made = runIn(target, entry(entriesOf(target), 'create-symbol'));
    expect(made).toMatchObject({ ok: true });
    const [symbol] = target.getSnapshot().selection;
    expect(target.query({ type: 'node', id: symbol! })).toMatchObject({ type: 'symbol' });
    expect(entry(entriesOf(target), 'create-instance').disabled).toBe(false);
    expect(entry(entriesOf(target), 'detach').disabled).toBe(true);
  });
});

describe('V98-A05 greyed entries', () => {
  it('follows the selection, the history, the path edit mode and the kept style', () => {
    const target = editorOf(LAYERS);
    const disabledIds = () =>
      new Set(
        entriesOf(target)
          .filter((value) => value.disabled)
          .map(({ id }) => id),
      );
    let off = disabledIds();
    for (const id of [
      'group',
      'delete',
      'align-left',
      'undo',
      'redo',
      'togglePathClosed',
      'pasteStyle',
      'selectSibling-next',
      'toggleTextStyle-bold',
      'toggleTextList-bullet',
    ]) {
      expect(off.has(id), id).toBe(true);
    }
    for (const id of ['selectAll', 'zoomIn', 'setTool-rectangle', 'paste', 'toggleRulers']) {
      expect(off.has(id), id).toBe(false);
    }
    select(target, 'a');
    ok(target, { type: 'nudgeNodes', ids: ['a'], dx: 1, dy: 0 });
    off = disabledIds();
    for (const id of ['group', 'delete', 'align-left', 'undo', 'copyStyle']) {
      expect(off.has(id), id).toBe(false);
    }
    // A kept style, and still a layer to give it to.
    expect(off.has('pasteStyle')).toBe(true);
    ok(target, { type: 'copyStyle' });
    expect(disabledIds().has('pasteStyle')).toBe(false);
    select(target);
    expect(disabledIds().has('pasteStyle')).toBe(true);
    ok(target, { type: 'undo' });
    expect(disabledIds().has('redo')).toBe(false);
    const [path] = ok(target, {
      type: 'createPath',
      verbs: ['move', 'line', 'line'],
      points: [0, 0, 50, 0, 50, 50],
      fill: null,
      stroke: { color: RED, width: 1, cap: 'butt', join: 'miter', miterLimit: 4, dash: null },
    });
    ok(target, { type: 'enterPathEdit', id: path! });
    expect(disabledIds().has('togglePathClosed')).toBe(false);
  });

  it('an entry greyed for an empty selection would change nothing', () => {
    const count = entriesOf(editorOf(LAYERS)).length;
    let checked = 0;
    for (let index = 0; index < count; index += 1) {
      const target = editorOf(LAYERS);
      const value = entriesOf(target)[index]!;
      if (!value.disabled) continue;
      checked += 1;
      const before = target.getSnapshot();
      const seen = eventsOf(target, () => runIn(target, value));
      expect(seen, value.id).toEqual([]);
      expect(target.getSnapshot(), value.id).toBe(before);
    }
    expect(checked).toBeGreaterThan(NEEDS_SELECTION.size);
  });
});

describe('V98-A06 search', () => {
  const entries = entriesOf(editorOf([]));
  const labels = (query: string) => searchCommands(entries, query).map(({ label }) => label);

  it('gives the whole list for an empty query', () => {
    expect(searchCommands(entries, '')).toBe(entries);
    expect(searchCommands(entries, '   ')).toBe(entries);
  });

  it('orders by how the name matches, then by the list', () => {
    // Begins with the query; then a word begins with it; then it is inside a word.
    expect(labels('al')).toEqual([
      'Align left',
      'Align horizontal centres',
      'Align right',
      'Align top',
      'Align vertical centres',
      'Align bottom',
      'Select all',
      'Scale',
      'Distribute horizontal spacing',
      'Distribute vertical spacing',
      'Flip horizontal',
      'Flip vertical',
      'Italic',
    ]);
    expect(labels('ALIGN   Left')).toEqual(['Align left']);
    // Words match in any order, inside a word too.
    expect(labels('le al')).toEqual(['Align left', 'Scale', 'Select all']);
    expect(labels('ali le')[0]).toBe('Align left');
    expect(labels('pen')).toEqual(['Pen', 'Pencil', 'Open or close path']);
  });

  it("matches a group's name after the names", () => {
    expect(labels('text')).toEqual([
      'Text',
      // V-106: a name that holds the word comes before the matches by group.
      'Select same text properties',
      'Find and replace text',
      'Increase text size',
      'Decrease text size',
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Bullet list',
      'Numbered list',
      'Increase list level',
      'Decrease list level',
    ]);
    expect(labels('rectangle tool')).toEqual(['Rectangle']);
    expect(labels('component')).toEqual([
      'Select same component',
      'Create component',
      'Go to main component',
      'Create instance',
      'Detach instance',
    ]);
  });

  it('gives nothing when a word matches nowhere', () => {
    expect(labels('zzz')).toEqual([]);
    expect(labels('align zzz')).toEqual([]);
  });

  it('steps over disabled rows and wraps', () => {
    const rows = [true, false, true, false, false].map((off, index): CommandEntry => ({
      ...entries[index]!,
      disabled: off,
    }));
    expect(nextCommandIndex(rows, -1, 1)).toBe(1);
    expect(nextCommandIndex(rows, -1, -1)).toBe(4);
    expect(nextCommandIndex(rows, 1, 1)).toBe(3);
    expect(nextCommandIndex(rows, 4, 1)).toBe(1);
    expect(nextCommandIndex(rows, 1, -1)).toBe(4);
    expect(nextCommandIndex([rows[0]!, rows[2]!], -1, 1)).toBe(-1);
    expect(nextCommandIndex([], -1, 1)).toBe(-1);
  });
});
