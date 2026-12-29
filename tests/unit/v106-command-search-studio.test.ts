import { describe, expect, it } from 'vitest';
import { STUDIO_CONTROLS, studioCommands } from '../../apps/next-host/src/v106-studio-commands.js';
import { createCounterIdSource, createEditor } from '../../packages/editor-core/src/index.js';
import {
  commandEntries,
  nextCommandIndex,
  searchCommands,
  type HostCommand,
} from '../../packages/ui/src/command-search-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';
import { box, documentOf, ok, rect, text, type Loose } from '../support/v78-layout-documents.js';
import { contextMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { NAMED_ACTIONS } from '../../packages/ui/src/shortcut-model.js';

// V-106 contract (docs/plans/viz-v106-command-search-studio-contract.md): V106-A01 to A03.

const snapshot = () =>
  createEditor({
    document: documentOf([]),
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    platform: 'other',
    extensions: [
      {
        id: 'acme',
        commands: [{ id: 'acme.count', run: () => ({ ok: true, ids: [] }) }],
        bindings: [{ chord: 'F8', action: 'acme.count' }],
      },
    ],
  }).getSnapshot();

describe('V106-A01 host commands in the list', () => {
  const log: string[] = [];
  const host: HostCommand[] = [
    { id: 'new-file', label: 'New file', group: 'File', run: () => log.push('new') },
    {
      id: 'print',
      label: 'Print',
      group: 'File',
      shortcut: 'Ctrl+P',
      disabled: true,
      run: () => log.push('print'),
    },
    { id: 'add-page', label: 'Add page', group: 'Pages', run: () => log.push('page') },
  ];

  it('stand after the named entries and before Other, in the order given', () => {
    const before = commandEntries(snapshot());
    const entries = commandEntries(snapshot(), true, true, host);
    const ids = entries.map(({ id }) => id);
    const at = ids.indexOf('host-new-file');
    expect(ids.slice(at, at + 4)).toEqual([
      'host-new-file',
      'host-print',
      'host-add-page',
      'other-F8',
    ]);
    expect(ids.filter((id) => !id.startsWith('host-'))).toEqual(before.map(({ id }) => id));
    expect(entries.slice(at, at + 3)).toMatchObject([
      { label: 'New file', group: 'File', shortcut: null, disabled: false },
      { label: 'Print', group: 'File', shortcut: 'Ctrl+P', disabled: true },
      { label: 'Add page', group: 'Pages', shortcut: null, disabled: false },
    ]);
  });

  it('are found by name and by group, and run without an editor command', () => {
    const entries = commandEntries(snapshot(), true, true, host);
    expect(searchCommands(entries, 'new fi').map(({ id }) => id)).toEqual(['host-new-file']);
    const byGroup = searchCommands(entries, 'pages').map(({ id }) => id);
    expect(byGroup).toContain('host-add-page');
    const sent: unknown[] = [];
    const result = searchCommands(entries, 'add page')[0]!.run((command) => {
      sent.push(command);
      return { ok: true, ids: [] };
    });
    expect(result).toBeNull();
    expect(sent).toEqual([]);
    expect(log).toEqual(['page']);
  });

  it('skips a disabled one with the arrow keys', () => {
    const matches = searchCommands(commandEntries(snapshot(), true, true, host), 'file');
    const ids = matches.map(({ id }) => id);
    const print = ids.indexOf('host-print');
    expect(print).toBeGreaterThan(0);
    expect(matches[print]!.disabled).toBe(true);
    expect(nextCommandIndex(matches, print - 1, 1)).not.toBe(print);
  });

  it('has no host entry without the prop', () => {
    const ids = commandEntries(snapshot()).map(({ id }) => id);
    expect(ids.some((id) => id.startsWith('host-'))).toBe(false);
    expect(ids).toContain('setTool-select');
    expect(ids).toContain('other-F8');
  });
});

type Fake = { disabled: boolean; textContent: string; clicks: number; click: () => void };

/** A root that answers `button[data-testid="…"]` from `controls`. */
function rootOf(controls: Record<string, Fake>) {
  return {
    querySelector: (selector: string) =>
      controls[/^button\[data-testid="(.+)"\]$/u.exec(selector)?.[1] ?? ''] ?? null,
  } as unknown as ParentNode;
}
const control = (textContent = '', disabled = false): Fake => {
  const fake: Fake = { disabled, textContent, clicks: 0, click: () => void (fake.clicks += 1) };
  return fake;
};
const allControls = () =>
  Object.fromEntries(STUDIO_CONTROLS.map(({ testId }) => [testId, control('  Export\n page ')]));

describe('V106-A03 the commands of the studio', () => {
  it('lists the ten controls with their groups, and the export button by its text', () => {
    expect(
      studioCommands(rootOf(allControls())).map(({ id, label, group, disabled }) => [
        id,
        label,
        group,
        disabled,
      ]),
    ).toEqual([
      ['new-file', 'New file', 'File', false],
      ['save-file', 'Save file', 'File', false],
      ['open-file', 'Open file…', 'File', false],
      ['files', 'Show all files', 'File', false],
      ['version-history', 'Version history', 'File', false],
      ['import-svg', 'Import SVG…', 'File', false],
      ['export', 'Export page', 'File', false],
      ['add-page', 'Add page', 'Pages', false],
      ['duplicate-page', 'Duplicate page', 'Pages', false],
      ['remove-page', 'Remove page', 'Pages', false],
    ]);
  });

  it('greys the command of a disabled control and leaves a missing one out', () => {
    const controls = allControls();
    controls['remove-page']!.disabled = true;
    delete controls['files'];
    const commands = studioCommands(rootOf(controls));
    expect(commands.find(({ id }) => id === 'remove-page')!.disabled).toBe(true);
    expect(commands.some(({ id }) => id === 'files')).toBe(false);
    expect(commands).toHaveLength(9);
  });

  it('presses the control once, and not one that has gone or is disabled by then', () => {
    const controls = allControls();
    const commands = studioCommands(rootOf(controls));
    const run = (id: string) => commands.find((command) => command.id === id)!.run();
    run('new-file');
    expect(controls['new-file']!.clicks).toBe(1);
    expect(Object.values(controls).reduce((sum, { clicks }) => sum + clicks, 0)).toBe(1);
    controls['save-file']!.disabled = true;
    run('save-file');
    expect(controls['save-file']!.clicks).toBe(0);
    const gone = controls['add-page']!;
    delete controls['add-page'];
    run('add-page');
    expect(gone.clicks).toBe(0);
    // The control of the moment is pressed, not the one read when the list was made.
    const next = control();
    controls['add-page'] = next;
    run('add-page');
    expect(next.clicks).toBe(1);
  });
});

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const solid = (color: typeof RED) => ({ fill: color });
const SAME_IDS = ['fill', 'stroke', 'effect', 'font', 'text', 'component'].map(
  (property) => `select-same-${property}`,
);

describe('V106-A02 the "Select same" entries', () => {
  const layers: Loose[] = [
    rect('a', 'p1', box(0, 0, 40, 20), solid(RED)),
    rect('b', 'p1', box(100, 0, 40, 20), solid(RED)),
    rect('c', 'p1', box(200, 0, 40, 20), solid(BLUE)),
    text('t', 'p1', box(0, 200, 40, 20), 'abcd'),
  ];
  const editorOf = () =>
    createEditor({
      document: documentOf(layers),
      ids: createCounterIdSource('n'),
      textLayout: createFakeTextLayout(),
      platform: 'other',
    });
  const sames = (target: ReturnType<typeof editorOf>) =>
    commandEntries(target.getSnapshot()).filter(({ id }) => id.startsWith('select-same-'));

  it("lists six entries in the menu's order under Selection, after its names", () => {
    const entries = commandEntries(editorOf().getSnapshot());
    const ids = entries.map(({ id }) => id);
    const at = ids.indexOf('select-same-fill');
    expect(ids.slice(at, at + 6)).toEqual(SAME_IDS);
    expect(
      entries.slice(at, at + 6).map(({ label, group, shortcut }) => [label, group, shortcut]),
    ).toEqual([
      ['Select same fill', 'Selection', null],
      ['Select same stroke', 'Selection', null],
      ['Select same effects', 'Selection', null],
      ['Select same font', 'Selection', null],
      ['Select same text properties', 'Selection', null],
      ['Select same component', 'Selection', null],
    ]);
    expect(entries[at - 1]!.group).toBe('Selection');
    expect(entries[at + 6]!.group).not.toBe('Selection');
    // Every name of Selection that is searched stands before them.
    const named = NAMED_ACTIONS.filter(({ group }) => group === 'Selection').map(
      ({ label }) => label,
    );
    const before = new Set(entries.slice(0, at).map(({ label }) => label));
    expect(named.filter((label) => !before.has(label)).length).toBeLessThan(named.length);
    expect(entries.slice(at + 6).some(({ label }) => named.includes(label))).toBe(false);
  });

  it('is disabled with none or two layers selected, without the property and without a match', () => {
    const target = editorOf();
    expect(sames(target).map(({ disabled }) => disabled)).toEqual(Array(6).fill(true));
    ok(target, { type: 'setSelection', ids: ['a', 'b'] });
    expect(sames(target).map(({ disabled }) => disabled)).toEqual(Array(6).fill(true));
    // One red rectangle of two: the fill matches; it has no stroke, effect, font or component.
    ok(target, { type: 'setSelection', ids: ['a'] });
    expect(sames(target).map(({ disabled }) => disabled)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
    ]);
    // The only blue one has the property and no match.
    ok(target, { type: 'setSelection', ids: ['c'] });
    expect(sames(target)[0]!.disabled).toBe(true);
    const before = target.getSnapshot();
    expect(sames(target)[0]!.run((command) => target.execute(command))).toBeNull();
    expect(target.getSnapshot()).toBe(before);
  });

  it('agrees with the menu on which items can run, and selects what the item selects', () => {
    for (const id of ['a', 'c', 't']) {
      const target = editorOf();
      ok(target, { type: 'setSelection', ids: [id] });
      const snapshot = target.getSnapshot();
      const menu = contextMenuItems({ snapshot, point: { x: 0, y: 0 } }).flat();
      for (const entry of sames(target)) {
        const item = menu.find((value) => value.testId === `context-${entry.id}`);
        expect([id, entry.id, entry.disabled]).toEqual([
          id,
          entry.id,
          item === undefined || item.disabled,
        ]);
      }
    }
    const target = editorOf();
    ok(target, { type: 'setSelection', ids: ['a'] });
    const result = sames(target)[0]!.run((command) => target.execute(command));
    expect(result).toMatchObject({ ok: true });
    expect([...target.getSnapshot().selection].sort()).toEqual(['a', 'b']);
  });
});
