import { useEditor, type Editor } from '@vector-studio/react';
import { useSyncExternalStore } from 'react';
import { textEditButton } from './color-controls.js';
import { TextField } from './fields.js';
import { useMessages } from './locale.js';
import {
  namedUnit,
  readSpacing,
  sameSpacing,
  spacingRule,
  spacingText,
  storedSpacing,
  type Spacing,
  type SpacingKind,
  type SpacingUnit,
} from './spacing-units.js';

type Units = Readonly<Record<SpacingKind, SpacingUnit>>;

/** V152-B2: the units one editor's panels show; the panels come and go with the selection. */
class UnitStore {
  private units: Units = { letterSpacing: '%', lineHeight: '%' };
  private readonly listeners = new Set<() => void>();
  readonly get = () => this.units;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  set(kind: SpacingKind, unit: SpacingUnit): void {
    if (this.units[kind] === unit) return;
    this.units = { ...this.units, [kind]: unit };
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

/** V-152: letter spacing or line height with the button of its unit. */
export function SpacingField({
  kind,
  label,
  stored,
  size,
  identity,
  disabled = false,
  width,
  onLeaveTextEdit,
  commit,
}: {
  kind: SpacingKind;
  label: string;
  /** The value as the document holds it, or null when mixed. */
  stored: number | null;
  /** The one font size of the characters, or null when they have several. */
  size: number | null;
  identity: string;
  disabled?: boolean;
  width?: number;
  /** V161-R6: given for a field that works on a text edit selection, as `TextField` has it. */
  onLeaveTextEdit?: () => void;
  /** Writes a value that is within the model's limits. */
  commit: (stored: number) => boolean;
}) {
  const t = useMessages();
  const store = storeOf(useEditor());
  const units = useSyncExternalStore(store.subscribe, store.get, store.get);
  const unit = size === null ? '%' : units[kind];
  const other = unit === '%' ? 'px' : '%';
  const unitName = (of: SpacingUnit) => (of === '%' ? t('spacing.percent') : of);
  const spacing: Spacing = { kind, stored, unit, size };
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
        accepted: (text) => {
          const named = namedUnit(text);
          if (named !== null) store.set(kind, named);
        },
      }}
      commit={(text) => {
        const next = text.trim() === '' ? null : storedSpacing(Number(text), spacing);
        return next !== null && (sameSpacing(next, spacing) || commit(next));
      }}
      suffix={
        <button
          type="button"
          {...(onLeaveTextEdit === undefined ? {} : textEditButton(onLeaveTextEdit))}
          aria-label={t('spacing.unitButton', { field: label, unit: unitName(unit) })}
          title={
            size === null
              ? t('spacing.severalSizes')
              : t('spacing.showIn', { unit: unitName(other) })
          }
          // Not `disabled`: a press on such a button would take the focus from a text being edited.
          aria-disabled={size === null ? true : undefined}
          style={size === null ? DISABLED_UNIT : UNIT_BUTTON}
          onClick={() => {
            if (size !== null) store.set(kind, other);
          }}
        >
          {unit}
        </button>
      }
    />
  );
}
