import {
  extensionCommand,
  useEditorCommands,
  useNode,
  useSelection,
  type Command,
  type CommandResult,
  type NodeV8,
  type PanelContribution,
  type StarCreateArgs,
  type UiExtension,
} from '@vector-studio/ui';
import { useState, type KeyboardEvent } from 'react';

// MVP M8 contract, M8-N2 (M8-U6, M8-Q13 (a)): the sample extension panel of `ext.star`. It
// imports `@vector-studio/ui` and `react` only (checked by the M8-B3 public-import check in
// `tooling/boundary-policy.mjs` and by tests/unit/m8-u6-next-host.test.ts), so it reads and writes
// through the public hooks and commands alone (M8-P4). One selected star shows its points and
// inner ratio, each committed on Enter or blur through one `setNodeProps data` (one undo step);
// input the star extension would refuse marks the field `aria-invalid` and sends nothing. "Create
// star" runs `ext.star.create` through the typed builder (M8-X2) and selects the new star.

/** The typed `ext.star.create` builder (M8-X2). */
export const CREATE_STAR = extensionCommand<StarCreateArgs>('ext.star.create');
/** Where "Create star" puts its star; the host's `star` button keeps its own frame. */
export const PANEL_STAR_FRAME = { x: 120, y: 120, width: 120, height: 120 } as const;

/** A star's data as the `ext.star` extension stores it. */
export type StarData = Readonly<{ points: number; innerRatio: number }>;
/** A star panel field. */
export type StarField = 'points' | 'innerRatio';

/** The data of a node that is an `ext.star` star, else null. */
export function starData(node: NodeV8 | null): StarData | null {
  if (node === null || node.type !== 'custom' || node.customType !== 'ext.star') return null;
  const data = node.data;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const { points, innerRatio } = data as Record<string, unknown>;
  return typeof points === 'number' && typeof innerRatio === 'number'
    ? { points, innerRatio }
    : null;
}

/**
 * The command for one committed field: null when the text is unchanged, invalid when the star
 * extension's validator would refuse it (points an integer from 3 to 32, inner ratio in (0, 1)).
 */
export function starFieldEdit(
  id: string,
  data: StarData,
  field: StarField,
  text: string,
): Readonly<{ invalid: boolean; command: Command | null }> {
  const trimmed = text.trim();
  const value = trimmed === '' ? Number.NaN : Number(trimmed);
  const valid =
    field === 'points'
      ? Number.isInteger(value) && value >= 3 && value <= 32
      : Number.isFinite(value) && value > 0 && value < 1;
  if (!valid) return { invalid: true, command: null };
  if (value === data[field]) return { invalid: false, command: null };
  return {
    invalid: false,
    command: { type: 'setNodeProps', id, props: { data: { ...data, [field]: value } } },
  };
}

/** One arrow key press: a point, or 0.01 of the ratio; ten times that with Shift (V-110). */
const STEPS: Readonly<Record<StarField, number>> = { points: 1, innerRatio: 0.01 };
const LIMITS: Readonly<Record<StarField, readonly [number, number]>> = {
  points: [3, 32],
  innerRatio: [0.01, 0.99],
};

/**
 * V-110: the text of a field after ArrowUp or ArrowDown, from its text when that is a number and
 * else from the star's value, kept inside the field's range; null for another key, and where
 * the range's end would move the value against the arrow (0.995 and ArrowUp).
 */
export function starFieldStep(
  data: StarData,
  field: StarField,
  text: string,
  key: string,
  shift: boolean,
): string | null {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const typed = text.trim() === '' ? Number.NaN : Number(text.trim());
  const from = Number.isFinite(typed) ? typed : data[field];
  const step = STEPS[field] * (shift ? 10 : 1) * (key === 'ArrowUp' ? 1 : -1);
  const [min, max] = LIMITS[field];
  const next = Math.min(max, Math.max(min, from + step));
  if (step > 0 ? next < from : next > from) return null;
  return String(field === 'points' ? Math.round(next) : Math.round(next * 100) / 100);
}

const LABELS: Readonly<Record<StarField, string>> = { points: 'Points', innerRatio: 'Inner ratio' };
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
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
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
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit();
    // V-110: the arrow keys step the value and apply it at once; Shift alone changes the step.
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const stepped = starFieldStep(
      data,
      field,
      draft ?? String(data[field]),
      event.key,
      event.shiftKey,
    );
    if (stepped === null) return;
    event.preventDefault();
    commit(stepped);
  };
  return (
    <label style={ROW}>
      {LABELS[field]}
      <input
        type="text"
        aria-label={LABELS[field]}
        aria-invalid={invalid}
        size={6}
        value={draft ?? String(data[field])}
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => commit()}
      />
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

/** V-110: the studio's column is narrower than two fields with their names, so they wrap. */
const WRAPPED_ROW = { ...ROW, flexWrap: 'wrap', whiteSpace: 'nowrap' } as const;

/** The selected star's two fields, and the last refusal's code. */
function StarFields({
  refusal,
  onResult,
  wrap = false,
}: Readonly<{ refusal: string; onResult: (result: CommandResult) => void; wrap?: boolean }>) {
  const star = useSelectedStar();
  return (
    <>
      {star === null ? (
        <p style={{ margin: 0 }}>select one star</p>
      ) : (
        // Keyed by node, so a draft does not carry over to another star.
        <div key={star.id} role="group" aria-label="star" style={wrap ? WRAPPED_ROW : ROW}>
          <StarFieldInput id={star.id} data={star.data} field="points" onResult={onResult} />
          <StarFieldInput id={star.id} data={star.data} field="innerRatio" onResult={onResult} />
        </div>
      )}
      {refusal !== '' && (
        <p role="status" data-testid="star-refusal" style={{ margin: 0, color: '#b00' }}>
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
  const [refusal, setRefusal] = useState('');
  const create = () => {
    const result = execute(CREATE_STAR.command({ frame: { ...PANEL_STAR_FRAME } }));
    setRefusal(refusalOf(result));
    if (result.ok) execute({ type: 'setSelection', ids: result.ids });
  };
  return (
    <div style={COLUMN}>
      <button type="button" onClick={create}>
        Create star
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
      <StarFields wrap refusal={refusal} onResult={(result) => setRefusal(refusalOf(result))} />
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
