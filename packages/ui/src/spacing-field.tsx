import { useEditor, type Editor } from '@vector-studio/react';
import { useSyncExternalStore } from 'react';
import { TextField } from './fields.js';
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

const CAPTIONS = { letterSpacing: 'Letter spacing', lineHeight: 'Line height' } as const;
const UNIT_NAMES = { '%': 'percent', px: 'px' } as const;

const UNIT_BUTTON = {
  flex: 'none',
  minWidth: 16,
  padding: 0,
  border: 'none',
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  fontSize: 11,
  lineHeight: 1,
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
  commit,
}: {
  kind: SpacingKind;
  label: string;
  /** The value as the document holds it, or null when mixed. */
  stored: number | null;
  /** The one font size of the text, or null when it has several. */
  size: number | null;
  identity: string;
  disabled?: boolean;
  width?: number;
  /** Writes a value that is within the model's limits. */
  commit: (stored: number) => boolean;
}) {
  const store = storeOf(useEditor());
  const units = useSyncExternalStore(store.subscribe, store.get, store.get);
  const unit = size === null ? '%' : units[kind];
  const other = unit === '%' ? 'px' : '%';
  const spacing: Spacing = { kind, stored, unit, size };
  return (
    <TextField
      identity={identity}
      label={label}
      caption={CAPTIONS[kind]}
      {...(width === undefined ? {} : { width })}
      number={spacingRule(spacing)}
      value={spacingText(spacing)}
      disabled={disabled}
      reading={{
        stored: String(stored),
        read: (text) => readSpacing(text, spacing),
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
          aria-label={`${label} unit: ${UNIT_NAMES[unit]}`}
          title={size === null ? 'The text has several font sizes' : `Show in ${UNIT_NAMES[other]}`}
          disabled={size === null}
          style={UNIT_BUTTON}
          onClick={() => store.set(kind, other)}
        >
          {unit}
        </button>
      }
    />
  );
}
