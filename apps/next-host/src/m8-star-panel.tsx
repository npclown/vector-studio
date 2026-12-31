import {
  extensionCommand,
  readNumberText,
  stepNumber,
  useEditorCommands,
  useFieldKeys,
  useNode,
  useSelection,
  type Command,
  type CommandResult,
  type NodeV8,
  type NumberRule,
  type PanelContribution,
  type StarCreateArgs,
  type UiExtension,
} from '@vector-studio/ui';
import { createContext, useContext, useState, type KeyboardEvent } from 'react';

// MVP M8 contract, M8-N2 (M8-U6, M8-Q13 (a)): the sample extension panel of `ext.star`. It
// imports `@vector-studio/ui` and `react` only (checked by the M8-B3 public-import check in
// `tooling/boundary-policy.mjs` and by tests/unit/m8-u6-next-host.test.ts), so it reads and writes
// through the public hooks and commands alone (M8-P4). One selected star shows its points,
// inner ratio and corner radius (V170-C3), each committed on Enter or blur through one `setNodeProps data` (one undo step);
// input the star extension would refuse marks the field `aria-invalid` and sends nothing. "Create
// star" runs `ext.star.create` through the typed builder (M8-X2) and selects the new star.

/** The typed `ext.star.create` builder (M8-X2). */
export const CREATE_STAR = extensionCommand<StarCreateArgs>('ext.star.create');
/** Where "Create star" puts its star; the host's `star` button keeps its own frame. */
export const PANEL_STAR_FRAME = { x: 120, y: 120, width: 120, height: 120 } as const;

/** A star's data as the `ext.star` extension stores it. The panel keeps `cornerRadius` (V170-T2). */
export type StarData = Readonly<{ points: number; innerRatio: number; cornerRadius?: number }>;
/** A star panel field. */
export type StarField = 'points' | 'innerRatio' | 'cornerRadius';

/** The data of a node that is an `ext.star` star, else null. */
export function starData(node: NodeV8 | null): StarData | null {
  if (node === null || node.type !== 'custom' || node.customType !== 'ext.star') return null;
  const data = node.data;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { points, innerRatio, cornerRadius } = data as Record<string, unknown>;
  if (typeof points !== 'number' || typeof innerRatio !== 'number') return null;
  return { points, innerRatio, ...(typeof cornerRadius === 'number' ? { cornerRadius } : {}) };
}

/**
 * V-114: how each field reads and steps its number, as the property panel's number fields do
 * (V-92). The inner ratio is shown and typed in percent.
 */
const RULES: Readonly<Record<StarField, NumberRule>> = {
  points: { percent: 'value', step: 1, min: 3, max: 32 },
  innerRatio: { percent: 'percent', step: 1, min: 1, max: 99 },
  cornerRadius: { percent: 'value', step: 1, min: 0, max: Infinity },
};

/** Without the noise of binary fractions: 12 significant digits. */
const rounded = (value: number): number => Number(value.toPrecision(12));

/** The number a field shows: the inner ratio in percent (V-114), a radius of 0 for none (V170-C3). */
export function starFieldValue(data: StarData, field: StarField): number {
  return field === 'innerRatio' ? rounded(data.innerRatio * 100) : (data[field] ?? 0);
}

/**
 * The command for one committed field: null when the value is unchanged, invalid when the star
 * extension's validator would refuse it (points an integer from 3 to 32, inner ratio in (0, 1), corner
 * radius 0 or more). A corner radius of 0 leaves the key out (V170-C3).
 * The text is a number or a calculation (V-114); the inner ratio's is in percent, above 0 and
 * below 100.
 */
export function starFieldEdit(
  id: string,
  data: StarData,
  field: StarField,
  text: string,
): Readonly<{ invalid: boolean; command: Command | null }> {
  const shown = starFieldValue(data, field);
  const typed = readNumberText(text, shown, RULES[field].percent);
  if (typed === null) return { invalid: true, command: null };
  // The shown value is the star's own, also where it is a rounding of a longer ratio.
  if (typed === shown) return { invalid: false, command: null };
  const value = field === 'innerRatio' ? rounded(typed / 100) : typed;
  const valid =
    field === 'points'
      ? Number.isInteger(value) && value >= 3 && value <= 32
      : field === 'innerRatio'
        ? value > 0 && value < 1
        : value >= 0;
  if (!valid) return { invalid: true, command: null };
  if (value === data[field]) return { invalid: false, command: null };
  const { cornerRadius, ...sharp } = { ...data, [field]: value };
  const next = cornerRadius ? { ...sharp, cornerRadius } : sharp;
  return { invalid: false, command: { type: 'setNodeProps', id, props: { data: next } } };
}

/**
 * V-110, V-114: the text of a field after ArrowUp or ArrowDown, one point or one percent (ten
 * with Shift) from its text when that gives a number and else from the star's value, kept inside
 * 3 to 32 points and 1 to 99 percent; null for another key, and where the range's end would move
 * the value against the arrow (99.5 and ArrowUp).
 */
export function starFieldStep(
  data: StarData,
  field: StarField,
  text: string,
  key: string,
  shift: boolean,
): string | null {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const shown = starFieldValue(data, field);
  const from = readNumberText(text, shown, RULES[field].percent) ?? shown;
  const steps = (shift ? 10 : 1) * (key === 'ArrowUp' ? 1 : -1);
  const stepped = stepNumber(from, steps, RULES[field]);
  if (stepped === null) return null;
  const next = field === 'points' ? Math.round(stepped) : stepped;
  if (steps > 0 ? next < from : next > from) return null;
  return String(next);
}

/**
 * V162-S5: the panel's words. The host gives them in its language from above the panels, since a
 * panel component takes no props (M8-P4).
 */
export const StarWords = createContext<
  Readonly<Record<StarField | 'group' | 'none' | 'create', string>>
>({
  points: 'Points',
  innerRatio: 'Inner ratio',
  cornerRadius: 'Corner radius',
  group: 'star',
  none: 'select one star',
  create: 'Create star',
});
const ROW = { display: 'flex', gap: 8, alignItems: 'center' } as const;

function StarFieldInput({
  id,
  data,
  field,
  onResult,
}: Readonly<{
  id: string;
  data: StarData;
  field: StarField;
  onResult: (result: CommandResult) => void;
}>) {
  const execute = useEditorCommands();
  const words = useContext(StarWords);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const shown = String(starFieldValue(data, field));
  // A new star or a new value from the document (an undo, another star) drops the draft, as
  // `TextField` does, during render and not in an effect.
  const [source, setSource] = useState({ shown, id });
  if (source.shown !== shown || source.id !== id) {
    setSource({ shown, id });
    setDraft(null);
    setInvalid(false);
  }
  const commit = (text: string | null = draft) => {
    if (text === null) return;
    const edit = starFieldEdit(id, data, field, text);
    if (edit.invalid) {
      setInvalid(true);
      return;
    }
    setDraft(null);
    setInvalid(false);
    if (edit.command !== null) onResult(execute(edit.command));
  };
  // V173-E2: the undo keys and Escape, as in the property panel's fields.
  const keys = useFieldKeys();
  const drop = () => {
    setDraft(null);
    setInvalid(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (keys.keyDown(event, { unaccepted: draft !== null, drop })) return;
    if (event.key === 'Enter') commit();
    // V-110: the arrow keys step the value and apply it at once; Shift alone changes the step.
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const stepped = starFieldStep(data, field, draft ?? shown, event.key, event.shiftKey);
    if (stepped !== null) commit(stepped);
  };
  return (
    <label style={ROW}>
      {words[field]}
      <input
        type="text"
        aria-label={words[field]}
        aria-invalid={invalid}
        size={6}
        value={draft ?? shown}
        onChange={(event) => {
          const { value } = event.target;
          setDraft(value === shown ? null : value);
          setInvalid(false);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          keys.blur();
          commit();
        }}
      />
      {field === 'innerRatio' ? <span aria-hidden="true">%</span> : null}
    </label>
  );
}

/** The selected star, or null when the selection is not exactly one star. */
function useSelectedStar(): Readonly<{ id: string; data: StarData }> | null {
  const selection = useSelection();
  const node = useNode(selection.length === 1 ? selection[0]! : '');
  const data = selection.length === 1 ? starData(node) : null;
  return data === null || node === null ? null : { id: node.id, data };
}

const COLUMN = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 } as const;

/** V-110: a column is narrower than the fields with their names, so they wrap. */
const WRAPPED_ROW = { ...ROW, flexWrap: 'wrap', whiteSpace: 'nowrap' } as const;

/** The selected star's three fields, and the last refusal's code. */
function StarFields({
  refusal,
  onResult,
}: Readonly<{ refusal: string; onResult: (result: CommandResult) => void }>) {
  const star = useSelectedStar();
  const words = useContext(StarWords);
  return (
    <>
      {star === null ? (
        <p style={{ margin: 0 }}>{words.none}</p>
      ) : (
        // Keyed by node, so a draft does not carry over to another star.
        <div key={star.id} role="group" aria-label={words.group} style={WRAPPED_ROW}>
          <StarFieldInput id={star.id} data={star.data} field="points" onResult={onResult} />
          <StarFieldInput id={star.id} data={star.data} field="innerRatio" onResult={onResult} />
          <StarFieldInput id={star.id} data={star.data} field="cornerRadius" onResult={onResult} />
        </div>
      )}
      {refusal !== '' && (
        <p
          role="status"
          data-testid="star-refusal"
          style={{ margin: 0, color: 'var(--vs-danger, #b00)' }}
        >
          {refusal}
        </p>
      )}
    </>
  );
}

const refusalOf = (result: CommandResult): string =>
  result.ok ? '' : `${result.code} ${result.path ?? ''}`.trimEnd();

/** The `ext.star` panel body (M8-N2); a panel component takes no props (M8-P4). */
export function StarPanel() {
  const execute = useEditorCommands();
  const words = useContext(StarWords);
  const [refusal, setRefusal] = useState('');
  const create = () => {
    const result = execute(CREATE_STAR.command({ frame: { ...PANEL_STAR_FRAME } }));
    setRefusal(refusalOf(result));
    if (result.ok) execute({ type: 'setSelection', ids: result.ids });
  };
  return (
    <div style={COLUMN}>
      <button type="button" onClick={create}>
        {words.create}
      </button>
      <StarFields refusal={refusal} onResult={(result) => setRefusal(refusalOf(result))} />
    </div>
  );
}

/** The studio's `ext.star` panel body (V62-D1): the selected star's fields only. */
export function StudioStarPanel() {
  const [refusal, setRefusal] = useState('');
  return (
    <div style={COLUMN}>
      <StarFields refusal={refusal} onResult={(result) => setRefusal(refusalOf(result))} />
    </div>
  );
}

/** The star panel's contribution, owned by `ext.star` (M8-P2). */
export const STAR_PANEL: PanelContribution = Object.freeze({
  id: 'ext.star',
  title: 'Star',
  component: StarPanel,
});

/** The host's UI extension for `ext.star`, passed to `PanelProvider` (M8-P1). */
export const starUiExtension: UiExtension = Object.freeze({
  extension: 'ext.star',
  panels: Object.freeze([STAR_PANEL]),
});

/** V62-D1: the studio's star panel, without "Create star". */
export const studioStarUiExtension: UiExtension = Object.freeze({
  extension: 'ext.star',
  panels: Object.freeze([Object.freeze({ ...STAR_PANEL, component: StudioStarPanel })]),
});
