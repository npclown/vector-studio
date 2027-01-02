import { TEXT_STYLE_KEYS, type JsonValue } from '@vector-studio/model';
import { deepFreeze } from './freeze.js';
import type { InputEvent, KeyBinding, Modifiers, Platform, ToolName } from './types.js';

// The keymap core (MVP M2 contract, section 7): canonical chords, key matching, binding
// validation and the defaults, extensions and host layers. No browser global is read; `Mod`
// resolves through the editor's `platform` option.

export const TOOL_NAMES: readonly ToolName[] = [
  'select',
  'scale',
  'hand',
  'rectangle',
  'ellipse',
  'line',
  'frame',
  'section',
  'path',
  'text',
  'pencil',
  'polygon',
  'star',
  'eyedropper',
];

/**
 * The built-in actions this editor runs (section 7): M2-U1 the actions of existing commands,
 * M2-U4 the arrange actions, M2-U5 `enterScope` and `exitScope`, and M2-U6 `copy`, `cut` and
 * `paste` on the in-memory clipboard (unbound by default, M2-Q4), and M3-U3 `togglePathClosed`
 * (unbound by default, M3-Q11).
 */
export const BUILTIN_ACTIONS: ReadonlySet<string> = new Set([
  'setTool',
  'undo',
  'redo',
  'delete',
  'selectAll',
  'group',
  'ungroup',
  'maskGroup',
  'duplicate',
  'nudge',
  'reorder',
  'align',
  'distribute',
  // V-151 contract, V151-K1.
  'tidy',
  // V-53 contract, V53-K1: `flip { axis }`.
  'flip',
  'zoomIn',
  'zoomOut',
  'zoomToFit',
  'zoomToSelection',
  'zoomTo100',
  'enterScope',
  'exitScope',
  'copy',
  'cut',
  'paste',
  'togglePathClosed',
  // V-177 contract, section 5; `cutPath` is unbound by default.
  'joinPaths',
  'cutPath',
  // E41 contract, section 6: `boolean { op }`.
  'boolean',
  // V-129 contract, V129-L4.
  'flatten',
  // V-75 contract, V75-K1.
  'outlineStroke',
  'simplify',
  // V-31 contract, V31-E5.
  'toggleLocked',
  'toggleVisible',
  // V-38 contract, V38-C4.
  'toggleRulers',
  'toggleLayoutGrids',
  // V-155 contract, V155-C3.
  'toggleOutlineView',
  'togglePixelGrid',
  // V-34 contract, section 5.
  'addAutoLayout',
  'removeAutoLayout',
  // V-49 contract, V49-E3.
  'toggleTextStyle',
  // V-70 contract, V70-E5.
  'toggleTextList',
  // V-112 contract, V112-E4: `shiftTextListLevel { by }`.
  'shiftTextListLevel',
  // V-54 contract, V54-E4.
  'copyStyle',
  'pasteStyle',
  // V-73 contract, V73-K1: `opacityDigit { digit }`.
  'opacityDigit',
  // V-93 contract, section 3: `selectSibling { direction }`.
  'selectParent',
  'selectSibling',
  'releaseTab',
  // V-94 contract, section 2.
  'rename',
  'frameSelection',
  // V-174 contract, V174-C2; unbound by default.
  'sectionSelection',
  'swapFillStroke',
  'showShortcuts',
  // V-98 contract, section 2.
  'showCommands',
  // V-154 contract, V154-E6.
  'showFind',
  // V-145 contract, section 3: `stepTextSize { by }`.
  'createComponent',
  'stepTextSize',
  // V-156 contract, V156-K1: `rotate90 { direction }`.
  'rotate90',
  'fitFrame',
  'goToMainComponent',
  'pasteReplace',
]);

/**
 * The default layer, with chords as written in the contract (section 7). The clipboard
 * actions have no default chord.
 */
export const DEFAULT_KEYMAP: readonly KeyBinding[] = deepFreeze([
  { chord: 'V', action: 'setTool', args: { tool: 'select' } },
  // V-108 contract, V108-T1 (Figma).
  { chord: 'K', action: 'setTool', args: { tool: 'scale' } },
  // V-145 contract, V145-T1 (Figma).
  { chord: 'H', action: 'setTool', args: { tool: 'hand' } },
  { chord: 'R', action: 'setTool', args: { tool: 'rectangle' } },
  { chord: 'O', action: 'setTool', args: { tool: 'ellipse' } },
  { chord: 'L', action: 'setTool', args: { tool: 'line' } },
  { chord: 'F', action: 'setTool', args: { tool: 'frame' } },
  // V-174 contract, V174-C6 (Figma).
  { chord: 'Shift+S', action: 'setTool', args: { tool: 'section' } },
  { chord: 'P', action: 'setTool', args: { tool: 'path' } },
  // V-40: the pencil on Shift+P (Figma); the polygon tool has no default chord, nor has the
  // star tool (V-110).
  { chord: 'Shift+P', action: 'setTool', args: { tool: 'pencil' } },
  { chord: 'T', action: 'setTool', args: { tool: 'text' } },
  { chord: 'I', action: 'setTool', args: { tool: 'eyedropper' } },
  { chord: 'Delete', action: 'delete' },
  { chord: 'Backspace', action: 'delete' },
  { chord: 'Mod+Z', action: 'undo' },
  { chord: 'Mod+Shift+Z', action: 'redo' },
  { chord: 'Mod+Y', action: 'redo' },
  { chord: 'Mod+A', action: 'selectAll' },
  { chord: 'Mod+G', action: 'group' },
  { chord: 'Mod+Shift+G', action: 'ungroup' },
  { chord: 'Mod+Alt+M', action: 'maskGroup' },
  { chord: 'Mod+Alt+U', action: 'boolean', args: { op: 'union' } },
  { chord: 'Mod+Alt+S', action: 'boolean', args: { op: 'subtract' } },
  { chord: 'Mod+Alt+I', action: 'boolean', args: { op: 'intersect' } },
  { chord: 'Mod+Alt+X', action: 'boolean', args: { op: 'exclude' } },
  // V-129 contract, V129-L4 (Figma).
  { chord: 'Mod+E', action: 'flatten' },
  // V-75 contract, V75-K1 (Figma); `simplify` has no default chord.
  { chord: 'Mod+Alt+O', action: 'outlineStroke' },
  // V-177 contract, V177-K1 (Figma).
  { chord: 'Mod+J', action: 'joinPaths' },
  { chord: 'Shift+A', action: 'addAutoLayout' },
  { chord: 'Shift+Alt+A', action: 'removeAutoLayout' },
  { chord: 'Mod+D', action: 'duplicate' },
  { chord: 'Mod+Shift+L', action: 'toggleLocked' },
  { chord: 'Mod+Shift+H', action: 'toggleVisible' },
  { chord: 'ArrowLeft', action: 'nudge', args: { dx: -1, dy: 0 } },
  { chord: 'ArrowRight', action: 'nudge', args: { dx: 1, dy: 0 } },
  { chord: 'ArrowUp', action: 'nudge', args: { dx: 0, dy: -1 } },
  { chord: 'ArrowDown', action: 'nudge', args: { dx: 0, dy: 1 } },
  { chord: 'Shift+ArrowLeft', action: 'nudge', args: { dx: -10, dy: 0 } },
  { chord: 'Shift+ArrowRight', action: 'nudge', args: { dx: 10, dy: 0 } },
  { chord: 'Shift+ArrowUp', action: 'nudge', args: { dx: 0, dy: -10 } },
  { chord: 'Shift+ArrowDown', action: 'nudge', args: { dx: 0, dy: 10 } },
  { chord: 'Mod+]', action: 'reorder', args: { op: 'forward' } },
  { chord: 'Mod+[', action: 'reorder', args: { op: 'backward' } },
  { chord: 'Mod+Shift+}', action: 'reorder', args: { op: 'front' } },
  { chord: 'Mod+Shift+{', action: 'reorder', args: { op: 'back' } },
  { chord: '=', action: 'zoomIn' },
  { chord: '-', action: 'zoomOut' },
  { chord: 'Shift+!', action: 'zoomToFit' },
  { chord: 'Shift+@', action: 'zoomToSelection' },
  { chord: 'Shift+)', action: 'zoomTo100' },
  { chord: 'Enter', action: 'enterScope' },
  { chord: 'Escape', action: 'exitScope' },
  // V-93 contract, section 3 (Figma; `releaseTab` on Ctrl on every platform).
  { chord: 'Shift+Enter', action: 'selectParent' },
  { chord: 'Tab', action: 'selectSibling', args: { direction: 'next' } },
  { chord: 'Shift+Tab', action: 'selectSibling', args: { direction: 'previous' } },
  { chord: 'Ctrl+M', action: 'releaseTab' },
  // V-38 contract, V38-C4 (US-layout key tokens; Ctrl on every platform, as Figma).
  { chord: 'Shift+R', action: 'toggleRulers' },
  { chord: 'Ctrl+Shift+$', action: 'toggleLayoutGrids' },
  // V-155 contract, V155-C3; Shift+' by its character, and by its key under an input method.
  { chord: 'Shift+O', action: 'toggleOutlineView' },
  { chord: 'Shift+"', action: 'togglePixelGrid' },
  { chord: 'Shift+Quote', action: 'togglePixelGrid' },
  // V-49 contract, V49-E3; also in text edit mode.
  { chord: 'Mod+B', action: 'toggleTextStyle', args: { key: 'bold' } },
  { chord: 'Mod+I', action: 'toggleTextStyle', args: { key: 'italic' } },
  { chord: 'Mod+U', action: 'toggleTextStyle', args: { key: 'underline' } },
  // V-70 contract, V70-E2 (Figma).
  { chord: 'Mod+Shift+X', action: 'toggleTextStyle', args: { key: 'strikethrough' } },
  // V70-E5: Shift+8 by its character, and by its key while composing.
  { chord: 'Mod+Shift+*', action: 'toggleTextList', args: { list: 'bullet' } },
  { chord: 'Mod+Shift+8', action: 'toggleTextList', args: { list: 'bullet' } },
  // V-112 contract, V112-E3: Shift+7 on US and Korean layouts, and the token while composing.
  { chord: 'Mod+Shift+&', action: 'toggleTextList', args: { list: 'number' } },
  { chord: 'Mod+Shift+7', action: 'toggleTextList', args: { list: 'number' } },
  // V-53 contract, V53-K1 (Figma).
  { chord: 'Shift+H', action: 'flip', args: { axis: 'horizontal' } },
  { chord: 'Shift+V', action: 'flip', args: { axis: 'vertical' } },
  // V-94 contract, section 2 (Figma, but for `F2`).
  { chord: 'Alt+A', action: 'align', args: { edge: 'left' } },
  { chord: 'Alt+D', action: 'align', args: { edge: 'right' } },
  { chord: 'Alt+W', action: 'align', args: { edge: 'top' } },
  { chord: 'Alt+S', action: 'align', args: { edge: 'bottom' } },
  { chord: 'Alt+H', action: 'align', args: { edge: 'hcenter' } },
  { chord: 'Alt+V', action: 'align', args: { edge: 'vcenter' } },
  // V-145 contract, section 3 (Figma); the text size also by its key under an input method.
  { chord: 'Alt+Shift+H', action: 'distribute', args: { axis: 'horizontal' } },
  { chord: 'Alt+Shift+V', action: 'distribute', args: { axis: 'vertical' } },
  // V-151 contract, V151-K1.
  { chord: 'Mod+Alt+Shift+T', action: 'tidy' },
  // V-156 contract, V156-K1.
  { chord: 'Mod+Alt+Shift+F', action: 'fitFrame' },
  { chord: 'Mod+Alt+K', action: 'createComponent' },
  { chord: 'Mod+Shift+>', action: 'stepTextSize', args: { by: 1 } },
  { chord: 'Mod+Shift+Period', action: 'stepTextSize', args: { by: 1 } },
  { chord: 'Mod+Shift+<', action: 'stepTextSize', args: { by: -1 } },
  { chord: 'Mod+Shift+Comma', action: 'stepTextSize', args: { by: -1 } },
  { chord: 'F2', action: 'rename' },
  { chord: 'Mod+Alt+G', action: 'frameSelection' },
  { chord: 'Shift+X', action: 'swapFillStroke' },
  // By its character, and by its key under an input method.
  { chord: 'Ctrl+Shift+?', action: 'showShortcuts' },
  { chord: 'Ctrl+Shift+Slash', action: 'showShortcuts' },
  // V-98 contract, V98-E1 (Figma), also by its key under an input method.
  { chord: 'Mod+/', action: 'showCommands' },
  { chord: 'Mod+Slash', action: 'showCommands' },
  // V-154 contract, V154-E6 (Figma); also in text edit mode.
  { chord: 'Mod+F', action: 'showFind' },
  // V-54 contract, V54-E4.
  { chord: 'Mod+Alt+C', action: 'copyStyle' },
  { chord: 'Mod+Alt+V', action: 'pasteStyle' },
  // V-73 contract, V73-K1 (Figma).
  { chord: '0', action: 'opacityDigit', args: { digit: 0 } },
  { chord: '1', action: 'opacityDigit', args: { digit: 1 } },
  { chord: '2', action: 'opacityDigit', args: { digit: 2 } },
  { chord: '3', action: 'opacityDigit', args: { digit: 3 } },
  { chord: '4', action: 'opacityDigit', args: { digit: 4 } },
  { chord: '5', action: 'opacityDigit', args: { digit: 5 } },
  { chord: '6', action: 'opacityDigit', args: { digit: 6 } },
  { chord: '7', action: 'opacityDigit', args: { digit: 7 } },
  { chord: '8', action: 'opacityDigit', args: { digit: 8 } },
  { chord: '9', action: 'opacityDigit', args: { digit: 9 } },
]);

const MODIFIER_ORDER = ['Ctrl', 'Meta', 'Alt', 'Shift'] as const;
type ModifierName = (typeof MODIFIER_ORDER)[number];

/** A key token in canonical form: letters `KeyX`, digits `DigitN`, space `Space`, else as is. */
export function canonicalToken(token: string): string {
  if (/^[A-Za-z]$/u.test(token)) return `Key${token.toUpperCase()}`;
  if (/^[0-9]$/u.test(token)) return `Digit${token}`;
  if (token === ' ') return 'Space';
  return token;
}

/**
 * The canonical form of a chord, or null when it is malformed: an unknown or repeated modifier
 * (also after `Mod` resolves), or an empty key token. A key token `+` is written last, as in
 * `Shift++`.
 */
/**
 * A token spelled like `KeyX`, `DigitN` or `Space` in another case (`Keyz`, `digit1`, `space`)
 * is malformed rather than a different key.
 */
function miscased(token: string): boolean {
  return (
    (/^key[a-z]$/iu.test(token) && !/^Key[A-Z]$/u.test(token)) ||
    (/^digit[0-9]$/iu.test(token) && !/^Digit[0-9]$/u.test(token)) ||
    (/^space$/iu.test(token) && token !== 'Space')
  );
}

/**
 * Note that validity depends on the platform: `Mod` with `Ctrl` is two modifiers on `mac`
 * (`Ctrl+Meta`) but a repeated one elsewhere, so `Mod+Ctrl+X` is valid on `mac` only. A layer is
 * validated for the editor's own platform, which is fixed at creation.
 */
export function canonicalChord(chord: string, platform: Platform): string | null {
  if (typeof chord !== 'string' || chord.length === 0) return null;
  let parts: string[];
  if (chord === '+') parts = ['+'];
  else if (chord.endsWith('++')) parts = [...chord.slice(0, -2).split('+'), '+'];
  else parts = chord.split('+');
  const key = parts.pop()!;
  if (key.length === 0 || miscased(key)) return null;
  const modifiers = new Set<ModifierName>();
  const names = new Set<string>();
  for (const part of parts) {
    if (names.has(part)) return null;
    names.add(part);
    const name: string = part === 'Mod' ? (platform === 'mac' ? 'Meta' : 'Ctrl') : part;
    if (!(MODIFIER_ORDER as readonly string[]).includes(name)) return null;
    if (modifiers.has(name as ModifierName)) return null;
    modifiers.add(name as ModifierName);
  }
  return [...MODIFIER_ORDER.filter((name) => modifiers.has(name)), canonicalToken(key)].join('+');
}

function isNonAsciiCharacter(key: string): boolean {
  const characters = [...key];
  return characters.length === 1 && characters[0]!.codePointAt(0)! > 0x7f;
}

/**
 * The canonical chord of a key event (M2-Q3): the token is `key`, so the layout is respected;
 * only for `Process`, `Unidentified`, a single non-ASCII character or a composing key is it
 * `code` (no token without one).
 */
export function eventChord(
  event: Extract<InputEvent, { kind: 'keydown' }>,
  modifiers: Modifiers,
): string | null {
  const token = eventToken(event);
  if (token === null) return null;
  const names: string[] = [];
  if (modifiers.ctrl) names.push('Ctrl');
  if (modifiers.meta) names.push('Meta');
  if (modifiers.alt) names.push('Alt');
  if (modifiers.shift) names.push('Shift');
  return [...names, token].join('+');
}

/**
 * The canonical key token of a key event: `key`, or `code` for `Process`, `Unidentified`, a single
 * non-ASCII character or a composing key; null when that token is missing.
 */
export function eventToken(
  event: Extract<InputEvent, { kind: 'keydown' | 'keyup' }>,
): string | null {
  const fromCode =
    (event.kind === 'keydown' && event.composing === true) ||
    event.key === 'Process' ||
    event.key === 'Unidentified' ||
    isNonAsciiCharacter(event.key);
  const token = fromCode ? event.code : event.key;
  return token === undefined || token.length === 0 ? null : canonicalToken(token);
}

/**
 * Whether the event matched a plain digit chord by its `code` while its key types another
 * character, such as `é` on the French `Digit2` key; `opacityDigit` leaves it alone (V73-K1).
 */
export function typesOtherOnDigit(
  event: Extract<InputEvent, { kind: 'keydown' }>,
  chord: string,
): boolean {
  return /^Digit[0-9]$/u.test(chord) && [...event.key].length === 1 && !/^\p{Nd}$/u.test(event.key);
}

/** Space belongs to navigation (M2 contract, section 3), also under an IME (`code` Space). */
export function isSpaceKey(event: Extract<InputEvent, { kind: 'keydown' | 'keyup' }>): boolean {
  return event.key === ' ' || eventToken(event) === 'Space';
}

/** The `key` values a platform may report for a modifier key instead of its own name. */
const SUBSTITUTE_KEYS: ReadonlySet<string> = new Set(['Meta', 'Process', 'Unidentified']);

/**
 * Whether a key event is the Shift or Alt key (V-47 contract, V47-K1): by `key`, or by `code` when
 * the platform reports a substitute (X11 gives `Meta` for Alt while Shift is held, an IME
 * `Process`). Any other `key` wins over `code`, so a remapped key keeps its meaning.
 */
export function isModifierKey(
  event: Extract<InputEvent, { kind: 'keydown' | 'keyup' }>,
  name: 'Shift' | 'Alt',
): boolean {
  if (event.key === name) return true;
  return (
    SUBSTITUTE_KEYS.has(event.key) &&
    (event.code === `${name}Left` || event.code === `${name}Right`)
  );
}

/** A frozen JSON copy, or undefined when the value is not JSON (bounded depth). */
function jsonCopy(value: unknown, depth = 0): JsonValue | undefined {
  if (depth > 64) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : undefined;
  if (Array.isArray(value)) {
    const items: JsonValue[] = [];
    for (const item of value as unknown[]) {
      const copy = jsonCopy(item, depth + 1);
      if (copy === undefined) return undefined;
      items.push(copy);
    }
    return items;
  }
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value) as unknown;
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    const entries: [string, JsonValue][] = [];
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const copy = jsonCopy(item, depth + 1);
      if (copy === undefined) return undefined;
      entries.push([key, copy]);
    }
    return Object.fromEntries(entries);
  }
  return undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value);

/**
 * Whether a built-in action's `args` are well formed (section 7): `setTool { tool }` (a built-in
 * tool, or an extension tool `tool(id)` accepts),
 * `nudge { dx, dy }` (finite page units), `reorder { op }`, `align { edge }`,
 * `distribute { axis }`, `flip { axis }` (V-53), `boolean { op }` (E41) and `duplicate { offset? }` with a finite page
 * vector, `toggleTextStyle { key }` (V49-E3), `toggleTextList { list }` (V70-E5), `shiftTextListLevel { by }` (V112-E4),
 * `stepTextSize { by }` (V145-K3), `opacityDigit { digit }` (V73-K1), `selectSibling { direction }` (V93-K2),
 * `rotate90 { direction }` (V156-K1). Other actions take any JSON `args` (an extension
 * command validates its own).
 */
function argsValid(
  action: string,
  args: JsonValue | undefined,
  tool: (id: string) => boolean,
): boolean {
  const record = isRecord(args) ? args : null;
  switch (action) {
    case 'setTool':
      return (
        record !== null &&
        typeof record.tool === 'string' &&
        (TOOL_NAMES.includes(record.tool as ToolName) || tool(record.tool))
      );
    case 'nudge':
      return record !== null && isFiniteNumber(record.dx) && isFiniteNumber(record.dy);
    case 'reorder':
      return (
        record !== null && ['forward', 'backward', 'front', 'back'].includes(record.op as string)
      );
    case 'align':
      return (
        record !== null &&
        ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom'].includes(record.edge as string)
      );
    case 'distribute':
    case 'flip':
      return record !== null && (record.axis === 'horizontal' || record.axis === 'vertical');
    case 'selectSibling':
      return record !== null && (record.direction === 'next' || record.direction === 'previous');
    case 'rotate90':
      return record !== null && (record.direction === 'right' || record.direction === 'left');
    case 'boolean':
      return (
        record !== null &&
        ['union', 'subtract', 'intersect', 'exclude'].includes(record.op as string)
      );
    case 'toggleTextStyle':
      return record !== null && (TEXT_STYLE_KEYS as readonly unknown[]).includes(record.key);
    case 'toggleTextList':
      return record !== null && (record.list === 'bullet' || record.list === 'number');
    case 'shiftTextListLevel':
    case 'stepTextSize':
      return record !== null && (record.by === 1 || record.by === -1);
    case 'opacityDigit': {
      const digit = record?.digit;
      return Number.isInteger(digit) && (digit as number) >= 0 && (digit as number) <= 9;
    }
    case 'duplicate': {
      if (args === undefined) return true;
      if (record === null) return false;
      const offset = record.offset;
      return (
        offset === undefined ||
        (isRecord(offset) && isFiniteNumber(offset.x) && isFiniteNumber(offset.y))
      );
    }
    default:
      return true;
  }
}

/** A binding in canonical form, as the effective keymap holds it. */
export type CanonicalBinding = Readonly<{ chord: string; action: string | null; args?: JsonValue }>;

export type LayerResult =
  | Readonly<{ ok: true; bindings: readonly CanonicalBinding[] }>
  | Readonly<{ ok: false; path: string }>;

/**
 * Validates one layer. `command(id)` says whether an action that is not built-in names a command
 * the layer may run, and `tool(id)` whether a `setTool` binding may name an extension tool. A
 * failure gives the path of the first malformed field, relative to the layer (`/0/chord`); a
 * second binding of one canonical chord fails at its `chord`.
 */
export function validateLayer(
  value: unknown,
  platform: Platform,
  command: (id: string) => boolean,
  tool: (id: string) => boolean = () => false,
): LayerResult {
  if (!Array.isArray(value)) return { ok: false, path: '' };
  const seen = new Set<string>();
  const bindings: CanonicalBinding[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const entry = value[i] as Record<string, unknown> | null;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return { ok: false, path: `/${i}` };
    }
    const chord = typeof entry.chord === 'string' ? canonicalChord(entry.chord, platform) : null;
    // A Space chord could never fire: navigation takes every Space event first.
    if (chord === null || chord === 'Space' || chord.endsWith('+Space')) {
      return { ok: false, path: `/${i}/chord` };
    }
    if (seen.has(chord)) return { ok: false, path: `/${i}/chord` };
    seen.add(chord);
    const { action } = entry;
    if (
      action !== null &&
      (typeof action !== 'string' || !(BUILTIN_ACTIONS.has(action) || command(action)))
    ) {
      return { ok: false, path: `/${i}/action` };
    }
    let args: JsonValue | undefined;
    if (entry.args !== undefined) {
      args = jsonCopy(entry.args);
      if (args === undefined) return { ok: false, path: `/${i}/args` };
    }
    if (typeof action === 'string' && !argsValid(action, args, tool)) {
      return { ok: false, path: `/${i}/args` };
    }
    bindings.push(args === undefined ? { chord, action: action } : { chord, action, args });
  }
  return { ok: true, bindings: deepFreeze(bindings) };
}

/**
 * The effective keymap: the layers in order, the later binding of a canonical chord winning and
 * `action: null` unbinding it; frozen and sorted by chord.
 */
export function effectiveKeymap(
  layers: readonly (readonly CanonicalBinding[])[],
): readonly CanonicalBinding[] {
  const map = new Map<string, CanonicalBinding>();
  for (const layer of layers) {
    for (const binding of layer) {
      if (binding.action === null) map.delete(binding.chord);
      else map.set(binding.chord, binding);
    }
  }
  const chords = [...map.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return deepFreeze(chords.map((chord) => map.get(chord)!));
}
