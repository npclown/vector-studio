import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCounterIdSource,
  createEditor,
  type Command,
  type Editor,
} from '@vector-studio/editor-core';
// From the package, as the UI imports them: the notices are kept per module instance.
import { copyAs, subscribeCopyAsNotices, type CopyAsNotice } from '@vector-studio/react';
import { CanvasInput } from '../../packages/react/src/canvas-input.js';
import { commandEntries } from '../../packages/ui/src/command-search-model.js';
import { runItem } from '../../packages/ui/src/context-menu.js';
import { contextMenuItems, layerMenuItems } from '../../packages/ui/src/context-menu-model.js';
import { copyAsNoticeText } from '../../packages/ui/src/editor-toolbar-model.js';
import { shortcutGroups } from '../../packages/ui/src/shortcut-model.js';
import { createFakeTextLayout } from '../support/fake-text-layout.js';

// V-104 contract (docs/plans/viz-v104-copy-as-contract.md), V104-A1 to A3: `copyAs` against a
// real editor and a stand-in for `navigator.clipboard`, the menu items, the canvas's key and the
// texts. The PNG itself needs a browser's canvas: tests/v104-copy-as.

function editor(platform: 'mac' | 'other' = 'other'): Editor {
  return createEditor({
    ids: createCounterIdSource('n'),
    platform,
    textLayout: createFakeTextLayout(),
  });
}

function ok(target: Editor, command: Command): readonly string[] {
  const result = target.execute(command);
  if (!result.ok) throw new Error(`${command.type}: ${result.code} ${result.path ?? ''}`);
  return result.ids;
}

const rect = (target: Editor, x = 10) =>
  ok(target, { type: 'createRectangle', frame: { x, y: 20, width: 30, height: 40 } })[0]!;

/** A selected rectangle, the notices raised for the editor, and its state to compare later. */
function scene() {
  const target = editor();
  const id = rect(target);
  ok(target, { type: 'setSelection', ids: [id] });
  const notices: CopyAsNotice[] = [];
  subscribeCopyAsNotices(target, (notice) => notices.push(notice));
  const before = { document: target.getSnapshot().document, history: target.getSnapshot().history };
  return { target, id, notices, before };
}

/** Stands in for `navigator.clipboard`: the texts written, or a refusal. */
function fakeClipboard(refuse?: Error) {
  const texts: string[] = [];
  const clipboard = {
    writeText: (text: string) => {
      if (refuse !== undefined) return Promise.reject(refuse);
      texts.push(text);
      return Promise.resolve();
    },
  };
  vi.stubGlobal('navigator', { clipboard });
  return texts;
}

afterEach(() => vi.unstubAllGlobals());

describe('V104-A1 copyAs', () => {
  it('writes the SVG export of the selection as text and raises one notice', async () => {
    const { target, id, notices, before } = scene();
    const texts = fakeClipboard();
    const notice = await copyAs(target, 'svg');
    expect(notice).toEqual({ format: 'svg', outcome: 'copied' });
    expect(notices).toEqual([notice]);
    expect(texts).toEqual([target.query({ type: 'exportSvg', ids: [id] })]);
    expect(texts[0]).toMatch(/^<svg /u);
    // Neither the document, the undo history nor the editor's own clipboard changes.
    expect(target.getSnapshot().document).toBe(before.document);
    expect(target.getSnapshot().history).toEqual(before.history);
    expect(target.query({ type: 'clipboard' })).toBeNull();
  });

  it('copies the listed nodes instead of the selection', async () => {
    const { target } = scene();
    const other = rect(target, 200);
    const texts = fakeClipboard();
    await copyAs(target, 'svg', { ids: [other] });
    expect(texts).toEqual([target.query({ type: 'exportSvg', ids: [other] })]);
  });

  it.each(['png', 'svg'] as const)('is empty for %s when nothing would draw', async (format) => {
    const { target, id, notices } = scene();
    const texts = fakeClipboard();
    ok(target, { type: 'setLayerState', ids: [id], visible: false });
    expect(await copyAs(target, format)).toEqual({ format, outcome: 'empty' });
    ok(target, { type: 'setSelection', ids: [] });
    expect(await copyAs(target, format)).toEqual({ format, outcome: 'empty' });
    expect(texts).toEqual([]);
    expect(notices).toHaveLength(2);
  });

  it('resolves a failure with its reason and never rejects', async () => {
    const { target, notices } = scene();
    fakeClipboard(new Error('Write permission denied.'));
    expect(await copyAs(target, 'svg')).toEqual({
      format: 'svg',
      outcome: 'failed',
      reason: 'Write permission denied.',
    });
    // No clipboard at all (not a secure page), and no image support.
    vi.stubGlobal('navigator', {});
    expect(await copyAs(target, 'svg')).toEqual({
      format: 'svg',
      outcome: 'failed',
      reason: 'this page cannot write to the clipboard',
    });
    expect(await copyAs(target, 'png')).toEqual({
      format: 'png',
      outcome: 'failed',
      reason: 'this page cannot write images to the clipboard',
    });
    expect(notices.map(({ outcome }) => outcome)).toEqual(['failed', 'failed', 'failed']);
  });

  it('stops telling a listener that unsubscribed, and survives one that throws', async () => {
    const { target } = scene();
    fakeClipboard();
    const seen: string[] = [];
    subscribeCopyAsNotices(target, () => {
      throw new Error('listener');
    });
    const off = subscribeCopyAsNotices(target, ({ outcome }) => seen.push(outcome));
    await copyAs(target, 'svg');
    off();
    await copyAs(target, 'svg');
    expect(seen).toEqual(['copied']);
  });
});

describe('V104-A1 copyAs as PNG, with a stand-in clipboard', () => {
  /** `write` and `ClipboardItem` stand-ins; `settle` is what `write` does with the image. */
  function fakeImageClipboard(settle: (image: Promise<Blob>) => Promise<void>) {
    const writes: Record<string, unknown>[][] = [];
    class FakeItem {
      constructor(readonly data: Record<string, unknown>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeItem);
    vi.stubGlobal('navigator', {
      clipboard: {
        write: (items: FakeItem[]) => {
          writes.push(items.map((item) => item.data));
          return settle(items[0]!.data['image/png'] as Promise<Blob>);
        },
      },
    });
    return writes;
  }

  it('starts the write in the same task, with the image as a promise (V104-C3)', async () => {
    const { target } = scene();
    const writes = fakeImageClipboard(() => Promise.resolve());
    const pending = copyAs(target, 'png');
    // Before anything was awaited: still inside the key or click that called it.
    expect(writes).toHaveLength(1);
    expect(Object.keys(writes[0]![0]!)).toEqual(['image/png']);
    expect(writes[0]![0]!['image/png']).toBeInstanceOf(Promise);
    expect(await pending).toEqual({ format: 'png', outcome: 'copied' });
  });

  it("fails with the painting's reason, not the write's refusal of it (V104-C4)", async () => {
    const { target, notices } = scene();
    // As a browser does: the write waits for the image and refuses when it fails.
    fakeImageClipboard((image) =>
      image.then(
        () => undefined,
        () => Promise.reject(new Error('the write refused the image')),
      ),
    );
    const notice = await copyAs(target, 'png', { scale: 99 });
    expect(notice).toEqual({
      format: 'png',
      outcome: 'failed',
      reason: 'exportPng: scale 99 is outside (0, 16]',
    });
    expect(notices).toEqual([notice]);
  });
});

describe('V104-A2 the menu items and the key', () => {
  const groupOf = (target: Editor) =>
    contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } }).find((group) =>
      group.some((entry) => entry.copyAs !== undefined),
    );

  it('offers both after the clipboard group, for a selection only', () => {
    const { target } = scene();
    const groups = contextMenuItems({ snapshot: target.getSnapshot(), point: { x: 0, y: 0 } });
    expect(
      groups[1]!.map(({ testId, label, shortcut, disabled, copyAs: format }) => ({
        testId,
        label,
        shortcut,
        disabled,
        format,
      })),
    ).toEqual([
      {
        testId: 'context-copy-as-png',
        label: 'Copy as PNG',
        shortcut: 'Ctrl+Shift+C',
        disabled: false,
        format: 'png',
      },
      {
        testId: 'context-copy-as-svg',
        label: 'Copy as SVG',
        shortcut: null,
        disabled: false,
        format: 'svg',
      },
      {
        testId: 'context-copy-as-css',
        label: 'Copy as CSS',
        shortcut: null,
        disabled: false,
        format: 'css',
      },
    ]);
    expect(layerMenuItems(target.getSnapshot(), () => {})[2]!.map(({ testId }) => testId)).toEqual([
      'context-copy-as-png',
      'context-copy-as-svg',
      'context-copy-as-css',
    ]);
    ok(target, { type: 'setSelection', ids: [] });
    expect(groupOf(target)).toBeUndefined();
  });

  it('shows the Mac chord on a Mac keymap', () => {
    const target = editor('mac');
    ok(target, { type: 'setSelection', ids: [rect(target)] });
    expect(groupOf(target)![0]!.shortcut).toBe('⌘+Shift+C');
  });

  it('copies through runItem without a command', async () => {
    const { target, id, notices } = scene();
    const texts = fakeClipboard();
    const commands: Command[] = [];
    const execute = (command: Command) => {
      commands.push(command);
      return target.execute(command);
    };
    const entry = groupOf(target)![1]!;
    expect(await runItem(target, execute, entry, { x: 0, y: 0 })).toBeNull();
    expect(commands).toEqual([]);
    expect(texts).toEqual([target.query({ type: 'exportSvg', ids: [id] })]);
    expect(notices).toEqual([{ format: 'svg', outcome: 'copied' }]);
  });

  const key = (extra: Record<string, boolean | string>) => {
    let prevented = 0;
    return {
      event: {
        key: 'C',
        code: 'KeyC',
        repeat: false,
        isComposing: false,
        shiftKey: true,
        altKey: false,
        metaKey: false,
        ctrlKey: true,
        ...extra,
        preventDefault: () => (prevented += 1),
      },
      prevented: () => prevented,
    };
  };

  function host() {
    const target = editor();
    const commands: Command[] = [];
    const execute = target.execute.bind(target);
    target.execute = (command) => {
      commands.push(command);
      return execute(command);
    };
    const input = new CanvasInput(
      target,
      () => 400,
      () => null,
    );
    let copies = 0;
    input.copyAsPng = () => (copies += 1);
    return { target, input, commands, copies: () => copies };
  }

  it('runs the host copy on Ctrl or Cmd+Shift+C, prevented, and not through the editor', () => {
    const { input, commands, copies } = host();
    for (const mod of [{}, { ctrlKey: false, metaKey: true }]) {
      const { event, prevented } = key(mod);
      input.keyDown(event);
      expect(prevented()).toBe(1);
    }
    expect(copies()).toBe(2);
    // A held key is prevented and copies once.
    const held = key({ repeat: true });
    input.keyDown(held.event);
    expect(held.prevented()).toBe(1);
    expect(copies()).toBe(2);
    expect(commands.filter((command) => command.type === 'input')).toEqual([]);
  });

  it('leaves other chords, a host that turned it off and text edit mode alone', () => {
    const { target, input, commands, copies } = host();
    input.keyDown(key({ shiftKey: false }).event);
    input.keyDown(key({ ctrlKey: false }).event);
    input.keyDown(key({ altKey: true }).event);
    input.keyDown(key({ code: 'KeyV' }).event);
    input.keyDown(key({ isComposing: true }).event);
    expect(copies()).toBe(0);
    const sent = commands.length;
    const [id] = ok(target, {
      type: 'createText',
      frame: { x: 0, y: 0, width: 10, height: 10 },
      runs: [{ text: 'x', family: 'Test', size: 10, color: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    ok(target, { type: 'enterTextEdit', id: id!, anchor: 1, focus: 1 });
    input.keyDown(key({}).event);
    expect(copies()).toBe(0);
    ok(target, { type: 'exitTextEdit' });
    input.copyAsPng = null;
    input.keyDown(key({}).event);
    expect(copies()).toBe(0);
    expect(commands.length).toBeGreaterThan(sent);
  });
});

describe('V104-A2 the command search', () => {
  const entries = (target: Editor, copyAsPng = true) =>
    commandEntries(target.getSnapshot(), true, copyAsPng).filter(
      (entry) => entry.copyAs !== undefined,
    );

  it('lists both, disabled without a selection, and neither sends a command', () => {
    const { target } = scene();
    expect(
      entries(target).map(({ id, label, shortcut, disabled, copyAs: format }) => ({
        id,
        label,
        shortcut,
        disabled,
        format,
      })),
    ).toEqual([
      {
        id: 'copyAsPng',
        label: 'Copy as PNG',
        shortcut: 'Ctrl+Shift+C',
        disabled: false,
        format: 'png',
      },
      { id: 'copyAsSvg', label: 'Copy as SVG', shortcut: null, disabled: false, format: 'svg' },
      { id: 'copyAsCss', label: 'Copy as CSS', shortcut: null, disabled: false, format: 'css' },
    ]);
    expect(entries(target, false)[0]!.shortcut).toBeNull();
    for (const entry of entries(target)) {
      expect(
        entry.run(() => {
          throw new Error('no command');
        }),
      ).toBeNull();
    }
    ok(target, { type: 'setSelection', ids: [] });
    expect(entries(target).map(({ disabled }) => disabled)).toEqual([true, true, true]);
  });
});

describe('V104-A3 the texts', () => {
  it('names each outcome', () => {
    expect(copyAsNoticeText({ format: 'png', outcome: 'copied' })).toBe('Copied as PNG');
    expect(copyAsNoticeText({ format: 'svg', outcome: 'copied' })).toBe('Copied as SVG');
    expect(copyAsNoticeText({ format: 'svg', outcome: 'copied', omitted: 2 })).toBe(
      'Copied as SVG. Background blur is left out of SVG (2 layers). Use PNG to keep it.',
    );
    expect(copyAsNoticeText({ format: 'png', outcome: 'empty' })).toBe(
      'Nothing to copy as PNG: the selection draws nothing',
    );
    expect(copyAsNoticeText({ format: 'svg', outcome: 'failed', reason: 'denied' })).toBe(
      'Not copied as SVG: denied',
    );
  });

  it('lists the key among the shortcuts unless the host turned it off', () => {
    const row = (groups: ReturnType<typeof shortcutGroups>, label: string) =>
      groups.flatMap(({ rows }) => rows).find((entry) => entry.label === label)?.chords;
    const keymap = editor().query({ type: 'keymap' });
    expect(row(shortcutGroups(keymap), 'Copy as PNG')).toEqual(['Ctrl+Shift+C']);
    expect(row(shortcutGroups(editor('mac').query({ type: 'keymap' })), 'Copy as PNG')).toEqual([
      '⌘+Shift+C',
    ]);
    expect(row(shortcutGroups(keymap, true, false), 'Copy as PNG')).toBeUndefined();
    // The canvas takes the key before the keymap, so a binding on it does not run.
    const taken = [...keymap, { chord: 'Ctrl+Shift+KeyC', action: 'undo' }];
    expect(row(shortcutGroups(taken), 'Undo')).toEqual(['Ctrl+Z']);
    expect(row(shortcutGroups(taken, true, false), 'Undo')).toEqual(['Ctrl+Z', 'Ctrl+Shift+C']);
  });
});
