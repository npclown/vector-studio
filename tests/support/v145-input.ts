import {
  createCounterIdSource,
  createEditor,
  type CommandResult,
  type Editor,
  type EditorEvent,
  type Modifiers,
  type PagePoint,
} from '../../packages/editor-core/src/index.js';
import { createFakeTextLayout } from './fake-text-layout.js';
import { documentOf, ok, type Loose } from './v78-layout-documents.js';

// Input and event helpers of the V-145 unit tests
// (docs/plans/viz-v145-component-words-keys-contract.md).

export const none: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
export const mods = (...names: (keyof Modifiers)[]): Modifiers => ({
  ...none,
  ...Object.fromEntries(names.map((name) => [name, true])),
});
export const at = (x: number, y: number): PagePoint => ({ x, y });
export const noop = { ok: true, ids: [], consumed: true };

export function editorOf(nodes: readonly Loose[], platform: 'mac' | 'other' = 'other'): Editor {
  const target = createEditor({
    document: JSON.parse(JSON.stringify(documentOf(nodes))) as unknown,
    ids: createCounterIdSource('n'),
    textLayout: createFakeTextLayout(),
    platform,
  });
  ok(target, { type: 'setViewportSize', width: 1200, height: 800 });
  ok(target, { type: 'setSnapping', enabled: false });
  return target;
}

type Key = Readonly<{ key: string; code?: string; repeat?: boolean; composing?: boolean }>;
export const press = (target: Editor, key: Key, ...held: (keyof Modifiers)[]): CommandResult =>
  target.execute({
    type: 'input',
    event: { kind: 'keydown', ...key, modifiers: mods(...held) },
  });

type Pointer = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'doubleclick';
export const send = (
  target: Editor,
  kind: Pointer,
  point: PagePoint,
  modifiers = none,
): CommandResult => target.execute({ type: 'input', event: { kind, point, modifiers } });

/** A press at `from`, a move and a release at `to`. */
export function drag(target: Editor, from: PagePoint, to: PagePoint, modifiers = none): void {
  send(target, 'pointerdown', from, modifiers);
  send(target, 'pointermove', to, modifiers);
  send(target, 'pointerup', to, modifiers);
}

export const select = (target: Editor, ...ids: string[]) =>
  ok(target, { type: 'setSelection', ids });
export const selection = (target: Editor) => target.getSnapshot().selection;
export const documentIn = (target: Editor) => target.getSnapshot().document;
export const depths = (target: Editor) => {
  const { undoDepth, redoDepth } = target.getSnapshot().history;
  return [undoDepth, redoDepth];
};

/** Runs `run` and returns the events it raised, as `document:<cause>` or the session field. */
export function eventsOf(target: Editor, run: () => void): string[] {
  const seen: string[] = [];
  const stop = target.subscribe((event: EditorEvent) => {
    if (event.type === 'document') seen.push(`document:${event.cause}`);
    else seen.push(event.type === 'session' ? event.field : event.type);
  });
  run();
  stop();
  return seen;
}
