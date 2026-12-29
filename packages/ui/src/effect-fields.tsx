import type { Command, Effect } from '@vector-studio/react';
import { useEffect, useRef } from 'react';
import { ColorWell } from './color-controls.js';
import {
  addEffectCommand,
  effectColorCommand,
  effectKindCommand,
  effectLabel,
  effectNumberCommand,
  effectOpacityCommand,
  kindOptions,
  opacityText,
  removeEffectCommand,
  toggleEffectCommand,
  type EffectHolder,
  type EffectNumberKey,
  type EffectRow,
} from './effects-model.js';
import {
  Captioned,
  ColourPair,
  FIELDS_STYLE,
  MENU_STYLE,
  NARROW_FIELD,
  Row,
  TextField,
} from './fields.js';
import { useMessages, useMessageTable } from './locale.js';
import type { MessageKey } from './messages.js';
import { NUMBERS } from './number-input.js';
import { choiceOf, commonText } from './property-model.js';

// The controls of an effect list (E41-U7; V-36 contract, section 6), shared by the property
// panel's Effects sections and the effect styles of the Local styles panel (V88-U2).

type Kind = Effect['kind'];
/** Runs one command; false when it was refused. */
type Run = (command: Command) => boolean;

/** V88-U2: the style whose effects the controls edit; without one, they are the selected layers'. */
export type EffectOwner = Readonly<{ label: string; testId: string }>;

const EFFECT_FIELDS: readonly Readonly<{
  key: EffectNumberKey;
  label: MessageKey;
  shadow: boolean;
}>[] = [
  { key: 'offsetX', label: 'transform.x', shadow: true },
  { key: 'offsetY', label: 'transform.y', shadow: true },
  { key: 'radius', label: 'effects.blur', shadow: false },
  // V109-C2.
  { key: 'spread', label: 'effects.spread', shadow: true },
];

/** The prefix of the test IDs of an owner's effects. */
const prefixOf = (owner: EffectOwner | undefined) =>
  owner === undefined ? '' : `${owner.testId}-`;

/** One effect row: visible, colour and opacity (shadows), X, Y (shadows), blur, remove. */
export function EffectRowFields({
  nodes,
  row,
  offered,
  disabled = false,
  removable = true,
  owner,
  through,
  run: send,
}: {
  nodes: readonly EffectHolder[];
  row: EffectRow;
  offered: readonly Kind[];
  disabled?: boolean;
  /** False for the only effect of a style, which cannot be empty. */
  removable?: boolean;
  owner?: EffectOwner | undefined;
  /** What `run` gets of a command of these fields; null refuses it. Without it, the command. */
  through?: ((command: Command) => Command | null) | undefined;
  run: Run;
}) {
  const run: Run = (command) => {
    const own = through === undefined ? command : through(command);
    return own !== null && send(own);
  };
  const t = useMessages();
  const messages = useMessageTable();
  const n = row.index + 1;
  const name =
    owner === undefined
      ? t('effects.nameOf', { n })
      : t('effects.styleNameOf', { name: owner.label, n });
  const testId = `${prefixOf(owner)}effect-${row.index}`;
  const kinds = kindOptions(row, offered);
  const box = useRef<HTMLInputElement>(null);
  // Set on every render: a refused toggle lets the browser clear the mark while the state
  // stays 'mixed'.
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = row.visible.state === 'mixed';
  });
  const colorValue = choiceOf(row.hex);
  const setColor = (hex: string) => {
    const command = effectColorCommand(nodes, row, hex);
    return command !== null && run(command);
  };
  // The kind and each holder's effect are part of what a field edits, so a removal that moves
  // another effect to this index resets the draft and its invalid mark.
  const identity = `${JSON.stringify(nodes.map((node) => node.id))} ${row.index} ${JSON.stringify(
    nodes.map((node) => node.effects[row.index] ?? null),
  )}`;
  // What stays the same while the picker writes: an effect more or less closes it (V149-P6).
  const place = JSON.stringify([row.kind, nodes.map((node) => [node.id, node.effects.length])]);
  return (
    <div
      role="group"
      aria-label={`${name} ${effectLabel(row.kind, messages)}`}
      data-testid={testId}
      data-kind={row.kind}
      style={FIELDS_STYLE}
    >
      <input
        ref={box}
        type="checkbox"
        aria-label={t('paint.visibleOf', { name })}
        data-testid={`${testId}-visible`}
        checked={row.visible.state === 'one' && row.visible.value}
        disabled={disabled}
        onChange={() => void run(toggleEffectCommand(nodes, row))}
      />
      <Captioned caption={t('field.kind')} width={170}>
        <select
          style={MENU_STYLE}
          aria-label={t('effects.kindOf', { name })}
          data-testid={`${testId}-kind`}
          value={row.kind}
          disabled={disabled || kinds.length < 2}
          onChange={(event) => void run(effectKindCommand(nodes, row, event.target.value as Kind))}
        >
          {row.kind === 'mixed' && <option value="mixed">{effectLabel('mixed', messages)}</option>}
          {(kinds.length === 0 && row.kind !== 'mixed' ? [row.kind] : kinds).map((kind) => (
            <option key={kind} value={kind}>
              {effectLabel(kind, messages)}
            </option>
          ))}
        </select>
      </Captioned>
      {row.shadow && (
        <>
          <ColourPair>
            <TextField
              identity={identity}
              label={t('paint.colourOf', { name })}
              caption={t('field.colour')}
              width={72}
              value={colorValue}
              disabled={disabled}
              commit={setColor}
            />
            <ColorWell
              label={t('paint.pickerOf', { name })}
              name={t('paint.colourOf', { name })}
              testId={`${testId}-colour-picker`}
              target={place}
              value={colorValue}
              disabled={disabled}
              command={(hex) => {
                const command = effectColorCommand(nodes, row, hex);
                return command === null || through === undefined ? command : through(command);
              }}
              run={send}
            />
          </ColourPair>
          <TextField
            identity={identity}
            label={t('paint.opacityOf', { name })}
            number={NUMBERS.opacity}
            caption={t('field.opacity')}
            suffix="%"
            width={NARROW_FIELD}
            value={opacityText(row.alpha)}
            disabled={disabled || row.hex.state !== 'one'}
            commit={(text) => {
              const command = effectOpacityCommand(nodes, row, text);
              return command !== null && run(command);
            }}
          />
        </>
      )}
      {EFFECT_FIELDS.filter((field) => row.shadow || !field.shadow).map(({ key, label }) => (
        <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <span aria-hidden="true" style={{ opacity: 0.6 }}>
            {t(label)}
          </span>
          <TextField
            identity={identity}
            label={`${name} ${t(label)}`}
            number={
              key === 'radius'
                ? NUMBERS.effectRadius
                : key === 'spread'
                  ? NUMBERS.effectSpread
                  : NUMBERS.effectOffset
            }
            value={commonText(row[key])}
            disabled={disabled}
            commit={(text) => {
              const command = effectNumberCommand(nodes, row, key, text);
              return command !== null && run(command);
            }}
          />
        </label>
      ))}
      <button
        type="button"
        aria-label={t('paint.remove', { name })}
        title={t('paint.remove', { name: name.toLowerCase() })}
        data-testid={`${testId}-remove`}
        disabled={disabled || !removable}
        onClick={() => void run(removeEffectCommand(nodes, row.index))}
      >
        −
      </button>
    </div>
  );
}

/** The add buttons' test IDs after their owner's prefix (V-36 contract, section 6). */
const ADD_TEST_IDS: Readonly<Record<Kind, string>> = {
  dropShadow: 'add-shadow',
  innerShadow: 'add-inner-shadow',
  layerBlur: 'add-blur',
  backgroundBlur: 'add-background-blur',
};

/** A button per kind the host projects, which adds that effect to each holder. */
export function EffectAddButtons({
  nodes,
  offered,
  disabled = false,
  owner,
  run,
}: {
  nodes: readonly EffectHolder[];
  offered: readonly Kind[];
  disabled?: boolean;
  owner?: EffectOwner | undefined;
  run: Run;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  return (
    <Row>
      {offered.map((kind) => (
        <button
          key={kind}
          type="button"
          {...(owner === undefined
            ? {}
            : {
                'aria-label': t('field.addTo', {
                  kind: effectLabel(kind, messages).toLowerCase(),
                  name: owner.label,
                }),
              })}
          data-testid={`${owner?.testId ?? 'effects'}-${ADD_TEST_IDS[kind]}`}
          disabled={disabled}
          onClick={() => void run(addEffectCommand(nodes, kind))}
        >
          + {effectLabel(kind, messages)}
        </button>
      ))}
    </Row>
  );
}
