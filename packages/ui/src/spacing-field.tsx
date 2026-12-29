import { useEditor, type Editor } from '@vector-studio/react';
import { useState, useSyncExternalStore } from 'react';
import { textEditButton } from './color-controls.js';
import { TextField, type FieldReading } from './fields.js';
import { useMessages } from './locale.js';
import {
  convertedLineHeight,
  namedUnit,
  readSpacing,
  sameSpacing,
  spacingRule,
  spacingText,
  storedSpacing,
  typedLineHeight,
  type Spacing,
  type SpacingUnit,
} from './spacing-units.js';

/** V152-B2: the unit one editor's panels show letter spacing in; the panels come and go with the selection. */
class UnitStore {
  private unit: SpacingUnit = '%';
  private readonly listeners = new Set<() => void>();
  readonly get = () => this.unit;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  set(unit: SpacingUnit): void {
    if (this.unit === unit) return;
    this.unit = unit;
    for (const listener of [...this.listeners]) listener();
  }
}

const stores = new WeakMap<Editor, UnitStore>();

function storeOf(editor: Editor): UnitStore {
  let store = stores.get(editor);
  if (store === undefined) {
    store = new UnitStore();
    stores.set(editor, store);
  }
  return store;
}

const UNIT_BUTTON = {
  flex: 'none',
  minWidth: 16,
  padding: 0,
  border: 'none',
  font: 'inherit',
  fontSize: 11,
  lineHeight: 1,
} as const;

/** As a disabled button looks, with no mark of a host's hover style. */
const DISABLED_UNIT = {
  ...UNIT_BUTTON,
  opacity: 0.4,
  cursor: 'default',
  background: 'none',
} as const;

type FieldProps = Readonly<{
  label: string;
  identity: string;
  disabled?: boolean;
  width?: number;
}>;

const otherUnit = (unit: SpacingUnit): SpacingUnit => (unit === '%' ? 'px' : '%');

/** V-152: letter spacing or line height with the button of its unit. */
function UnitField({
  spacing,
  label,
  identity,
  disabled = false,
  width,
  onLeaveTextEdit,
  reading,
  title,
  onUnit,
  commit,
}: FieldProps & {
  spacing: Spacing;
  onLeaveTextEdit?: (() => void) | undefined;
  reading: Partial<FieldReading>;
  /** The button's tooltip. */
  title: string | undefined;
  /** Changes the unit; null disables the button. */
  onUnit: (() => void) | null;
  /** Writes a value that is within the model's limits, as `spacing` stores it. */
  commit: (stored: number) => boolean;
}) {
  const t = useMessages();
  const { kind, stored, unit } = spacing;
  return (
    <TextField
      identity={identity}
      label={label}
      caption={t(`spacing.${kind}`)}
      {...(width === undefined ? {} : { width })}
      number={spacingRule(spacing)}
      value={spacingText(spacing)}
      disabled={disabled}
      {...(onLeaveTextEdit === undefined ? {} : { onLeaveTextEdit })}
      reading={{
        stored: String(stored),
        read: (text) => readSpacing(text, spacing),
        foreign: (text) => (namedUnit(text) ?? unit) !== unit,
        ...reading,
      }}
      commit={(text) => {
        const next = text.trim() === '' ? null : storedSpacing(Number(text), spacing);
        return next !== null && (sameSpacing(next, spacing) || commit(next));
      }}
      suffix={
        <button
          type="button"
          {...(onLeaveTextEdit === undefined ? {} : textEditButton(onLeaveTextEdit))}
          aria-label={t('spacing.unitButton', {
            field: label,
            unit: unit === '%' ? t('spacing.percent') : unit,
          })}
          title={title}
          // Not `disabled`: a press on such a button would take the focus from a text being edited.
          aria-disabled={onUnit === null ? true : undefined}
          style={onUnit === null ? DISABLED_UNIT : UNIT_BUTTON}
          onClick={() => onUnit?.()}
        >
          {unit}
        </button>
      }
    />
  );
}

/** V-152: letter spacing, whose unit is only how it is shown. */
export function LetterSpacingField({
  stored,
  size,
  onLeaveTextEdit,
  commit,
  ...field
}: FieldProps & {
  /** In em, or null when mixed. */
  stored: number | null;
  /** The one font size of the characters, or null when they have several. */
  size: number | null;
  /** V161-R6: given for a field that works on a text edit selection, as `TextField` has it. */
  onLeaveTextEdit?: () => void;
  commit: (letterSpacing: number) => boolean;
}) {
  const t = useMessages();
  const store = storeOf(useEditor());
  const chosen = useSyncExternalStore(store.subscribe, store.get, store.get);
  const unit = size === null ? '%' : chosen;
  const other = otherUnit(unit);
  return (
    <UnitField
      {...field}
      spacing={{ kind: 'letterSpacing', stored, unit, size }}
      onLeaveTextEdit={onLeaveTextEdit}
      reading={{
        accepted: (text) => {
          const named = namedUnit(text);
          if (named !== null) store.set(named);
        },
      }}
      title={
        size === null
          ? t('spacing.severalSizes')
          : t('spacing.showIn', { unit: other === '%' ? t('spacing.percent') : other })
      }
      onUnit={size === null ? null : () => store.set(other)}
      commit={commit}
    />
  );
}

/** V161-H5: line height, stored in the unit it shows, which the button and a typed unit change. */
export function LineHeightField({
  stored,
  unit,
  size,
  commit,
  ...field
}: FieldProps & {
  /** `lineHeightPx` for px, else `lineHeight`; null when mixed. */
  stored: number | null;
  unit: SpacingUnit;
  /** The font size by which the button converts: the first run's. */
  size: number;
  /** `lineHeight` alone removes a `lineHeightPx` (V161-H4). */
  commit: (patch: Readonly<{ lineHeight: number } | { lineHeightPx: number }>) => boolean;
}) {
  const t = useMessages();
  const spacing: Spacing = { kind: 'lineHeight', stored, unit, size };
  const write = (next: Spacing | null) =>
    next !== null &&
    next.stored !== null &&
    commit(next.unit === 'px' ? { lineHeightPx: next.stored } : { lineHeight: next.stored });
  // The change that the last press of the button made: a typed text stays over it (V152-B7).
  const [pressed, setPressed] = useState<Readonly<{ from: string; to: string }> | null>(null);
  const key = ({ stored: value, unit: of }: Spacing) => `${value}${of}`;
  if (pressed !== null && pressed.to !== key(spacing)) setPressed(null);
  const fixed = field.disabled === true || stored === null;
  const other = otherUnit(unit);
  return (
    <UnitField
      {...field}
      spacing={spacing}
      reading={{
        stored: key(spacing),
        send: (text) =>
          (namedUnit(text) ?? unit) === unit ? null : write(typedLineHeight(text, spacing)),
        keeps: (from, to) => pressed !== null && pressed.from === from && pressed.to === to,
      }}
      title={
        fixed
          ? undefined
          : t('spacing.changeTo', { unit: other === '%' ? t('spacing.percent') : other })
      }
      onUnit={
        fixed
          ? null
          : () => {
              const next = convertedLineHeight(spacing);
              if (write(next)) setPressed({ from: key(spacing), to: key(next) });
            }
      }
      commit={(value) => write({ ...spacing, stored: value })}
    />
  );
}
