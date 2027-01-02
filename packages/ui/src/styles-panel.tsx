import {
  useEditorQuery,
  useEditorSelector,
  type Color,
  type Command,
  type CommandResult,
  type DocumentV8,
  type Effect,
  type EffectStyle,
  type GridStyle,
  type NamedTextStyle,
  type TextWeight,
  type TypographyInput,
  type Variable,
} from '@vector-studio/react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  changedColour,
  colorHex,
  isGradient,
  numberText,
  parseNumber,
} from './appearance-model.js';
import { ColorWell } from './color-controls.js';
import { EffectAddButtons, EffectRowFields } from './effect-fields.js';
import { editedEffects, effectRows } from './effects-model.js';
import { useControlKeys } from './field-keys.js';
import { Choice, Row, TextField } from './fields.js';
import { GridAddButtons, GridRowFields } from './layout-grid-fields.js';
import { editedGrids } from './layout-grid-model.js';
import { usePanelCommands } from './label-drag.js';
import { NUMBERS } from './number-input.js';
import { FontField } from './font-field.js';
import { useMessages, useMessageTable } from './locale.js';
import { parseFontSize, refusalText, TEXT_WEIGHT_NAMES, TEXT_WEIGHTS } from './property-model.js';
import { PickerHost } from './picker-host.js';
import { useRowFocus, type RowPlace } from './row-focus.js';
import { LetterSpacingField, LineHeightField } from './spacing-field.js';
import { BindingChip, BindMenu } from './style-controls.js';
import {
  addEffectStyleCommand,
  addGridStyleCommand,
  addTextStyleCommand,
  effectsText,
  gridsText,
  linkCommand,
  linkOptions,
  linkState,
  NEW_STYLE_PAINT,
  nextModeName,
  nextStyleName,
  nextVariableName,
  paintCss,
  tablesOfDocument,
  typographyText,
  type StyleTables,
} from './styles-model.js';
import { NAME_STYLE, TableList } from './table-list.js';

// V-39 contract (docs/plans/viz-v39-styles-variables-contract.md), U4: the Local styles panel.
// It lists the document's colour styles, text styles (V-81), effect styles (V-88), grid
// styles (V-138) and variables and edits them through the section 3 table commands only (one command, one undo step
// each); a refused command shows its code or its notice.

const SWATCH = {
  display: 'inline-block',
  width: 18,
  height: 18,
  borderRadius: 3,
  border: '1px solid var(--vs-edge, rgba(128, 128, 128, 0.6))',
  flex: 'none',
} as const;

/** A table the document has not, the same at every render. */
const NO_ENTRIES: readonly never[] = [];

/**
 * One variable's value in one mode (U4, V147-U2): its field, or the chip of the
 * variable it uses, then the button that links it to another variable (V138-A-U1).
 */
function ValueCell({
  tables,
  ...cell
}: Parameters<typeof ValueField>[0] & { tables: StyleTables }) {
  const { variable, mode, modeIndex, index, run } = cell;
  const t = useMessages();
  const messages = useMessageTable();
  const state = linkState(tables, variable, mode, messages);
  const testId = `variable-${index}-link-${mode}`;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {state.state === 'none' ? (
        <ValueField {...cell} />
      ) : (
        <BindingChip testId={testId} state={state} />
      )}
      <BindMenu
        label={t('variables.linkOf', { n: index, mode: modeIndex })}
        testId={testId}
        buttonTestId={testId}
        heading={t('variables.use')}
        empty={t('variables.noOther')}
        options={() => linkOptions(tables, variable, mode, messages)}
        bound={state.state !== 'none'}
        bind={(ref) => {
          const command = linkCommand(tables, variable, mode, ref);
          if (command !== null) run(command);
        }}
      />
    </span>
  );
}

/** The value of one variable in one mode: a colour well, a number or text field, or a checkbox. */
function ValueField({
  variable,
  mode,
  modeIndex,
  index,
  run,
}: {
  variable: Variable;
  mode: string;
  /** The mode's position from 1: mode names may repeat (V39-S3), labels must not. */
  modeIndex: number;
  index: number;
  run: (command: Command) => boolean;
}) {
  const value = variable.values[mode];
  const t = useMessages();
  const label = t('variables.valueOf', { n: index, mode: modeIndex });
  const setting = (next: Color | number | string | boolean): Command => ({
    type: 'updateVariable',
    id: variable.id,
    values: { [mode]: next },
  });
  if (variable.type === 'color') {
    const color = value as Color;
    return (
      <ColorWell
        label={label}
        testId={`variable-${index}-value-${mode}`}
        target={variable.id}
        value={colorHex(color)}
        alpha={color.a}
        command={(change) => {
          const next = changedColour(change, color);
          return next === null ? null : setting(next);
        }}
        run={run}
      />
    );
  }
  if (variable.type === 'boolean') {
    return (
      <input
        type="checkbox"
        aria-label={label}
        checked={value as boolean}
        onChange={(event) => void run(setting(event.currentTarget.checked))}
      />
    );
  }
  if (variable.type === 'string') {
    return (
      <TextField
        identity={variable.id}
        label={label}
        value={value as string}
        commit={(text) => run(setting(text))}
      />
    );
  }
  return (
    <TextField
      label={label}
      number={NUMBERS.any}
      value={numberText(value as number)}
      commit={(text) => {
        const next = parseNumber(text);
        return next !== null && run(setting(next));
      }}
    />
  );
}

/** What the rows with an `Edit` button share. */
type RowProps = Readonly<{
  /** The entry's number from 1 in shown order (V178-P1). */
  index: number;
  /** The button that moves the row, or nothing. */
  handle: ReactNode;
  run: (command: Command) => boolean;
  /** Runs a command that gives the style a new name, which can move its row. */
  rename: (command: Command) => boolean;
  editing: boolean;
  onEdit: () => void;
}>;

/** V81-U2: a text style's row, and its fields while `Edit` is on; each edit is one command. */
function TextStyleRow({
  style,
  index,
  document,
  run,
  exitTextEdit,
  handle,
  rename,
  editing,
  onEdit,
}: RowProps & {
  style: NamedTextStyle;
  document: DocumentV8;
  /** Ends the edit mode of a text still being created, which the font field alone keeps. */
  exitTextEdit: () => void;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const label = t('styles.text.nameOf', { n: index });
  const testId = `text-style-${index}`;
  const set = (patch: Partial<TypographyInput>) =>
    run({ type: 'updateTextStyle', id: style.id, style: patch });
  return (
    <>
      <Row>
        {handle}
        <TextField
          identity={style.id}
          label={t('styles.nameFieldOf', { name: label })}
          value={style.name}
          inputStyle={NAME_STYLE}
          commit={(name) => rename({ type: 'updateTextStyle', id: style.id, name })}
        />
        <span data-testid={`${testId}-summary`} style={{ opacity: 0.7 }}>
          {typographyText(style, messages)}
        </span>
        <button
          type="button"
          aria-label={t('styles.text.edit', { n: index })}
          aria-expanded={editing}
          data-testid={`${testId}-edit`}
          onClick={onEdit}
        >
          {t('styles.edit')}
        </button>
        <button
          type="button"
          aria-label={t('styles.text.delete', { n: index })}
          onClick={() => void run({ type: 'removeTextStyle', id: style.id })}
        >
          ×
        </button>
      </Row>
      {editing && (
        <div
          role="group"
          aria-label={t('styles.fieldsOf', { name: label })}
          data-testid={`${testId}-fields`}
        >
          <Row end>
            <FontField
              identity={style.id}
              label={t('styles.familyOf', { name: label })}
              caption={t('styles.family')}
              value={style.family}
              disabled={false}
              document={document}
              onLeaveTextEdit={exitTextEdit}
              commit={(family) => set({ family })}
            />
            <TextField
              identity={style.id}
              label={t('styles.sizeOf', { name: label })}
              number={NUMBERS.fontSize}
              caption={t('styles.size')}
              value={numberText(style.size)}
              commit={(text) => {
                const size = parseFontSize(text);
                return size !== null && set({ size });
              }}
            />
          </Row>
          <Row end>
            <Choice
              label={t('styles.weightOf', { name: label })}
              caption={t('styles.weight')}
              value={`${style.weight ?? 400}` as const}
              options={TEXT_WEIGHTS}
              names={TEXT_WEIGHT_NAMES}
              onChange={(value) => void set({ weight: Number(value) as TextWeight })}
            />
            <label>
              <input
                type="checkbox"
                aria-label={t('styles.italicOf', { name: label })}
                checked={style.italic === true}
                onChange={(event) => void set({ italic: event.currentTarget.checked })}
              />
              {t('text.italic')}
            </label>
          </Row>
          <Row end>
            <LetterSpacingField
              label={t('styles.letterSpacingOf', { name: label })}
              identity={style.id}
              stored={style.letterSpacing}
              size={style.size}
              commit={(letterSpacing) => set({ letterSpacing })}
            />
            <LineHeightField
              label={t('styles.lineHeightOf', { name: label })}
              identity={style.id}
              stored={style.lineHeightPx ?? style.lineHeight}
              unit={style.lineHeightPx === undefined ? '%' : 'px'}
              size={style.size}
              commit={set}
            />
          </Row>
        </div>
      )}
    </>
  );
}

/** V88-U2: an effect style's row, and its effects while `Edit` is on; each edit is one command. */
function EffectStyleRow({
  style,
  index,
  offered,
  run,
  handle,
  rename,
  editing,
  onEdit,
}: RowProps & {
  style: EffectStyle;
  offered: readonly Effect['kind'][];
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const owner = { label: t('styles.effect.nameOf', { n: index }), testId: `effect-style-${index}` };
  const holders = [style];
  const rows = effectRows(holders);
  // The rows build node-level effect commands; they become updates of the style's whole list.
  const edit = (command: Command) => {
    const effects = editedEffects(style.effects, command);
    return effects !== null && run({ type: 'updateEffectStyle', id: style.id, effects });
  };
  return (
    <>
      <Row>
        {handle}
        <TextField
          identity={style.id}
          label={t('styles.nameFieldOf', { name: owner.label })}
          value={style.name}
          inputStyle={NAME_STYLE}
          commit={(name) => rename({ type: 'updateEffectStyle', id: style.id, name })}
        />
        <span data-testid={`${owner.testId}-summary`} style={{ opacity: 0.7 }}>
          {effectsText(style.effects, messages)}
        </span>
        <button
          type="button"
          aria-label={t('styles.effect.edit', { n: index })}
          aria-expanded={editing}
          data-testid={`${owner.testId}-edit`}
          onClick={onEdit}
        >
          {t('styles.edit')}
        </button>
        <button
          type="button"
          aria-label={t('styles.effect.delete', { n: index })}
          onClick={() => void run({ type: 'removeEffectStyle', id: style.id })}
        >
          ×
        </button>
      </Row>
      {editing && (
        <div
          role="group"
          aria-label={t('styles.effectsOf', { name: owner.label })}
          data-testid={`${owner.testId}-fields`}
        >
          {offered.length > 0 && (
            <EffectAddButtons nodes={holders} offered={offered} owner={owner} run={edit} />
          )}
          {rows.map((row) => (
            <EffectRowFields
              key={row.index}
              nodes={holders}
              row={row}
              offered={offered}
              removable={rows.length > 1}
              owner={owner}
              run={edit}
            />
          ))}
        </div>
      )}
    </>
  );
}

/** V138-C-U2: a grid style's row, and its grids while `Edit` is on; each edit is one command. */
function GridStyleRow({
  style,
  index,
  run,
  handle,
  rename,
  editing,
  onEdit,
}: RowProps & {
  style: GridStyle;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const owner = { label: t('styles.grid.nameOf', { n: index }), testId: `grid-style-${index}` };
  const holder = { id: style.id, layoutGrids: style.grids };
  // The rows build a frame's commands; they become updates of the style's whole list.
  const edit = (command: Command) => {
    const grids = editedGrids(command);
    return grids !== null && run({ type: 'updateGridStyle', id: style.id, grids });
  };
  return (
    <>
      <Row>
        {handle}
        <TextField
          identity={style.id}
          label={t('styles.nameFieldOf', { name: owner.label })}
          value={style.name}
          inputStyle={NAME_STYLE}
          commit={(name) => rename({ type: 'updateGridStyle', id: style.id, name })}
        />
        <span data-testid={`${owner.testId}-summary`} style={{ opacity: 0.7 }}>
          {gridsText(style.grids, messages)}
        </span>
        <button
          type="button"
          aria-label={t('styles.grid.edit', { n: index })}
          aria-expanded={editing}
          data-testid={`${owner.testId}-edit`}
          onClick={onEdit}
        >
          {t('styles.edit')}
        </button>
        <button
          type="button"
          aria-label={t('styles.grid.delete', { n: index })}
          onClick={() => void run({ type: 'removeGridStyle', id: style.id })}
        >
          ×
        </button>
      </Row>
      {editing && (
        <div
          role="group"
          aria-label={t('styles.gridsOf', { name: owner.label })}
          data-testid={`${owner.testId}-fields`}
        >
          <GridAddButtons node={holder} owner={owner} run={edit} />
          {style.grids.map((grid, at) => (
            <GridRowFields
              key={at}
              node={holder}
              grid={grid}
              index={at}
              removable={style.grids.length > 1}
              owner={owner}
              run={edit}
            />
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The Local styles panel (V-39 U4), the `region` named "Local styles" (test ID `styles-panel`):
 * the colour styles (swatch, inline rename, a colour well for a solid style, delete) and `+` (a
 * new `#D9D9D9` style named `Color <n>`); the text styles (V81-U2: inline rename, a summary, the
 * fields under `Edit`, delete) and `+` (the text tool's font as `Text <n>`); the effect styles
 * (V88-U2: the same, with the Effects section's controls) and `+` (a drop shadow); the grid styles
 * (V138-C-U2: with the Layout grid section's controls) and `+` (a uniform grid); the variables with
 * an active-mode selector, add, rename and remove mode, a row per variable (name, type, one value
 * per mode, delete), and add colour, number, text or boolean variable. A list shows "/" in its names as
 * folders, and its rows are moved by their handles (V-178). next-host's studio mounts it in its right
 * column when nothing is selected.
 */
export function StylesPanel() {
  return (
    <PickerHost live={false}>
      <LocalStyles />
    </PickerHost>
  );
}

function LocalStyles() {
  const keys = useControlKeys();
  const execute = usePanelCommands();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const textStyle = useEditorSelector((snapshot) => snapshot.textStyle);
  const textEdit = useEditorSelector((snapshot) => snapshot.textEdit);
  const tables = useMemo(() => tablesOfDocument(document), [document]);
  // The kinds the host projects (V-36 contract, section 6).
  const offered = useEditorQuery({ type: 'effectKinds' });
  const messages = useMessageTable();
  const t = useMessages();
  /** The last command's result, whose words are made in the language of the drawing. */
  const [last, setLast] = useState<CommandResult | null>(null);
  const status = last === null ? '' : refusalText(last, messages);
  const run = (command: Command): boolean => {
    const result = execute(command);
    setLast(result);
    return result.ok;
  };
  const root = useRef<HTMLElement | null>(null);
  const focus = useRowFocus(root);
  const rename = (command: Command, placeOf?: RowPlace) => focus.keep(() => run(command), placeOf);
  /** The IDs of the styles whose `Edit` is on, which are unique across the tables (V81-S1). */
  const [edited, setEdited] = useState<readonly string[]>([]);
  const present = edited.filter((id) =>
    [tables.textStyles, tables.effectStyles, tables.gridStyles].some((styles) =>
      styles?.some((style) => style.id === id),
    ),
  );
  // An undo of a style's removal does not open its fields again.
  if (present.length < edited.length) setEdited(present);
  const editing = (id: string) => ({
    editing: edited.includes(id),
    onEdit: () =>
      setEdited((ids) => (ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id])),
  });
  const exitTextEdit = () => {
    if (textEdit !== null && globalThis.document?.hasFocus() === true) {
      execute({ type: 'exitTextEdit' });
    }
  };
  const styles = tables.colorStyles ?? NO_ENTRIES;
  const set = tables.variables;
  const modes = set?.modes ?? [];
  const active = modes.find((mode) => mode.id === set?.mode);
  return (
    <section
      aria-label={t('styles.title')}
      data-testid="styles-panel"
      ref={root}
      style={{ fontSize: 13 }}
      onKeyDown={keys.onKeyDown}
      onBlurCapture={focus.onBlurCapture}
      onBlur={() => {
        keys.onBlur();
        focus.onBlur();
      }}
    >
      <h2 style={{ fontSize: 13, margin: '8px 0 4px' }}>{t('styles.title')}</h2>
      <fieldset>
        <legend>{t('colour.styles')}</legend>
        {styles.length === 0 && <p style={{ margin: 0, opacity: 0.7 }}>{t('styles.none')}</p>}
        <TableList table="colorStyles" entries={styles} run={run} rename={rename}>
          {(style, n, handle) => {
            const name = t('styles.colour.nameOf', { n });
            return (
              <Row>
                {handle}
                <span
                  aria-hidden="true"
                  data-testid={`style-${n}-swatch`}
                  style={{ ...SWATCH, background: paintCss(style.paint) }}
                />
                <TextField
                  identity={style.id}
                  label={t('styles.nameFieldOf', { name })}
                  value={style.name}
                  inputStyle={NAME_STYLE}
                  commit={(name) => rename({ type: 'updateColorStyle', id: style.id, name })}
                />
                {!isGradient(style.paint) && (
                  <ColorWell
                    label={t('paint.colourOf', { name })}
                    testId={`style-${n}-colour`}
                    target={style.id}
                    value={colorHex(style.paint)}
                    alpha={style.paint.a}
                    command={(change) => {
                      const paint = isGradient(style.paint)
                        ? null
                        : changedColour(change, style.paint);
                      return paint && { type: 'updateColorStyle', id: style.id, paint };
                    }}
                    run={run}
                  />
                )}
                <button
                  type="button"
                  aria-label={t('styles.colour.delete', { n })}
                  onClick={() => void run({ type: 'removeColorStyle', id: style.id })}
                >
                  ×
                </button>
              </Row>
            );
          }}
        </TableList>
        <Row>
          <button
            type="button"
            aria-label={t('styles.colour.add')}
            data-testid="add-style"
            onClick={() =>
              void run({
                type: 'createColorStyle',
                name: nextStyleName(tables),
                paint: NEW_STYLE_PAINT,
              })
            }
          >
            +
          </button>
        </Row>
      </fieldset>
      <fieldset>
        <legend>{t('styles.text.title')}</legend>
        {tables.textStyles === undefined && (
          <p style={{ margin: 0, opacity: 0.7 }}>{t('styles.text.none')}</p>
        )}
        <TableList
          table="textStyles"
          entries={tables.textStyles ?? NO_ENTRIES}
          run={run}
          rename={rename}
        >
          {(style, n, handle) => (
            <TextStyleRow
              style={style}
              index={n}
              handle={handle}
              document={document}
              run={run}
              rename={rename}
              {...editing(style.id)}
              exitTextEdit={exitTextEdit}
            />
          )}
        </TableList>
        <Row>
          <button
            type="button"
            aria-label={t('styles.text.add')}
            data-testid="add-text-style"
            onClick={() => void run(addTextStyleCommand(tables, textStyle))}
          >
            +
          </button>
        </Row>
      </fieldset>
      <fieldset>
        <legend>{t('styles.effect.title')}</legend>
        {tables.effectStyles === undefined && (
          <p style={{ margin: 0, opacity: 0.7 }}>{t('styles.effect.none')}</p>
        )}
        <TableList
          table="effectStyles"
          entries={tables.effectStyles ?? NO_ENTRIES}
          run={run}
          rename={rename}
        >
          {(style, n, handle) => (
            <EffectStyleRow
              style={style}
              index={n}
              handle={handle}
              offered={offered}
              run={run}
              rename={rename}
              {...editing(style.id)}
            />
          )}
        </TableList>
        {offered.length > 0 && (
          <Row>
            <button
              type="button"
              aria-label={t('styles.effect.add')}
              data-testid="add-effect-style"
              onClick={() => void run(addEffectStyleCommand(tables))}
            >
              +
            </button>
          </Row>
        )}
      </fieldset>
      <fieldset>
        <legend>{t('styles.grid.title')}</legend>
        {tables.gridStyles === undefined && (
          <p style={{ margin: 0, opacity: 0.7 }}>{t('styles.grid.none')}</p>
        )}
        <TableList
          table="gridStyles"
          entries={tables.gridStyles ?? NO_ENTRIES}
          run={run}
          rename={rename}
        >
          {(style, n, handle) => (
            <GridStyleRow
              style={style}
              index={n}
              handle={handle}
              run={run}
              rename={rename}
              {...editing(style.id)}
            />
          )}
        </TableList>
        <Row>
          <button
            type="button"
            aria-label={t('styles.grid.add')}
            data-testid="add-grid-style"
            onClick={() => void run(addGridStyleCommand(tables))}
          >
            +
          </button>
        </Row>
      </fieldset>
      <fieldset>
        <legend>{t('variables.title')}</legend>
        {/* V39-S2: without a variable set the mode controls show, disabled. */}
        <Row>
          <select
            aria-label={t('variables.activeMode')}
            disabled={set === undefined}
            value={set?.mode ?? ''}
            onChange={(event) =>
              void run({ type: 'setVariableMode', id: event.currentTarget.value })
            }
          >
            {modes.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {mode.name}
              </option>
            ))}
          </select>
          {active !== undefined && (
            <TextField
              identity={active.id}
              label={t('variables.modeName')}
              value={active.name}
              commit={(name) => run({ type: 'renameVariableMode', id: active.id, name })}
            />
          )}
          <button
            type="button"
            aria-label={t('variables.addMode')}
            disabled={set === undefined}
            onClick={() => void run({ type: 'addVariableMode', name: nextModeName(tables) })}
          >
            {t('variables.addModeButton')}
          </button>
          <button
            type="button"
            aria-label={t('variables.removeMode')}
            disabled={set === undefined || modes.length <= 1}
            onClick={() => {
              if (set !== undefined) void run({ type: 'removeVariableMode', id: set.mode });
            }}
          >
            {t('variables.removeModeButton')}
          </button>
        </Row>
        <TableList table="variables" entries={set?.items ?? NO_ENTRIES} run={run} rename={rename}>
          {(variable, n, handle) => (
            <Row>
              {handle}
              <TextField
                identity={variable.id}
                label={t('variables.nameOf', { n })}
                value={variable.name}
                inputStyle={NAME_STYLE}
                commit={(name) => rename({ type: 'updateVariable', id: variable.id, name })}
              />
              <span data-testid={`variable-${n}-type`} style={{ opacity: 0.7 }}>
                {t(`variables.type.${variable.type}`)}
              </span>
              {modes.map((mode, m) => (
                <ValueCell
                  key={mode.id}
                  tables={tables}
                  variable={variable}
                  mode={mode.id}
                  modeIndex={m + 1}
                  index={n}
                  run={run}
                />
              ))}
              <button
                type="button"
                aria-label={t('variables.delete', { n })}
                onClick={() => void run({ type: 'removeVariable', id: variable.id })}
              >
                ×
              </button>
            </Row>
          )}
        </TableList>
        <Row>
          <button
            type="button"
            aria-label={t('variables.add.color')}
            data-testid="add-colour-variable"
            onClick={() =>
              void run({
                type: 'createVariable',
                name: nextVariableName(tables, 'color'),
                kind: 'color',
                value: NEW_STYLE_PAINT,
              })
            }
          >
            {t('variables.addButton.color')}
          </button>
          <button
            type="button"
            aria-label={t('variables.add.number')}
            data-testid="add-number-variable"
            onClick={() =>
              void run({
                type: 'createVariable',
                name: nextVariableName(tables, 'number'),
                kind: 'number',
                value: 1,
              })
            }
          >
            {t('variables.addButton.number')}
          </button>
          <button
            type="button"
            aria-label={t('variables.add.string')}
            data-testid="add-text-variable"
            onClick={() =>
              void run({
                type: 'createVariable',
                name: nextVariableName(tables, 'string'),
                kind: 'string',
                value: 'Text',
              })
            }
          >
            {t('variables.addButton.string')}
          </button>
          <button
            type="button"
            aria-label={t('variables.add.boolean')}
            data-testid="add-boolean-variable"
            onClick={() =>
              void run({
                type: 'createVariable',
                name: nextVariableName(tables, 'boolean'),
                kind: 'boolean',
                value: true,
              })
            }
          >
            {t('variables.addButton.boolean')}
          </button>
        </Row>
      </fieldset>
      {status !== '' && (
        <p data-testid="styles-error" role="status" style={{ color: 'var(--vs-danger, #b00)' }}>
          {status}
        </p>
      )}
    </section>
  );
}
