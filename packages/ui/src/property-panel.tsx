import {
  ARROWS,
  splitOverridePath,
  useActivePage,
  useEditor,
  useEditorQuery,
  useEditorSelector,
  useSelection,
  type AutoLayout,
  type BindingKey,
  type BooleanOp,
  type Command,
  type CommandResult,
  type Constraints,
  type DocumentV8,
  type KeyBinding,
  type NodeV8,
  type TextEditState,
  type TextStyleKey,
  type TextWeight,
  type TextNodeV8,
} from '@vector-studio/react';
import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  fillPaintOf,
  isImagePaint,
  leadGradient,
  paintForKind,
  paintKind,
  paintKindNames,
  parseNumber,
  GRADIENT_KINDS,
  type Common,
  type PaintKind,
} from './appearance-model.js';
import {
  booleanActions,
  booleanCommand,
  booleanOps,
  booleanSign,
  booleanTarget,
  flattenAction,
} from './boolean-model.js';
import { EffectAddButtons, EffectRowFields } from './effect-fields.js';
import { backgroundBlurNested, spreadIgnored, effectRows, isMaskSource } from './effects-model.js';
import { shortcutFor, withShortcut } from './editor-toolbar-model.js';
import { GridAddButtons, GridRowFields } from './layout-grid-fields.js';
import { layoutGridTarget, type GridHolder } from './layout-grid-model.js';
import {
  PADDING_SIDES,
  PRIMARY_ALIGNS,
  ROW_COUNTER_ALIGNS,
  autoLayoutSection,
  gapCommand,
  inAutoLayout,
  layoutPatchCommand,
  layoutSwitchCommand,
  limitCommand,
  limitFields,
  lineGapCommand,
  paddingCommand,
  placementCommand,
  placementOf,
  resizingSection,
  runAddAutoLayout,
  sizingCommand,
  type AutoLayoutSection as AutoLayoutState,
  type LimitField,
  type Placement,
  type ResizingSection as ResizingState,
} from './layout-model.js';
import {
  AppearanceError,
  AppearanceLandmark,
  GradientControls,
  gradientToggle,
  ImageControls,
  useAppearance,
  type Appearance,
  type AppearancePart,
  type ImageSupport,
} from './appearance-panel.js';
import { AlignSection } from './align-section.js';
import { lockedInTree } from './layer-command-model.js';
import { LayerTypography } from './layer-typography.js';
import { flipActions, keepsDirection } from './flip-model.js';
import { Icon } from './icons.js';
import { useMessages, useMessageTable } from './locale.js';
import { optionNames, type MessageKey, type Messages } from './messages.js';
import { pathActions } from './path-model.js';
import { CanvasSection } from './canvas-panel.js';
import { ColorWell, textEditButton } from './color-controls.js';
import {
  Captioned,
  Choice,
  FieldOwner,
  FIELDS_STYLE,
  GRID_CELL,
  GRID_INPUT,
  GRID_STYLE,
  HeadingLine,
  MENU_STYLE,
  NARROW_FIELD,
  Row,
  ROW_STYLE,
  Section,
  TextField,
} from './fields.js';
import { useControlKeys } from './field-keys.js';
import { usePanelCommands } from './label-drag.js';
import { NUMBERS } from './number-input.js';
import {
  DefinitionsSection,
  ReferencesSection,
  ValueRows,
  ValuesSection,
} from './component-properties.js';
import { propertyControls } from './component-property-model.js';
import { FontField } from './font-field.js';
import {
  aspectLockButton,
  CONSTRAINTS,
  MAX_LINES_RANGE,
  maxLinesText,
  PARAGRAPH_SPACING_RANGE,
  TEXT_CASE_OPTIONS,
  TEXT_ALIGNS,
  TEXT_FLAG_LETTERS,
  TEXT_WEIGHT_NAMES,
  TEXT_WEIGHTS,
  letterSpacingScope,
  lineHeightScope,
  textLength,
  typedLink,
  TEXT_SIZINGS,
  TRANSFORM_FIELDS,
  clipCommand,
  clipSection,
  commonOf,
  commonText,
  constrainedNodes,
  constraintsCommand,
  endKind,
  endLayers,
  nameCommand,
  visibleCommand,
  arrowCommand,
  swapEndsCommand,
  choiceOf,
  fieldIdentity,
  parseFontSize,
  parseTransform,
  refusalText,
  runPropertyAction,
  textRunStyle,
  textListState,
  TEXT_VERTICAL_ALIGNS,
  selectedNodes,
  symbolSection,
  textNodes,
  textPropsCommand,
  textRange,
  textStyleCommand,
  pickedColorCommand,
  runColor,
  targetCommand,
  targetEditable,
  targetText,
  transformTarget,
  type PropertyAction,
  type TransformKey,
  type TransformTarget,
} from './property-model.js';
import {
  setInstanceFocus,
  targetInstance,
  useInstanceFocus,
  type InstanceFocus,
} from './instance-focus.js';
import { gradientEditTarget } from './gradient-model.js';
import { PickerHost } from './picker-host.js';
import { countRender } from './render-probe.js';
import { SelectionColours } from './selection-colours.js';
import { ShapeSection } from './shape-section.js';
import { LetterSpacingField, LineHeightField } from './spacing-field.js';
import { strokesOf } from './stroke-model.js';
import {
  addPropertyCommand,
  addVariantAction,
  combineAction,
  chooseLayerImage,
  effectOverrideCommand,
  fillOverrideCommand,
  fillText,
  imagePaintOverrideCommand,
  instanceLayers,
  instanceVariantCommand,
  layerControls,
  layerText,
  layerTextCommand,
  layerVariantCommand,
  opacityOverrideCommand,
  opacityPercent,
  overrideCommand,
  removePropertyCommand,
  renamePropertyCommand,
  resetAllAction,
  resetLayerAction,
  selectedSet,
  setProperties,
  shownComponent,
  strokeOverrideCommand,
  variantDropdowns,
  variantFields,
  variantValueCommand,
  visibleOverrideCommand,
  type VariantDropdown,
} from './variant-model.js';
import {
  componentOfInstance,
  componentOfSource,
  componentRows,
  swapInstanceCommand,
} from './component-model.js';
import { variableModeCommand, variableModeRow, type VariableModeRow } from './mode-model.js';
import { exposedLayers, keysAbove, shownPaint, type ExposedLayer } from './nested-layers.js';
import {
  BindingLine,
  RowBinding,
  wellBinding,
  type Binder,
  type BindRun,
} from './style-controls.js';
import {
  bindingState,
  createGridStyleCommand,
  effectStyleActions,
  tablesOfDocument,
  takesSizeVariable,
  textStyleActions,
} from './styles-model.js';

// MVP M8 contract, section 7.3 (M8-R1 to M8-R5, M8-U5): the property panel. Under the moved M4
// appearance panel come the transform, layer (name and visibility), line, constraint, text and
// symbol sections, each shown when a selected node has its fields. A field shows the common
// value or "mixed"; it is editable for one selected node only and read-only (disabled) for
// several, except the transform fields (V-25 slice 9, below). One committed edit is one command (one undo step); text that cannot be a value marks
// the field `aria-invalid` and sends nothing; a refused command also marks it and shows its code
// (`property-refusal`). The section 7.3 buttons carry no test ID (M8-R5). V-25 slice 9 amends
// M8-R2: the transform fields show the selection box and edit several nodes too.

/** Runs one command; false when the editor refused it (the panel shows its code). */
type Run = (command: Command) => boolean;

/** The short sign before each transform field, the same in every language; its name says more. */
const TRANSFORM_PREFIX: Readonly<Record<TransformKey, string>> = {
  x: 'X',
  y: 'Y',
  width: 'W',
  height: 'H',
  rotation: '°',
};

/** The flip buttons in the cell beside the rotation field (V53-U1), V-42's button size. */
const FLIP_BUTTON = {
  width: 26,
  height: 26,
  padding: 0,
  display: 'grid',
  placeItems: 'center',
  flex: 'none',
} as const;

/** What a field needs for its variable button (V147-U1); the button's test ID names the chip too. */
type BoundField = Readonly<{
  bindingKey: BindingKey;
  /** The messages that name the button, and the field before its chip. */
  label: MessageKey;
  testId: string;
  name: MessageKey;
}>;

/** V147-U1: the button at the end of a field that binds it to a variable. */
const VariableButton = ({
  field: { bindingKey, label, testId },
  ...rest
}: {
  field: BoundField;
  binder: Binder;
  nodes: readonly NodeV8[];
  onLeaveTextEdit?: () => void;
}) => (
  <RowBinding
    {...rest}
    bindingKey={bindingKey}
    label={useMessages()(label)}
    testId={testId}
    buttonTestId={testId}
    chip={false}
  />
);

/** The chips of those of `fields` that a variable gives a value, below their line. */
const VariableChips = ({
  fields,
  binder,
  nodes,
}: {
  fields: readonly BoundField[];
  binder: Binder;
  nodes: readonly NodeV8[];
}) => {
  const t = useMessages();
  const messages = useMessageTable();
  return (
    <BindingLine
      fields={fields.map(({ bindingKey, testId, name }) => ({
        name: t(name),
        testId,
        state: bindingState(binder.tables, nodes, bindingKey, messages),
      }))}
    />
  );
};

const SIZE_VARIABLES: Readonly<Partial<Record<TransformKey, BoundField>>> = {
  width: {
    bindingKey: 'width',
    label: 'transform.widthVariable',
    testId: 'bind-width',
    name: 'transform.width',
  },
  height: {
    bindingKey: 'height',
    label: 'transform.heightVariable',
    testId: 'bind-height',
    name: 'transform.height',
  },
};
const GAP_VARIABLE: BoundField = {
  bindingKey: 'gap',
  label: 'autoLayout.gapVariable',
  testId: 'bind-gap',
  name: 'autoLayout.gap',
};
const PADDING_VARIABLES = PADDING_SIDES.map((side): BoundField => {
  const name = `${side[0]!.toUpperCase()}${side.slice(1)}` as Capitalize<typeof side>;
  const label = `autoLayout.paddingVariable.${side}` as const;
  return {
    bindingKey: `padding${name}`,
    label,
    testId: `bind-padding-${side}`,
    name: `autoLayout.side.${side}`,
  };
});
const FONT_SIZE_VARIABLE: BoundField = {
  bindingKey: 'fontSize',
  label: 'fontSize.variable',
  testId: 'bind-font-size',
  name: 'styles.size',
};
const VISIBLE_VARIABLE: BoundField = {
  bindingKey: 'visible',
  label: 'layer.visibleVariable',
  testId: 'bind-visible',
  name: 'field.visible',
};

function TransformSection({
  document,
  selection,
  keymap,
  nodes,
  target,
  run,
  binder,
  laidOut = false,
  boxOnly = false,
}: {
  document: DocumentV8;
  selection: readonly string[];
  keymap: readonly KeyBinding[];
  nodes: readonly NodeV8[];
  target: TransformTarget | null;
  run: Run;
  binder: Binder;
  /** V-34 section 6: a selected node is placed by auto layout, so X and Y are read-only. */
  laidOut?: boolean;
  /** V174-P3: only X, Y, W and H, for a selection with a section. */
  boxOnly?: boolean;
}) {
  // V-25 slice 9: X and Y, W and H, then the rotation, in a two-column grid (Figma), each with a
  // short visible label; values are the selection box's, editable for several nodes too.
  // V53-U2: the note lasts until the selection changes, cleared during render as in AlignSection.
  const t = useMessages();
  const messages = useMessageTable();
  const key = JSON.stringify(selection);
  const [note, setNote] = useState({ selection: key, shown: false });
  if (note.selection !== key) setNote({ selection: key, shown: false });
  const clip = boxOnly ? null : clipSection(nodes);
  const sized = nodes.every(takesSizeVariable);
  const ratio = aspectLockButton(nodes);
  const ratioLabel = t(ratio.pressed ? 'transform.unlockRatio' : 'transform.lockRatio');
  return (
    <Section legend={t('panel.transform')}>
      <div data-testid="transform-grid" style={GRID_STYLE}>
        {TRANSFORM_FIELDS.filter(({ key }) => !boxOnly || key !== 'rotation').map(({ key }) => {
          const label = t(`transform.${key}`);
          const field = (
            <label
              style={{ ...GRID_CELL, flex: 1 }}
              title={key === 'rotation' ? t('transform.rotationTitle') : label}
            >
              <span aria-hidden="true" style={{ width: 12, opacity: 0.6, textAlign: 'center' }}>
                {TRANSFORM_PREFIX[key]}
              </span>
              <TextField
                identity={fieldIdentity(nodes)}
                label={label}
                number={key === 'width' || key === 'height' ? NUMBERS.size : NUMBERS.any}
                value={target === null ? null : targetText(target, key)}
                disabled={
                  target === null ||
                  !targetEditable(target, key) ||
                  (laidOut && (key === 'x' || key === 'y'))
                }
                inputStyle={GRID_INPUT}
                commit={(text) => {
                  const value = parseTransform(key, text);
                  const command =
                    value === null || target === null ? null : targetCommand(target, key, value);
                  return command !== null && run(command);
                }}
              />
            </label>
          );
          const variable = sized ? SIZE_VARIABLES[key] : undefined;
          return (
            <Fragment key={key}>
              <div style={GRID_CELL}>
                {field}
                {variable !== undefined && (
                  <VariableButton field={variable} binder={binder} nodes={nodes} />
                )}
              </div>
              {key === 'height' && sized && (
                <VariableChips
                  fields={[SIZE_VARIABLES.width!, SIZE_VARIABLES.height!]}
                  binder={binder}
                  nodes={nodes}
                />
              )}
            </Fragment>
          );
        })}
        {!boxOnly && (
          <div data-testid="flip-buttons" style={{ display: 'flex', gap: 2 }}>
            <button
              type="button"
              data-testid="aspect-lock"
              aria-pressed={ratio.pressed}
              aria-label={ratioLabel}
              title={ratioLabel}
              style={FLIP_BUTTON}
              onClick={() => void run(ratio.command)}
            >
              <Icon name={ratio.pressed ? 'lock' : 'unlock'} />
            </button>
            {flipActions(selection, keymap, messages).map(({ id, label, shortcut, command }) => (
              <button
                key={id}
                type="button"
                data-testid={id}
                aria-label={label}
                title={withShortcut(label, shortcut)}
                style={FLIP_BUTTON}
                onClick={() => {
                  const shown = run(command) && keepsDirection(document, selection);
                  setNote({ selection: key, shown });
                }}
              >
                <Icon name={id} />
              </button>
            ))}
          </div>
        )}
      </div>
      {clip !== null && (
        <label style={{ display: 'block', marginTop: 6 }}>
          <input
            type="checkbox"
            aria-label={t('transform.clip')}
            data-testid="clip-content"
            data-mixed={clip.clips.state === 'one' ? undefined : 'true'}
            ref={(input) => {
              if (input !== null) input.indeterminate = clip.clips.state === 'mixed';
            }}
            checked={clip.clips.state === 'one' && clip.clips.value}
            onChange={() => void run(clipCommand(clip))}
          />{' '}
          {t('transform.clip')}
        </label>
      )}
      {note.shown && (
        <p data-testid="flip-note" role="status" style={{ margin: '6px 0 0', opacity: 0.7 }}>
          {t('transform.flipNote')}
        </p>
      )}
    </Section>
  );
}

/** The first line of the section "Layer" (V146-O2). */
function NameRow({ nodes, run, binder }: { nodes: readonly NodeV8[]; run: Run; binder: Binder }) {
  const t = useMessages();
  const only = nodes.length === 1 ? nodes[0]! : null;
  const name = commonOf(nodes, (node) => node.name);
  const visible = commonOf(nodes, (node) => node.visible);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = visible.state === 'mixed';
  }, [visible.state]);
  return (
    <>
      <Row beside>
        <TextField
          identity={fieldIdentity(nodes)}
          label={t('field.name')}
          caption={t('field.name')}
          beside
          value={name.state === 'one' ? name.value : null}
          disabled={only === null}
          commit={(text) => only !== null && run(nameCommand(only, text))}
        />
        <label>
          <input
            ref={box}
            type="checkbox"
            aria-label={t('field.visibleTitle')}
            checked={visible.state === 'one' && visible.value}
            disabled={only === null}
            onChange={() => {
              if (only !== null) {
                void run(visibleCommand(only));
              }
            }}
          />{' '}
          {t('field.visible')}
        </label>
        <VariableButton field={VISIBLE_VARIABLE} binder={binder} nodes={nodes} />
      </Row>
      <VariableChips fields={[VISIBLE_VARIABLE]} binder={binder} nodes={nodes} />
    </>
  );
}

/**
 * V138-B-U1: the variable mode of the selected frames, components and instances. A mode's ID follows
 * a `:`, so none is taken for "Auto" or "Mixed".
 */
function VariableModeSection({ row, run }: { row: VariableModeRow; run: Run }) {
  const t = useMessages();
  const mixed = row.value.state === 'mixed';
  return (
    <Section legend={t('panel.mode')}>
      <Row end>
        <Captioned caption={t('mode.variable')}>
          <select
            style={MENU_STYLE}
            aria-label={t('mode.variable')}
            data-testid="variable-mode"
            data-mixed={mixed ? 'true' : undefined}
            value={
              row.value.state === 'mixed'
                ? 'mixed'
                : row.value.mode === null
                  ? 'auto'
                  : `:${row.value.mode}`
            }
            onChange={(event) => {
              const { value } = event.currentTarget;
              void run(variableModeCommand(row, value === 'auto' ? null : value.slice(1)));
            }}
          >
            {mixed && (
              <option value="mixed" disabled>
                {t('field.mixedTitle')}
              </option>
            )}
            <option value="auto">{row.auto}</option>
            {row.modes.map((mode) => (
              <option key={mode.id} value={`:${mode.id}`}>
                {mode.name}
              </option>
            ))}
          </select>
        </Captioned>
      </Row>
    </Section>
  );
}

/** The kinds at the ends of a line or of an open path (V168-P1). */
function LineSection({ nodes, run }: { nodes: readonly NodeV8[]; run: Run }) {
  const t = useMessages();
  const messages = useMessageTable();
  const layers = endLayers(nodes);
  const only = nodes.length === 1 ? layers[0] : undefined;
  const lines = layers.every(({ type }) => type === 'line');
  return (
    <Section legend={t(lines ? 'panel.line' : 'panel.ends')}>
      <Row end>
        {(['startArrow', 'endArrow'] as const).map((key) => (
          <Choice
            key={key}
            label={t(`line.${key}`)}
            caption={t(`line.${key}`)}
            names={optionNames(messages, 'line.arrow', ARROWS)}
            width="content"
            value={choiceOf(commonOf(layers, (layer) => endKind(layer, key)))}
            options={ARROWS}
            disabled={only === undefined}
            onChange={(arrow) => {
              if (only !== undefined) {
                void run(arrowCommand(only, key, arrow));
              }
            }}
          />
        ))}
      </Row>
      <Row>
        <button
          type="button"
          data-testid="line-swap-ends"
          disabled={only === undefined || endKind(only, 'startArrow') === endKind(only, 'endArrow')}
          onClick={() => {
            if (only !== undefined) void run(swapEndsCommand(only));
          }}
        >
          {t('line.swapEnds')}
        </button>
      </Row>
    </Section>
  );
}

function ConstraintSection({
  nodes,
  editable,
  run,
}: {
  /** The selected nodes whose constraints take effect. */
  nodes: readonly NodeV8[];
  /** One node is selected, and it is this node. */
  editable: boolean;
  run: Run;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const only = editable ? nodes[0] : undefined;
  return (
    <Section legend={t('panel.constraints')}>
      <Row end>
        {(['horizontal', 'vertical'] as const satisfies readonly (keyof Constraints)[]).map(
          (axis) => (
            <Choice
              key={axis}
              label={t(`constraint.${axis}Of`)}
              caption={t(`constraint.${axis}`)}
              names={optionNames(messages, `constraint.${axis}`, CONSTRAINTS)}
              value={choiceOf(commonOf(nodes, (node) => node.constraints[axis]))}
              options={CONSTRAINTS}
              disabled={only === undefined}
              onChange={(value) => {
                if (only !== undefined) void run(constraintsCommand(only, axis, value));
              }}
            />
          ),
        )}
      </Row>
    </Section>
  );
}

/** A toggle of the text; a press keeps the canvas's focus and text selection (V49-U1). */
function TextToggle({
  name,
  label,
  value,
  onClick,
  onLeaveTextEdit,
  style,
  children,
}: {
  name: string;
  label: string;
  value: Common<boolean>;
  onClick: () => void;
  onLeaveTextEdit: () => void;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={value.state === 'one' ? value.value : 'mixed'}
      data-testid={`text-${name}`}
      {...textEditButton(onLeaveTextEdit)}
      onClick={onClick}
      style={{ width: 28, ...style }}
    >
      {children}
    </button>
  );
}

const TEXT_FLAG_STYLES: Readonly<Record<TextStyleKey, CSSProperties>> = {
  bold: { fontWeight: 700 },
  italic: { fontWeight: 400, fontStyle: 'italic' },
  underline: { fontWeight: 400, textDecoration: 'underline' },
  strikethrough: { fontWeight: 400, textDecoration: 'line-through' },
};

/**
 * V49-U1, V70-U1, V112-U1: Bold, Italic, Underline and Strikethrough, then the two lists. `children`
 * stand after them.
 */
function TextStyleButtons({
  document,
  texts,
  textEdit,
  execute,
  onLeaveTextEdit,
  children,
}: {
  document: DocumentV8;
  texts: readonly TextNodeV8[];
  textEdit: TextEditState | null;
  execute: (command: Command) => unknown;
  onLeaveTextEdit: () => void;
  children?: ReactNode;
}) {
  const t = useMessages();
  const style = textRunStyle(texts, textEdit);
  // V70-E5: the toggle leaves locked texts alone.
  const free = texts.filter((node) => !lockedInTree(document, node.id));
  return (
    <div role="group" aria-label={t('textPanel.formatting')} style={{ display: 'flex', gap: 4 }}>
      {TEXT_FLAG_LETTERS.map(([key, letter]) => (
        <TextToggle
          key={key}
          name={key}
          label={t(`text.${key}`)}
          value={style[key]}
          onClick={() => void execute({ type: 'toggleTextStyle', key })}
          onLeaveTextEdit={onLeaveTextEdit}
          style={TEXT_FLAG_STYLES[key]}
        >
          {letter}
        </TextToggle>
      ))}
      <TextToggle
        name="bullet-list"
        label={t('text.bulletList')}
        value={textListState(free, textEdit)}
        onClick={() => void execute({ type: 'toggleTextList', list: 'bullet' })}
        onLeaveTextEdit={onLeaveTextEdit}
      >
        <Icon name="bullet-list" />
      </TextToggle>
      <TextToggle
        name="numbered-list"
        label={t('text.numberedList')}
        value={textListState(free, textEdit, 'number')}
        onClick={() => void execute({ type: 'toggleTextList', list: 'number' })}
        onLeaveTextEdit={onLeaveTextEdit}
      >
        <Icon name="numbered-list" />
      </TextToggle>
      {children}
    </div>
  );
}

const LINK_BUTTON_OFF = { opacity: 0.4, cursor: 'default', background: 'none' } as const;

/** V161-K9: shows and hides the Link row, or puts the focus in its field. */
function LinkButton({
  shown,
  disabled,
  onClick,
  onLeaveTextEdit,
}: {
  /** Whether the Link row shows. */
  shown: boolean;
  disabled: boolean;
  onClick: () => void;
  onLeaveTextEdit: () => void;
}) {
  const t = useMessages();
  return (
    <button
      type="button"
      aria-label={t('link.button')}
      title={t('link.button')}
      aria-expanded={shown}
      data-testid="text-link-button"
      {...textEditButton(onLeaveTextEdit)}
      // Not `disabled`: a press on such a button would take the focus from a text being edited.
      aria-disabled={disabled ? true : undefined}
      onClick={() => {
        if (!disabled) onClick();
      }}
      style={{ width: 28, ...(disabled ? LINK_BUTTON_OFF : {}) }}
    >
      <Icon name="link" />
    </button>
  );
}

/**
 * V161-K6: the web or email address of the characters the run fields work on, and a link that opens
 * it in a new tab.
 */
function LinkRow({
  link,
  identity,
  disabled,
  commit,
  onLeaveTextEdit,
}: {
  link: Common<string>;
  identity: string;
  disabled: boolean;
  /** Writes an address, or null to remove the link. */
  commit: (link: string | null) => boolean;
  onLeaveTextEdit: () => void;
}) {
  const t = useMessages();
  const value = choiceOf(link);
  return (
    <Row end>
      <TextField
        identity={identity}
        label={t('link.field')}
        caption={t('link.field')}
        testId="text-link"
        value={value}
        {...(value === null ? {} : { none: 'https://' })}
        disabled={disabled}
        onLeaveTextEdit={onLeaveTextEdit}
        commit={(text) => {
          const next = text.trim() === '' ? '' : typedLink(text);
          if (next === null) return false;
          return next === value || commit(next === '' ? null : next);
        }}
        refusal={(text) =>
          text.trim() === '' || typedLink(text) !== null ? null : t('link.refusal')
        }
      />
      {value !== null && value !== '' && (
        <a
          href={value}
          target="_blank"
          rel="noopener noreferrer"
          title={t('link.openTitle')}
          data-testid="text-link-open"
          {...textEditButton(onLeaveTextEdit)}
        >
          {t('link.open')}
        </a>
      )}
    </Row>
  );
}

/** V85-U1: the types of a text's paint. */
const TEXT_PAINT_KINDS: readonly PaintKind[] = ['solid', ...GRADIENT_KINDS];

function TextSection({
  texts,
  editable,
  textEdit,
  run,
  exitTextEdit,
  document,
  binder,
}: {
  document: DocumentV8;
  /** What the menus of styles and variables list (V-39 U2). */
  binder: Binder;
  texts: readonly TextNodeV8[];
  /** One node is selected, and it is this text node. */
  editable: boolean;
  textEdit: TextEditState | null;
  run: Run;
  /** Ends text edit mode when focus leaves a run field for outside the canvas (M8-R4). */
  exitTextEdit: () => void;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const only = editable ? texts[0]! : null;
  // The run fields edit the text edit selection, the whole text without one, and are disabled
  // for a collapsed caret, where they show the caret's run (M8-Q9 (a)).
  // In gradient edit mode on a range of the text they edit that range (V91-U2).
  const graded = useEditorSelector((snapshot) => snapshot.gradientEdit);
  const runSelection =
    graded !== null && graded.id === only?.id && graded.paint.kind === 'text'
      ? { id: graded.id, anchor: graded.paint.start, focus: graded.paint.end }
      : textEdit;
  const range = only === null ? null : textRange(only, runSelection);
  const runStyle = textRunStyle(texts, runSelection);
  const { family, size, color, paints, weight } = runStyle;
  const spacing = letterSpacingScope(texts, runSelection);
  const lineHeight = lineHeightScope(texts);
  // V85-U1: the runs' common paint kind, null when mixed.
  const paintType = choiceOf(commonOf(paints, paintKind));
  const lead = leadGradient(paints);
  const runsDisabled = only === null || range === null;
  const truncate = commonOf(texts, (node) => node.truncate === true);
  // V161-K9: the Link row shows for a link, and when its button opened it, until the selection changes.
  const owner = useContext(FieldOwner);
  const [linkOpenedFor, setLinkOpenedFor] = useState<string | null>(null);
  if (linkOpenedFor !== null && linkOpenedFor !== owner) setLinkOpenedFor(null);
  const linked = choiceOf(runStyle.link) !== '';
  const linkShown = linked || linkOpenedFor === owner;
  const linkDisabled = runsDisabled || textLength(only) === 0 || lockedInTree(document, only.id);
  const linkRow = useRef<HTMLDivElement>(null);
  const linkWantsFocus = useRef(false);
  const focusLink = () => linkRow.current?.querySelector('input')?.focus();
  useLayoutEffect(() => {
    if (!linkWantsFocus.current) return;
    linkWantsFocus.current = false;
    focusLink();
  }, [linkShown]);
  const pressLinkButton = () => {
    if (linked) focusLink();
    else if (linkShown) setLinkOpenedFor(null);
    else {
      linkWantsFocus.current = true;
      setLinkOpenedFor(owner);
    }
  };
  // For a caret the toggle shows disabled, as the other gradient controls do.
  const gradientEdit =
    only === null
      ? undefined
      : range === null
        ? { active: false, toggle: () => undefined }
        : gradientToggle(
            gradientEditTarget(document, only, { kind: 'text', ...range }),
            graded,
            run,
          );
  // The run fields' draft also resets when the text edit selection moves, since a canvas press
  // that commits a typed value can leave the caret on a run showing the old value (M8-R4).
  const runIdentity = `${fieldIdentity(texts)} ${runSelection?.anchor ?? ''}-${runSelection?.focus ?? ''}`;
  const setStyle = (style: Parameters<typeof textStyleCommand>[2]) =>
    only !== null && range !== null && run(textStyleCommand(only, range, style));
  // V-25 slice 5: the hex field and the colour picker write the run colour with
  // the shown colour's alpha (opaque when colour or alpha differ), one `setTextStyle` each.
  const colorValue = choiceOf(runStyle.hex);
  // V-39 U2: the text colour row's binding; bound to one style or variable, the chip replaces
  // the hex field.
  const colorBinding = wellBinding(binder, texts, 'text');
  const colorBound = colorBinding.bound !== null;
  const setColor = (hex: string) => {
    const value = runColor(hex, color);
    return value !== null && setStyle({ color: value });
  };
  // The picker commits to the range it was opened on (review r1): Chrome queues its `change`
  // after the click that closes the popup, which may first end edit mode or move the caret.
  const picked = useRef<Parameters<typeof pickedColorCommand>[0] | null>(null);
  const openPicker = () => {
    picked.current =
      only !== null && range !== null ? { id: only.id, ...range, shown: color } : null;
  };
  const paintName = t('paint.name.text');
  return (
    <Section legend={t('textPanel.title')}>
      {/* V81-U1: the text style the whole of each selected text follows. */}
      <Row>
        <span aria-hidden="true" style={{ fontSize: 11, opacity: 0.7 }}>
          {t('textPanel.style')}
        </span>
        <RowBinding
          binder={binder}
          nodes={texts}
          bindingKey="textStyle"
          label={t('textPanel.style')}
          testId="text-style"
          {...textStyleActions(binder.tables, texts, messages)}
        />
        {/* V147-U1: the variable that gives the words, on the same line while both fit it. */}
        <span style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
          <span aria-hidden="true" style={{ fontSize: 11, opacity: 0.7, whiteSpace: 'nowrap' }}>
            {t('textPanel.variable')}
          </span>
          <RowBinding
            binder={binder}
            nodes={texts}
            bindingKey="characters"
            label={t('textPanel.variable')}
            testId="bind-characters"
            buttonTestId="bind-characters"
          />
        </span>
      </Row>
      {/* V146-R6: one line, of uneven widths, while the chosen options fit it. */}
      <Row end>
        <Choice
          label={t('textPanel.sizingName')}
          caption={t('textPanel.sizing')}
          width="content"
          names={optionNames(messages, 'textPanel.sizing', TEXT_SIZINGS)}
          value={choiceOf(commonOf(texts, (node) => node.sizing))}
          options={TEXT_SIZINGS}
          disabled={only === null}
          onChange={(sizing) => {
            if (only !== null) void run(textPropsCommand(only, { sizing }));
          }}
        />
        <Choice
          label={t('textPanel.alignName')}
          caption={t('textPanel.align')}
          width="content"
          names={optionNames(messages, 'textPanel.align', TEXT_ALIGNS)}
          value={choiceOf(commonOf(texts, (node) => node.align))}
          options={TEXT_ALIGNS}
          disabled={only === null}
          onChange={(align) => {
            if (only !== null) void run(textPropsCommand(only, { align }));
          }}
        />
        <Choice
          label={t('textPanel.verticalName')}
          caption={t('textPanel.vertical')}
          width="content"
          names={optionNames(messages, 'textPanel.vertical', TEXT_VERTICAL_ALIGNS)}
          value={choiceOf(commonOf(texts, (node) => node.verticalAlign ?? 'top'))}
          options={TEXT_VERTICAL_ALIGNS}
          // V70-U2: it has an effect in a box of a fixed size only.
          disabled={only?.sizing !== 'fixed'}
          onChange={(verticalAlign) => {
            if (only !== null) void run(textPropsCommand(only, { verticalAlign }));
          }}
        />
      </Row>
      <Row end>
        <LetterSpacingField
          label={t('spacing.letterSpacing')}
          identity={spacing.range === null ? fieldIdentity(texts) : runIdentity}
          stored={choiceOf(spacing.value)}
          size={choiceOf(spacing.size)}
          width={NARROW_FIELD}
          disabled={only === null}
          // V161-R6: the selected characters, else the whole text, whose parts then follow it. For
          // the whole text it is a field of the layer: focus on it ends text edit mode.
          {...(spacing.range === null ? {} : { onLeaveTextEdit: exitTextEdit })}
          commit={(letterSpacing) =>
            only !== null &&
            run(
              spacing.range === null
                ? textPropsCommand(only, { letterSpacing })
                : textStyleCommand(only, spacing.range, { letterSpacing }),
            )
          }
        />
        <LineHeightField
          label={t('spacing.lineHeight')}
          identity={fieldIdentity(texts)}
          stored={choiceOf(lineHeight.value)}
          unit={lineHeight.unit}
          size={lineHeight.size}
          width={NARROW_FIELD}
          disabled={only === null}
          commit={(patch) => only !== null && run(textPropsCommand(only, patch))}
        />
        {/* V115-U2: the space between paragraphs, in page units. */}
        <TextField
          identity={fieldIdentity(texts)}
          label={t('textPanel.paragraphName')}
          number={NUMBERS.paragraphSpacing}
          caption={t('textPanel.paragraph')}
          width={NARROW_FIELD}
          value={commonText(commonOf(texts, (node) => node.paragraphSpacing ?? 0))}
          disabled={only === null}
          commit={(text) => {
            const paragraphSpacing = parseNumber(text, ...PARAGRAPH_SPACING_RANGE);
            if (paragraphSpacing === null || only === null) return false;
            return run(textPropsCommand(only, { paragraphSpacing }));
          }}
        />
      </Row>
      {/* V115-U3: the drawn text cut with an ellipsis, by the box or a number of lines. */}
      <Row>
        <label>
          <input
            type="checkbox"
            aria-label={t('textPanel.truncateName')}
            data-testid="text-truncate"
            data-mixed={truncate.state === 'one' ? undefined : 'true'}
            ref={(input) => {
              if (input !== null) input.indeterminate = truncate.state === 'mixed';
            }}
            checked={truncate.state === 'one' && truncate.value}
            disabled={only === null}
            onChange={(event) =>
              only !== null &&
              void run(textPropsCommand(only, { truncate: event.currentTarget.checked }))
            }
          />{' '}
          {t('textPanel.truncate')}
        </label>
        <TextField
          identity={fieldIdentity(texts)}
          label={t('textPanel.maxLines')}
          number={NUMBERS.maxLines}
          caption={t('textPanel.maxLines')}
          value={maxLinesText(texts)}
          disabled={only === null || only.truncate !== true}
          commit={(text) => {
            if (only === null) return false;
            if (text.trim() === '') return run(textPropsCommand(only, { maxLines: null }));
            const maxLines = parseNumber(text, ...MAX_LINES_RANGE);
            if (maxLines === null || !Number.isInteger(maxLines)) return false;
            return run(textPropsCommand(only, { maxLines }));
          }}
        />
      </Row>
      <Row>
        <TextStyleButtons
          document={document}
          texts={texts}
          textEdit={textEdit}
          execute={run}
          onLeaveTextEdit={exitTextEdit}
        >
          <LinkButton
            shown={linkShown}
            disabled={linkDisabled}
            onClick={pressLinkButton}
            onLeaveTextEdit={exitTextEdit}
          />
        </TextStyleButtons>
      </Row>
      {linkShown && (
        <div ref={linkRow}>
          <LinkRow
            link={runStyle.link}
            identity={runIdentity}
            disabled={linkDisabled}
            commit={(link) => {
              const ok = setStyle({
                link,
                // A first link brings an underline; removing a link leaves it.
                ...(link !== null && !linked ? { underline: true } : {}),
              });
              // The field keeps the focus when its link goes.
              if (ok && link === null) setLinkOpenedFor(owner);
              return ok;
            }}
            onLeaveTextEdit={exitTextEdit}
          />
        </div>
      )}
      <Row end>
        <FontField
          identity={runIdentity}
          label={t('textPanel.fontFamily')}
          caption={t('styles.family')}
          value={family.state === 'one' ? family.value : null}
          disabled={runsDisabled}
          document={document}
          onLeaveTextEdit={exitTextEdit}
          commit={(value) => setStyle({ family: value })}
        />
        <TextField
          identity={runIdentity}
          label={t('textPanel.fontSize')}
          number={NUMBERS.fontSize}
          caption={t('styles.size')}
          value={commonText(size)}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          commit={(text) => {
            const value = parseFontSize(text);
            return value !== null && setStyle({ size: value });
          }}
        />
        <VariableButton
          field={FONT_SIZE_VARIABLE}
          binder={binder}
          nodes={texts}
          onLeaveTextEdit={exitTextEdit}
        />
      </Row>
      <VariableChips fields={[FONT_SIZE_VARIABLE]} binder={binder} nodes={texts} />
      <Row end>
        <Choice
          label={t('textPanel.fontWeight')}
          caption={t('styles.weight')}
          value={weight.state === 'one' ? (`${weight.value}` as const) : null}
          options={TEXT_WEIGHTS}
          names={TEXT_WEIGHT_NAMES}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          onChange={(value) => void setStyle({ weight: Number(value) as TextWeight })}
        />
        {/* V115-U1: how the covered runs' characters are shown. */}
        <Choice
          label={t('textPanel.caseName')}
          caption={t('textPanel.case')}
          value={choiceOf(runStyle.case)}
          options={TEXT_CASE_OPTIONS}
          names={optionNames(messages, 'textPanel.case', TEXT_CASE_OPTIONS)}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          onChange={(value) => void setStyle({ case: value })}
        />
        <Choice
          label={t('paint.typeOf', { name: paintName })}
          caption={t('field.type')}
          names={paintKindNames(messages)}
          value={paintType}
          options={TEXT_PAINT_KINDS}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          onChange={(kind) => {
            const paint = paintForKind(kind, paints[0] ?? null);
            if (paint !== null) void setStyle({ color: paint });
          }}
        />
        <RowBinding
          binder={binder}
          nodes={texts}
          bindingKey="text"
          label={t('textPanel.colourStyle')}
          testId="text-colour"
          paint={color.state === 'one' ? color.value : null}
          onLeaveTextEdit={exitTextEdit}
        />
      </Row>
      {paintType === 'solid' && (
        <Row end>
          {!colorBound && (
            <TextField
              identity={runIdentity}
              label={t('paint.colourOf', { name: paintName })}
              caption={t('field.colour')}
              value={colorValue}
              disabled={runsDisabled}
              onLeaveTextEdit={exitTextEdit}
              commit={setColor}
            />
          )}
          <ColorWell
            label={t('paint.pickerOf', { name: paintName })}
            name={t('paint.colourOf', { name: paintName })}
            testId="text-colour-picker"
            target={runIdentity}
            value={colorValue}
            disabled={runsDisabled}
            textEdit={{ onLeave: exitTextEdit }}
            onOpen={openPicker}
            command={(hex) =>
              picked.current === null ? null : pickedColorCommand(picked.current, hex)
            }
            run={run}
            binding={{
              ...colorBinding,
              // A binding is for the whole text, so the text edit ends first, as for the row's menu.
              bind: (ref) => {
                exitTextEdit();
                colorBinding.bind(ref);
              },
            }}
            screenPick={false}
          />
        </Row>
      )}
      {lead !== null && paintType === lead.kind && !colorBound && (
        <GradientControls
          owner={{ kind: 'text' }}
          lead={lead}
          paints={paints}
          identity={runIdentity}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          place={runIdentity}
          command={(paint) =>
            only === null || range === null ? null : textStyleCommand(only, range, { color: paint })
          }
          run={(command) => command !== null && run(command)}
          edit={gradientEdit}
        />
      )}
    </Section>
  );
}

function ActionButton({ action, onRun }: { action: PropertyAction; onRun: () => void }) {
  return (
    <button type="button" disabled={action.disabled === true} onClick={onRun}>
      {action.label}
    </button>
  );
}

function SymbolSection({
  document,
  selection,
  runAction,
}: {
  document: DocumentV8;
  selection: readonly string[];
  runAction: (action: Omit<PropertyAction, 'label'>) => void;
}) {
  const activePage = useActivePage();
  const components = useMemo(() => componentRows(document, activePage), [document, activePage]);
  const labels = useMemo(
    () => Object.fromEntries(components.map((row) => [row.id, row.label])),
    [components],
  );
  const t = useMessages();
  const messages = useMessageTable();
  const section = symbolSection(document, selection, messages);
  if (section === null) return null;
  const resetAll = resetAllAction(selection[0]!, messages);
  if (section.kind === 'source') {
    return (
      <Section legend={t('panel.mainComponent')}>
        <Row>
          <ActionButton action={section.create} onRun={() => runAction(section.create)} />
        </Row>
      </Section>
    );
  }
  const instance = selection[0]!;
  return (
    <Section legend={t('panel.instance')}>
      {/* V101-S1: the instance's component; another one swaps it. */}
      <Row>
        <Choice
          label={t('instance.component')}
          caption={t('panel.component')}
          value={componentOfInstance(document, instance)}
          options={components.map((row) => row.id)}
          names={labels}
          format={(id) => labels[id] ?? id}
          onChange={(symbol) =>
            runAction({
              command: swapInstanceCommand(instance, symbol),
              selectResult: false,
            })
          }
        />
      </Row>
      <Row>
        <ActionButton action={section.detach} onRun={() => runAction(section.detach)} />
        <ActionButton action={resetAll} onRun={() => runAction(resetAll)} />
      </Row>
      {section.resets.map((reset) => (
        <div key={reset.node} role="group" aria-label={reset.name} style={ROW_STYLE}>
          <span>{reset.name}</span>
          <ActionButton action={reset} onRun={() => runAction(reset)} />
        </div>
      ))}
    </Section>
  );
}

/**
 * E41-U7 (E41 contract, section 6) and V-36 (section 6): add each kind the host projects to each
 * selected node, and per effect index a visible toggle, a kind select within the row's family,
 * colour, X, Y, blur and remove, "mixed" where the selected nodes differ. A mask source's
 * effects do not render (section 3): the section shows them disabled with a note. V88-U1: the
 * `Effect style` row comes first.
 */
function EffectsSection({
  document,
  nodes,
  through,
  run,
  binder = null,
  legend,
}: {
  document: DocumentV8;
  nodes: readonly NodeV8[];
  /** What `run` gets of a command of the rows; null refuses it. Without it, the command. */
  through?: (command: Command) => Command | null;
  run: Run;
  /** V88-U1: for the `Effect style` row; null for a layer of an instance, which takes no style. */
  binder?: Binder | null;
  /** V-37: "Layer effects" for the focused layer of an instance. */
  legend?: string;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const masked = nodes.some((node) => isMaskSource(document, node));
  const rows = effectRows(nodes);
  // The kinds the host projects (V-36 contract, section 6).
  const offered = useEditorQuery({ type: 'effectKinds' });
  return (
    <Section legend={legend ?? t('panel.effects')}>
      {binder !== null && (
        <Row>
          <span aria-hidden="true" style={{ fontSize: 11, opacity: 0.7 }}>
            {t('effects.style')}
          </span>
          <RowBinding
            binder={binder}
            nodes={nodes}
            bindingKey="effectStyle"
            label={t('effects.style')}
            testId="effect-style"
            disabled={masked}
            {...effectStyleActions(binder.tables, nodes, messages)}
          />
        </Row>
      )}
      <EffectAddButtons
        nodes={nodes}
        offered={offered}
        disabled={masked}
        run={(command) => {
          const own = through === undefined ? command : through(command);
          return own !== null && run(own);
        }}
      />
      {masked && (
        <p data-testid="effects-mask-note" style={{ margin: '4px 0', opacity: 0.7 }}>
          {t('effects.maskNote')}
        </p>
      )}
      {rows.map((row) => (
        <Fragment key={row.index}>
          <EffectRowFields
            nodes={nodes}
            row={row}
            offered={offered}
            disabled={masked}
            through={through}
            run={run}
          />
          {/* V109-C3: a spread on a layer that does not show it. */}
          {spreadIgnored(document, nodes, row) && (
            <p
              data-testid={`effect-${row.index}-spread-note`}
              style={{ margin: '0 0 4px', opacity: 0.7 }}
            >
              {t('effects.spreadNote')}
            </p>
          )}
          {/* V-36 section 5.3: a nested background blur does not show. */}
          {backgroundBlurNested(document, nodes, row) && (
            <p
              data-testid={`effect-${row.index}-nested-note`}
              style={{ margin: '0 0 4px', opacity: 0.7 }}
            >
              {t('effects.nestedNote')}
            </p>
          )}
        </Fragment>
      ))}
    </Section>
  );
}

/** A pair of toggle buttons, one pressed per value (or none when mixed). */
function Toggle<T extends string>({
  label,
  value,
  options,
  run,
}: {
  label: string;
  value: Common<T>;
  options: readonly Readonly<{ value: T; text: string; testId: string }>[];
  run: (value: T) => void;
}) {
  return (
    <span role="group" aria-label={label} style={{ display: 'inline-flex', gap: 2 }}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          data-testid={option.testId}
          aria-pressed={value.state === 'one' && value.value === option.value}
          onClick={() => run(option.value)}
        >
          {option.text}
        </button>
      ))}
    </span>
  );
}

/** V169-P2: the buttons on the heading's line of "Auto layout". */
const LAYOUT_SWITCHES = [
  { key: 'strokesInLayout', testId: 'auto-layout-strokes', icon: 'strokes-in-layout' },
  { key: 'firstOnTop', testId: 'auto-layout-first-on-top', icon: 'first-on-top' },
] as const;

/**
 * V-34 section 6, V-78 section 5 (wrap and line gap): the "Auto layout" section for a selection
 * with frames or components (V125-C1): "+" when none has auto layout; otherwise direction, gap,
 * padding, main and cross alignment and "−", "mixed" where they differ. V169-P2: two buttons on the
 * heading's line. Each edit is one `setLayout`.
 */
function AutoLayoutSection({
  state,
  keymap,
  run,
  binder,
  execute,
}: {
  state: AutoLayoutState;
  keymap: readonly KeyBinding[];
  run: Run;
  binder: Binder;
  execute: (command: Command) => CommandResult;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const identity = fieldIdentity(state.holders);
  const frames = state.frames.map((node) => node.id);
  if (state.holders.length === 0) {
    const shortcut = shortcutFor(keymap, 'addAutoLayout');
    return (
      <Section legend={t('panel.autoLayout')}>
        <button
          type="button"
          data-testid="auto-layout-add"
          title={withShortcut(t('menu.addAutoLayout'), shortcut)}
          onClick={() => void runAddAutoLayout(execute, frames)}
        >
          {t('autoLayout.add')}
        </button>
      </Section>
    );
  }
  const removeShortcut = shortcutFor(keymap, 'removeAutoLayout');
  const aligns = optionNames(messages, 'autoLayout.align', [
    ...PRIMARY_ALIGNS,
    ...ROW_COUNTER_ALIGNS,
  ]);
  const select = <T extends string>(
    label: string,
    testId: string,
    value: Common<string>,
    options: readonly T[],
    names: Readonly<Record<T, string>>,
    patch: (value: T) => Partial<AutoLayout>,
  ) => (
    <Captioned caption={label}>
      <select
        style={MENU_STYLE}
        aria-label={label}
        data-testid={testId}
        data-mixed={value.state === 'one' ? undefined : 'true'}
        value={value.state === 'one' ? value.value : ''}
        onChange={(event) =>
          void run(layoutPatchCommand(state, patch(event.currentTarget.value as T)))
        }
      >
        {value.state !== 'one' && (
          <option value="" disabled>
            {t('field.mixed')}
          </option>
        )}
        {options.map((option) => (
          <option key={option} value={option}>
            {names[option]}
          </option>
        ))}
      </select>
    </Captioned>
  );
  return (
    <Section legend={t('panel.autoLayout')}>
      <HeadingLine testId="auto-layout-heading">
        {LAYOUT_SWITCHES.map(({ key, testId, icon }) => {
          const label = t(`autoLayout.${key}`);
          const value = state[key];
          return (
            <button
              key={key}
              type="button"
              data-testid={testId}
              aria-label={label}
              title={label}
              aria-pressed={value.state === 'one' ? value.value : 'mixed'}
              style={{ ...FLIP_BUTTON, height: 22 }}
              onClick={() => void run(layoutSwitchCommand(state, key))}
            >
              <Icon name={icon} />
            </button>
          );
        })}
      </HeadingLine>
      <Row>
        <Toggle
          label={t('autoLayout.direction')}
          value={state.direction}
          options={[
            { value: 'horizontal', text: '→', testId: 'auto-layout-horizontal' },
            { value: 'vertical', text: '↓', testId: 'auto-layout-vertical' },
          ]}
          run={(direction) => void run(layoutPatchCommand(state, { direction }))}
        />
        <label style={{ ...GRID_CELL, flex: 1 }}>
          {/* One line, as a caption: a Korean word can break between any two syllables. */}
          <span aria-hidden="true" style={{ opacity: 0.6, whiteSpace: 'nowrap' }}>
            {t('autoLayout.gap')}
          </span>
          <TextField
            identity={identity}
            label={t('autoLayout.gap')}
            number={NUMBERS.gap}
            value={commonText(state.gap)}
            inputStyle={GRID_INPUT}
            commit={(text) => {
              const command = gapCommand(state, text);
              return command !== null && run(command);
            }}
          />
        </label>
        <VariableButton field={GAP_VARIABLE} binder={binder} nodes={state.holders} />
        <button
          type="button"
          data-testid="auto-layout-remove"
          aria-label={t('menu.removeAutoLayout')}
          title={withShortcut(t('menu.removeAutoLayout'), removeShortcut)}
          onClick={() =>
            void run({ type: 'removeAutoLayout', ids: state.holders.map((node) => node.id) })
          }
        >
          −
        </button>
      </Row>
      <VariableChips fields={[GAP_VARIABLE]} binder={binder} nodes={state.holders} />
      {state.wrap !== null && (
        <Row>
          <label>
            <input
              type="checkbox"
              aria-label={t('autoLayout.wrap')}
              data-testid="auto-layout-wrap"
              data-mixed={state.wrap.state === 'one' ? undefined : 'true'}
              ref={(input) => {
                if (input !== null) input.indeterminate = state.wrap?.state === 'mixed';
              }}
              checked={state.wrap.state === 'one' && state.wrap.value}
              onChange={(event) =>
                void run(layoutPatchCommand(state, { wrap: event.currentTarget.checked }))
              }
            />{' '}
            {t('autoLayout.wrap')}
          </label>
          {state.lineGap !== null && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <span aria-hidden="true" style={{ opacity: 0.6 }}>
                {t('autoLayout.lineGap')}
              </span>
              <TextField
                identity={identity}
                label={t('autoLayout.lineGap')}
                number={NUMBERS.gap}
                value={commonText(state.lineGap)}
                commit={(text) => {
                  const command = lineGapCommand(state, text);
                  return command !== null && run(command);
                }}
              />
            </label>
          )}
        </Row>
      )}
      <div data-testid="padding-grid" style={{ ...GRID_STYLE, margin: '4px 0' }}>
        {PADDING_SIDES.map((side, index) => (
          <Fragment key={side}>
            <div style={GRID_CELL}>
              <label style={{ ...GRID_CELL, flex: 1 }}>
                {/* No `width`, which would let the row cut a sign wider than a Latin letter. */}
                <span
                  aria-hidden="true"
                  style={{ flexBasis: 12, opacity: 0.6, textAlign: 'center' }}
                >
                  {t(`autoLayout.side.${side}`)}
                </span>
                <TextField
                  identity={identity}
                  label={t(`autoLayout.padding.${side}`)}
                  number={NUMBERS.padding}
                  inputStyle={GRID_INPUT}
                  value={commonText(state.padding[index]!)}
                  commit={(text) => {
                    const command = paddingCommand(state, index, text);
                    return command !== null && run(command);
                  }}
                />
              </label>
              <VariableButton
                field={PADDING_VARIABLES[index]!}
                binder={binder}
                nodes={state.holders}
              />
            </div>
            {index % 2 === 1 && (
              <VariableChips
                fields={PADDING_VARIABLES.slice(index - 1, index + 1)}
                binder={binder}
                nodes={state.holders}
              />
            )}
          </Fragment>
        ))}
      </div>
      <Row>
        {select(
          t('autoLayout.mainAlign'),
          'auto-layout-primary',
          state.primaryAlign,
          PRIMARY_ALIGNS,
          aligns,
          (primaryAlign) => ({ primaryAlign }),
        )}
        {select(
          t('autoLayout.crossAlign'),
          'auto-layout-counter',
          state.counterAlign,
          state.counterAligns,
          aligns,
          (counterAlign) => ({ counterAlign }),
        )}
      </Row>
    </Section>
  );
}

/** V-78 section 5: whether the selected children of auto-layout frames are in the flow. */
function PlacementSection({
  nodes,
  value,
  run,
}: {
  nodes: readonly NodeV8[];
  value: Common<Placement>;
  run: Run;
}) {
  const t = useMessages();
  return (
    <Section legend={t('panel.placement')}>
      <Captioned caption={t('placement.title')}>
        <select
          style={MENU_STYLE}
          aria-label={t('placement.title')}
          data-testid="layout-placement"
          data-mixed={value.state === 'one' ? undefined : 'true'}
          value={value.state === 'one' ? value.value : ''}
          onChange={(event) =>
            void run(placementCommand(nodes, event.currentTarget.value as Placement))
          }
        >
          {value.state !== 'one' && (
            <option value="" disabled>
              {t('field.mixed')}
            </option>
          )}
          {(['auto', 'absolute'] as const).map((choice) => (
            <option key={choice} value={choice}>
              {t(`placement.${choice}`)}
            </option>
          ))}
        </select>
      </Captioned>
    </Section>
  );
}

/** V-78 section 5: the four size limit fields; an emptied field removes the limit. */
function LimitFields({
  nodes,
  fields,
  run,
}: {
  nodes: readonly NodeV8[];
  fields: readonly LimitField[];
  run: Run;
}) {
  const identity = JSON.stringify(nodes.map((node) => node.id));
  return (
    <Row>
      {fields.map(({ key, label, value, enabled }) => (
        <TextField
          key={key}
          identity={identity}
          label={label}
          number={key.startsWith('min') ? NUMBERS.minSize : NUMBERS.maxSize}
          caption={label}
          width={56}
          disabled={!enabled}
          value={value.state === 'one' ? String(value.value ?? '') : null}
          commit={(text) => {
            const command = limitCommand(nodes, key, text);
            return command !== null && run(command);
          }}
        />
      ))}
    </Row>
  );
}

/**
 * V-34 section 6: the "Resizing" W and H selects (Fixed / Hug / Fill), Fill disabled for the
 * nodes that count as fixed under it (groups, rotated nodes, zero-size paths).
 */
function SizingSelects({ state, run }: { state: ResizingState; run: Run }) {
  const t = useMessages();
  return (
    <Row>
      {(['horizontal', 'vertical'] as const).map((axis) => {
        const { value, choices } = state[axis];
        const size = axis === 'horizontal' ? 'width' : 'height';
        return (
          <Captioned key={axis} caption={t(`sizing.${size}`)}>
            <select
              style={MENU_STYLE}
              aria-label={t(`sizing.${size}Of`)}
              data-testid={`resizing-${axis}`}
              data-mixed={value.state === 'one' ? undefined : 'true'}
              value={value.state === 'one' ? value.value : ''}
              onChange={(event) =>
                void run(
                  sizingCommand(
                    state.nodes,
                    axis,
                    event.currentTarget.value as 'fixed' | 'hug' | 'fill',
                  ),
                )
              }
            >
              {value.state !== 'one' && (
                <option value="" disabled>
                  {t('field.mixed')}
                </option>
              )}
              {choices.map((choice) => (
                <option key={choice.value} value={choice.value} disabled={!choice.enabled}>
                  {t(`sizing.${choice.value}`)}
                </option>
              ))}
            </select>
          </Captioned>
        );
      })}
    </Row>
  );
}

/** V-37 section 6.1: a selected set's properties, and "Add variant". */
function SetSection({
  document,
  set,
  run,
  runAction,
}: {
  document: DocumentV8;
  set: NonNullable<ReturnType<typeof selectedSet>>;
  run: Run;
  runAction: (action: Omit<PropertyAction, 'label'>) => void;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const properties = setProperties(document, set);
  const addVariant = addVariantAction(document, set, null, messages);
  // A rename or a removal rewrites the variants, so the field drafts reset with their values.
  const identity = `${set.id} ${JSON.stringify(properties)}`;
  return (
    <Section legend={t('panel.properties')}>
      {properties.map((property, index) => (
        <div
          key={property.name}
          role="group"
          aria-label={t('property.value', { name: property.name })}
          style={FIELDS_STYLE}
        >
          <TextField
            identity={identity}
            label={t('variant.propertyName', { n: index + 1 })}
            caption={t('field.name')}
            value={property.name}
            commit={(text) => {
              const command = renamePropertyCommand(document, set, property.name, text);
              return command !== null && run(command);
            }}
          />
          <span data-testid={`property-values-${index}`} style={{ opacity: 0.7 }}>
            {property.values.join(', ')}
          </span>
          <button
            type="button"
            aria-label={t('variant.removeProperty', { name: property.name })}
            disabled={properties.length < 2}
            onClick={() => {
              const command = removePropertyCommand(document, set, property.name);
              if (command !== null) void run(command);
            }}
          >
            −
          </button>
        </div>
      ))}
      <Row>
        <button type="button" onClick={() => void run(addPropertyCommand(document, set))}>
          {t('property.add')}
        </button>
        {addVariant !== null && (
          <ActionButton action={addVariant} onRun={() => runAction(addVariant)} />
        )}
      </Row>
    </Section>
  );
}

/** V-37 section 6.1: one value field per property of a selected variant. */
function VariantFieldsSection({
  document,
  selection,
  run,
}: {
  document: DocumentV8;
  selection: readonly string[];
  run: Run;
}) {
  const t = useMessages();
  const section = variantFields(document, selection);
  if (section === null) return null;
  return (
    <Section legend={t('panel.variantProperties')}>
      {section.fields.map((field) => (
        <label key={field.name} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span style={{ minWidth: 60 }}>{field.name}</span>
          <TextField
            identity={section.id}
            label={t('variant.of', { name: field.name })}
            value={field.value}
            commit={(text) => {
              const command = variantValueCommand(document, section.id, field.name, text);
              return command !== null && run(command);
            }}
          />
        </label>
      ))}
    </Section>
  );
}

/** V-37 section 6.2: one dropdown per property of an instance whose source is in a set. */
function InstanceVariantSection({
  document,
  id,
  run,
}: {
  document: DocumentV8;
  id: string;
  run: Run;
}) {
  const t = useMessages();
  const dropdowns = variantDropdowns(document, id);
  if (dropdowns === null) return null;
  return (
    <Section legend={t('panel.variant')}>
      {dropdowns.map((dropdown) => (
        <VariantMenu
          key={dropdown.name}
          label={t('variant.of', { name: dropdown.name })}
          dropdown={dropdown}
          choose={(value) => void run(instanceVariantCommand(id, dropdown.name, value))}
        />
      ))}
    </Section>
  );
}

/** One property of a variant as a menu of its values. */
function VariantMenu({
  label,
  dropdown,
  choose,
}: {
  label: string;
  dropdown: VariantDropdown;
  choose: (value: string) => void;
}) {
  return (
    <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      <span style={{ minWidth: 60 }}>{dropdown.name}</span>
      <select
        aria-label={label}
        value={dropdown.value}
        onChange={(event) => choose(event.currentTarget.value)}
      >
        {dropdown.options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.value}
          </option>
        ))}
      </select>
    </label>
  );
}

/** An icon before a row's name, on its line: the studio shows icons as blocks. */
const ICON_IN_ROW = { display: 'inline-block', marginRight: 4, verticalAlign: 'middle' } as const;

/**
 * V-37 section 6.2: the source subtree of an instance; a row focuses its layer. The row of a nested
 * instance opens to show its layers, to any level (V122-U2), and is open above a focused layer.
 */
function InstanceLayersSection({
  document,
  id,
  focus,
}: {
  document: DocumentV8;
  id: string;
  focus: InstanceFocus | null;
}) {
  const editor = useEditor();
  const t = useMessages();
  const [opened, setOpened] = useState<Readonly<Record<string, boolean>>>({});
  const focusedLayer = focus?.instance === id ? focus.layer : null;
  // A focus inside a nested instance opens the rows above it, which can be closed again.
  const [shownFocus, setShownFocus] = useState<string | null>(null);
  if (focusedLayer !== shownFocus) {
    setShownFocus(focusedLayer);
    const above = focusedLayer === null ? [] : keysAbove(focusedLayer);
    if (above.some((key) => opened[key] !== true)) {
      setOpened({ ...opened, ...Object.fromEntries(above.map((key) => [key, true])) });
    }
  }
  const open = new Set(Object.keys(opened).filter((key) => opened[key]));
  const rows = instanceLayers(document, id, open);
  if (rows.length === 0) return null;
  return (
    <Section legend={t('panel.layers')}>
      <div data-testid="instance-layers" style={{ display: 'flex', flexDirection: 'column' }}>
        {rows.map((row) => {
          const focused = focusedLayer === row.id;
          const name = keyName(row.id);
          const layer = (
            <button
              key={row.id}
              type="button"
              data-testid={`instance-layer-${name}`}
              data-overridden={row.overridden ? 'true' : undefined}
              aria-pressed={focused}
              aria-label={row.overridden ? t('instance.overridden', { name: row.name }) : row.name}
              style={{
                textAlign: 'left',
                ...(row.open === undefined
                  ? { paddingLeft: 4 + row.depth * 12 }
                  : { flex: 1, paddingLeft: 0 }),
              }}
              onClick={() => setInstanceFocus(editor, id, row.id)}
            >
              {row.type === 'instance' && (
                // V122-U1: a nested instance is told apart by its icon.
                <span data-testid={`instance-layer-icon-${name}`} style={ICON_IN_ROW}>
                  <Icon name="create-instance" />
                </span>
              )}
              {row.name}
              {row.overridden ? ' •' : ''}
            </button>
          );
          if (row.open === undefined) return layer;
          return (
            // The toggle stands in the indent, so names of one depth start at one place.
            <div
              key={row.id}
              style={{ display: 'flex', paddingLeft: 4 + row.depth * 12 - TOGGLE_WIDTH }}
            >
              <button
                type="button"
                style={{ width: TOGGLE_WIDTH, minWidth: 0, padding: 0 }}
                data-testid={`instance-layer-toggle-${name}`}
                aria-expanded={row.open}
                aria-label={t('instance.layersOf', { name: row.name })}
                onClick={() => setOpened({ ...opened, [row.id]: row.open !== true })}
              >
                {row.open ? '▾' : '▸'}
              </button>
              {layer}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/** The width of a row's open and close button, in px; no row with one is at depth 0. */
const TOGGLE_WIDTH = 14;

/** A row's key in a test ID, where U+0000 cannot be typed. */
const keyName = (key: string): string => splitOverridePath(key).join('/');

type NestedProps = Readonly<{
  document: DocumentV8;
  id: string;
  /** The key of a nested instance; nothing shows for another layer. */
  layer: string;
  run: Run;
  runAction: (action: Omit<PropertyAction, 'label'>) => void;
}>;

/**
 * V122-U2: the component that a focused nested instance shows, and its variant when that is in a
 * set. A choice writes the `symbol` override of that instance.
 */
function NestedInstanceSection(props: NestedProps) {
  const t = useMessages();
  const shown = shownComponent(props.document, props.id, props.layer);
  if (shown === null) return null;
  return (
    <Section legend={t('panel.nestedInstance')}>
      <NestedInstanceMenus
        {...props}
        shown={shown}
        componentName={t('instance.layerComponent')}
        variantName={(name) => t('variant.layerOf', { name })}
      />
    </Section>
  );
}

/** The menus of a nested instance that shows component `shown`, with their accessible names. */
function NestedInstanceMenus({
  document,
  id,
  layer,
  shown,
  componentName,
  variantName,
  run,
  runAction,
}: NestedProps &
  Readonly<{ shown: string; componentName: string; variantName: (name: string) => string }>) {
  const activePage = useActivePage();
  const components = useMemo(() => componentRows(document, activePage), [document, activePage]);
  const t = useMessages();
  const labels = Object.fromEntries(components.map((row) => [row.id, row.label]));
  const dropdowns = variantDropdowns(document, id, layer) ?? [];
  return (
    <>
      <Row>
        <Choice
          label={componentName}
          caption={t('panel.component')}
          value={componentOfSource(document, shown)}
          options={components.map((row) => row.id)}
          names={labels}
          format={(component) => labels[component] ?? component}
          onChange={(symbol) =>
            runAction({
              command: overrideCommand(id, layer, { symbol }),
              selectResult: false,
            })
          }
        />
      </Row>
      {dropdowns.map((dropdown) => (
        <VariantMenu
          key={dropdown.name}
          label={variantName(dropdown.name)}
          dropdown={dropdown}
          choose={(value) => {
            const command = layerVariantCommand(document, id, layer, dropdown.name, value);
            if (command !== null) void run(command);
          }}
        />
      ))}
    </>
  );
}

/** V171-P2 and P3: the section of the exposed nested instance `layer`, called `name`. */
function ExposedSection({ name: layerName, ...props }: NestedProps & Readonly<{ name: string }>) {
  const { document, id, layer, run } = props;
  const t = useMessages();
  const shown = shownComponent(document, id, layer);
  if (shown === null) return null;
  return (
    <Section named legend={t('exposed.legend', { layer: layerName })}>
      <NestedInstanceMenus
        {...props}
        shown={shown}
        componentName={t('exposed.component', { layer: layerName })}
        variantName={(name) => t('exposed.variant', { name, layer: layerName })}
      />
      <ValueRows
        document={document}
        id={id}
        layer={layer}
        controls={propertyControls(document, id, layer)}
        valueName={(name) => t('exposed.value', { name, layer: layerName })}
        resetName={(name) => t('exposed.reset', { name, layer: layerName })}
        run={run}
      />
    </Section>
  );
}

/** V77-N1: a layer colour field's placeholder, the paint's kind when it is no solid colour. */
const placeholderOf = (kind: PaintKind, messages: Messages) =>
  kind === 'solid' ? {} : { none: paintKindNames(messages)[kind] };

/**
 * V-37 section 6.2: the focused layer's controls: fill and stroke colour, opacity, visibility,
 * the effects list and "Reset". Each writes `setInstanceOverride`; opacity, visibility and
 * effects do not apply to the source itself (V37-S3). On a nested instance the fill and stroke are
 * those of the component it shows, and a text layer has its text (V122-U2).
 */
function LayerControlsSection({
  document,
  id,
  layer,
  run,
  runAction,
}: {
  document: DocumentV8;
  id: string;
  layer: string;
  run: Run;
  runAction: (action: Omit<PropertyAction, 'label'>) => void;
}) {
  const editor = useEditor();
  const t = useMessages();
  const messages = useMessageTable();
  const controls = layerControls(document, id, layer);
  if (controls === null) return null;
  const { node, paint } = controls;
  const painted = paint.node;
  const text = layerText(document, id, layer);
  const fillShown = fillPaintOf(painted);
  // V68-C3: the image controls address the node; their commands become overrides of the layer.
  const image: ImageSupport = {
    ids: [layer],
    images: document.images,
    choose: () => void chooseLayerImage(editor, id, paint.layer, run),
    run: (command) => {
      const override = imagePaintOverrideCommand(document, id, paint.layer, command);
      return override !== null && run(override);
    },
  };
  const strokeShown = 'stroke' in painted ? painted.stroke : null;
  const fill = fillText(fillShown);
  const strokeText = strokeShown === null ? '' : fillText(strokeShown.color);
  const strokeKind = paintKind(strokeShown === null ? null : strokeShown.color);
  const identity = `${id}/${layer}`;
  const singleFill = controls.fill && !('fills' in painted && painted.fills.length > 1);
  const reset = resetLayerAction(id, layer, messages);
  // The fields list the component's stored colours; an edit keeps the alpha and the stroke width
  // that the canvas shows, which are another mode's in a frame with a mode (V-138).
  const inPlace = shownPaint(document, id, paint.layer);
  const fillCommand = (hex: string) => fillOverrideCommand(id, paint.layer, inPlace.fill, hex);
  const strokeCommand = (hex: string) =>
    strokeOverrideCommand(id, paint.layer, inPlace.stroke, hex);
  const send = (command: Command | null) => command !== null && run(command);
  const fillName = { name: t('paint.name.layerFill') };
  const strokeName = { name: t('paint.name.layerStroke') };
  const layerName = { name: t('panel.layer') };
  return (
    <FieldOwner value={identity}>
      <Section legend={t('panel.layerOverrides')}>
        <div
          role="group"
          aria-label={t('instance.layer', { name: node.name })}
          data-testid="layer-controls"
        >
          <p style={{ margin: '0 0 4px' }}>{node.name}</p>
          {text !== null && (
            <label style={{ display: 'flex', flexDirection: 'column', marginBottom: 4 }}>
              <span style={{ fontSize: 11, opacity: 0.7 }}>{t('instance.text')}</span>
              <textarea
                key={`${identity} ${text}`}
                aria-label={t('instance.layerText')}
                rows={2}
                defaultValue={text}
                onBlur={(event) => {
                  const field = event.currentTarget;
                  const command = layerTextCommand(document, id, layer, field.value);
                  if (command !== null && !run(command)) field.value = text;
                }}
              />
            </label>
          )}
          {text !== null && <LayerTypography document={document} id={id} layer={layer} run={run} />}
          {controls.fill && 'fills' in painted && painted.fills.length > 1 && (
            // A single-colour edit would replace every fill (V35-S5), as in the appearance panel.
            <p data-testid="layer-fill-multiple">{t('instance.multipleFills')}</p>
          )}
          {singleFill && (
            <Row end>
              <TextField
                identity={`${identity} ${fill ?? paintKind(fillShown)}`}
                label={t('paint.colourOf', fillName)}
                caption={t('paint.colourOf', { name: t('paint.name.fill') })}
                value={fill}
                {...placeholderOf(paintKind(fillShown), messages)}
                commit={(text) => send(fillCommand(text))}
              />
              <ColorWell
                label={t('paint.pickerOf', fillName)}
                name={t('paint.colourOf', fillName)}
                testId="layer-fill-picker"
                value={fill === null || fill === '' ? null : fill}
                command={fillCommand}
                run={run}
              />
            </Row>
          )}
          {singleFill &&
            (isImagePaint(fillShown) ? (
              <>
                <ImageControls owner={{ kind: 'layerFill' }} paints={[fillShown]} image={image} />
                <Row>
                  <button
                    type="button"
                    data-testid="layer-fill-remove"
                    onClick={() => void run(overrideCommand(id, paint.layer, { fills: [] }))}
                  >
                    {t('paint.remove', { name: t('paint.inline.fill') })}
                  </button>
                </Row>
              </>
            ) : (
              <Row>
                <button
                  type="button"
                  data-testid="layer-fill-image-choose"
                  onClick={() => image.choose()}
                >
                  {t('image.choose')}
                </button>
              </Row>
            ))}
          {controls.stroke && strokesOf(painted).length > 1 && (
            // V86-U2: one colour field cannot stand for several strokes, as for fills above.
            <p data-testid="layer-stroke-multiple">{t('instance.multipleStrokes')}</p>
          )}
          {controls.stroke && strokesOf(painted).length <= 1 && (
            <Row end>
              <TextField
                identity={`${identity} ${strokeText ?? ''} ${strokeKind}`}
                label={t('paint.colourOf', strokeName)}
                caption={t('paint.colourOf', { name: t('paint.name.stroke') })}
                value={strokeText}
                {...placeholderOf(strokeKind, messages)}
                commit={(text) => send(strokeCommand(text))}
              />
              <ColorWell
                label={t('paint.pickerOf', strokeName)}
                name={t('paint.colourOf', strokeName)}
                testId="layer-stroke-picker"
                value={strokeText === '' ? null : strokeText}
                command={strokeCommand}
                run={run}
              />
            </Row>
          )}
          {controls.inner && (
            <Row end>
              <TextField
                identity={`${identity} ${node.opacity}`}
                label={t('paint.opacityOf', layerName)}
                number={NUMBERS.opacity}
                caption={t('field.opacity')}
                suffix="%"
                value={opacityPercent(node.opacity)}
                commit={(text) => {
                  const command = opacityOverrideCommand(id, layer, text);
                  return command !== null && run(command);
                }}
              />
              <label>
                <input
                  type="checkbox"
                  aria-label={t('paint.visibleOf', layerName)}
                  checked={node.visible}
                  onChange={() => void run(visibleOverrideCommand(id, layer, node.visible))}
                />{' '}
                {t('field.visible')}
              </label>
            </Row>
          )}
          <Row>
            <ActionButton action={reset} onRun={() => runAction(reset)} />
          </Row>
        </div>
      </Section>
      {controls.inner && (
        <EffectsSection
          document={document}
          nodes={[node]}
          // The rows build node-level effect commands; they become overrides of the layer.
          through={(command) => effectOverrideCommand(id, layer, node.effects, command)}
          run={run}
          legend={t('panel.layerEffects')}
        />
      )}
    </FieldOwner>
  );
}

/**
 * V-37 sections 6.1 and 6.2: "Combine as variants", a set's properties, a variant's value
 * fields and, for the target instance (the one selected, or under the selected group's focus),
 * its Variant dropdowns, Layers list and focused layer controls; with the component properties of
 * V-122 (V122-U3 to U5): a component's list, a layer's references and an instance's values, which
 * the sections of its exposed nested instances follow (V171-P2).
 */
function VariantSections({
  document,
  selection,
  focus,
  run,
  runAction,
}: {
  document: DocumentV8;
  selection: readonly string[];
  focus: InstanceFocus | null;
  run: Run;
  runAction: (action: Omit<PropertyAction, 'label'>) => void;
}) {
  const t = useMessages();
  const messages = useMessageTable();
  const combine = combineAction(document, selection, messages);
  const set = selectedSet(document, selection);
  const target = targetInstance(document, selection, focus);
  const layer = target !== null && focus?.instance === target ? focus.layer : null;
  const exposed = target === null ? [] : exposedLayers(document, target);
  // V171-P5: also those of the component a focused nested instance shows, named from there.
  const names = exposed.map(({ name }) => name);
  const belowFocus =
    target === null || layer === null ? [] : exposedLayers(document, target, layer, names);
  const exposedSection = ({ key, name }: ExposedLayer) =>
    target !== null && (
      <ExposedSection
        key={key}
        document={document}
        id={target}
        layer={key}
        name={name}
        run={run}
        runAction={runAction}
      />
    );
  return (
    <>
      {combine !== null && (
        <Section legend={t('panel.component')}>
          <Row>
            <ActionButton action={combine} onRun={() => runAction(combine)} />
          </Row>
        </Section>
      )}
      {set !== null && <SetSection document={document} set={set} run={run} runAction={runAction} />}
      <VariantFieldsSection document={document} selection={selection} run={run} />
      <DefinitionsSection document={document} selection={selection} run={run} />
      <ReferencesSection document={document} selection={selection} run={run} />
      {target !== null && !(selection.length === 1 && selection[0] === target) && (
        // A selected group: the focused instance inside it is shown as the target.
        <SymbolSection document={document} selection={[target]} runAction={runAction} />
      )}
      {target !== null && <InstanceVariantSection document={document} id={target} run={run} />}
      {target !== null && <ValuesSection document={document} id={target} run={run} />}
      {exposed.map((entry) => exposedSection(entry))}
      {target !== null && (
        <InstanceLayersSection key={target} document={document} id={target} focus={focus} />
      )}
      {target !== null && layer !== null && (
        <NestedInstanceSection
          document={document}
          id={target}
          layer={layer}
          run={run}
          runAction={runAction}
        />
      )}
      {target !== null && layer !== null && (
        <ValuesSection document={document} id={target} layer={layer} run={run} />
      )}
      {belowFocus.map((entry) => exposedSection(entry))}
      {target !== null && layer !== null && (
        <LayerControlsSection
          document={document}
          id={target}
          layer={layer}
          run={run}
          runAction={runAction}
        />
      )}
    </>
  );
}

/**
 * V-38 (contract, V38-U1): the layout grids of one selected frame or symbol: add a grid, columns
 * or rows, and per grid a visible checkbox, type, colour, opacity, its numbers and remove; each
 * edit is one `setNodeProps` of the whole list. V138-C-U1: the `Grid style` row comes first.
 */
function LayoutGridSection({ node, run, binder }: { node: GridHolder; run: Run; binder: Binder }) {
  const t = useMessages();
  return (
    <Section legend={t('panel.layoutGrid')}>
      <Row>
        <span aria-hidden="true" style={{ fontSize: 11, opacity: 0.7 }}>
          {t('layoutGrid.style')}
        </span>
        <RowBinding
          binder={binder}
          nodes={[node]}
          bindingKey="gridStyle"
          label={t('layoutGrid.style')}
          testId="grid-style"
          create={createGridStyleCommand(binder.tables, node)}
        />
      </Row>
      <GridAddButtons node={node} run={run} />
      {(node.layoutGrids ?? []).map((grid, index) => (
        <GridRowFields key={index} node={node} grid={grid} index={index} run={run} />
      ))}
    </Section>
  );
}

/**
 * E41-U3b (E41 contract, section 6): union, subtract, intersect and exclude for a qualifying
 * selection (section 2.1), each `property-boolean-<op>`; the command selects its result. V129-L3:
 * for one boolean its operation, and why it draws nothing (F2); Flatten with any selected.
 */
function BooleanSection({
  document,
  selection,
  keymap,
  run,
}: {
  document: DocumentV8;
  selection: readonly string[];
  keymap: readonly KeyBinding[];
  run: Run;
}) {
  const editor = useEditor();
  const t = useMessages();
  const messages = useMessageTable();
  const target = booleanTarget(document, selection);
  const flatten = flattenAction(document, selection, keymap);
  if (target === null && flatten === null) return null;
  const sign =
    target?.type === 'change' ? booleanSign(editor.booleanState(target.id), messages) : null;
  return (
    <Section legend={t('panel.boolean')}>
      <Row>
        {target?.type === 'create' &&
          booleanActions(document, selection, keymap, messages).map((action) => (
            <button
              key={action.op}
              type="button"
              data-testid={`property-boolean-${action.op}`}
              title={withShortcut(action.label, action.shortcut)}
              onClick={() => run(action.command)}
            >
              {action.label}
            </button>
          ))}
        {target?.type === 'change' && (
          <Captioned caption={t('boolean.operation')}>
            <select
              style={MENU_STYLE}
              aria-label={t('boolean.operation')}
              data-testid="property-boolean-operation"
              value={target.op}
              onChange={(event) =>
                void run(booleanCommand(target, selection, event.currentTarget.value as BooleanOp))
              }
            >
              {booleanOps(messages).map(([op, label]) => (
                <option key={op} value={op}>
                  {label}
                </option>
              ))}
            </select>
          </Captioned>
        )}
        {flatten !== null && (
          <button
            type="button"
            data-testid="property-flatten"
            style={{ alignSelf: 'flex-end' }}
            title={withShortcut(t('menu.flatten'), flatten.shortcut)}
            onClick={() => run(flatten.command)}
          >
            {t('menu.flatten')}
          </button>
        )}
      </Row>
      {sign !== null && (
        <p data-testid="property-boolean-sign" role="status" style={{ margin: '6px 0 0' }}>
          {sign}
        </p>
      )}
    </Section>
  );
}

/**
 * V75-U2: the point count of the selected paths, "Outline stroke" and "Simplify", for a selection
 * that holds a stroke or a path at any depth.
 */
function PathSection({
  document,
  selection,
  keymap,
  bindRun,
}: {
  document: DocumentV8;
  selection: readonly string[];
  keymap: readonly KeyBinding[];
  bindRun: BindRun;
}) {
  const t = useMessages();
  const zoom = useEditorSelector((snapshot) => snapshot.viewport.zoom);
  // The note shows until the selection or the document changes.
  const [note, setNote] = useState<{ selection: string; document: DocumentV8 } | null>(null);
  const { points, outline, simplify } = pathActions(document, selection, keymap, zoom);
  if (outline === null && simplify === null) return null;
  const key = JSON.stringify(selection);
  return (
    <Section legend={t('panel.path')}>
      <Row>
        {outline !== null && (
          <button
            type="button"
            data-testid="path-outline"
            title={withShortcut(t('menu.outlineStroke'), outline.shortcut)}
            onClick={() => bindRun(outline.command)}
          >
            {t('menu.outlineStroke')}
          </button>
        )}
        {simplify !== null && (
          <button
            type="button"
            data-testid="path-simplify"
            title={withShortcut(t('menu.simplify'), simplify.shortcut)}
            onClick={() => {
              const result = bindRun(simplify.command);
              setNote(result.ok && result.ids.length === 0 ? { selection: key, document } : null);
            }}
          >
            {t('path.simplify')}
          </button>
        )}
        {points !== null && (
          <span data-testid="path-points" style={{ opacity: 0.7 }}>
            {t(points === 1 ? 'path.points.one' : 'path.points.other', { count: points })}
          </span>
        )}
      </Row>
      {note !== null && note.selection === key && note.document === document && (
        <p data-testid="path-note" role="status" style={{ margin: '6px 0 0', opacity: 0.7 }}>
          {t('path.simplifyNote')}
        </p>
      )}
    </Section>
  );
}

/**
 * The sections in V146-O1's order: those of `PropertySections` and, with `appearance`, the parts
 * of the appearance and the shape section between them.
 */
function Sections({ appearance }: { appearance?: Appearance }) {
  const execute = usePanelCommands();
  const selection = useSelection();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  const textEdit = useEditorSelector((snapshot) => snapshot.textEdit);
  const handles = useEditorQuery({ type: 'handles' });
  const page = useActivePage();
  const focus = useInstanceFocus();
  const keys = useControlKeys();
  const t = useMessages();
  const messages = useMessageTable();
  // A refusal shows only while the selection it was made on stays selected.
  const [last, setLast] = useState<Readonly<{ selection: string; result: CommandResult }> | null>(
    null,
  );
  const nodes = selectedNodes(document, selection);
  const key = useMemo(() => JSON.stringify(selection), [selection]);
  // M8-R4: a run field keeps the text edit selection while focused; leaving it for anything but
  // the canvas, another run field or the window (Alt+Tab keeps edit mode, as M6b-H2) exits.
  const exitTextEdit = () => {
    if (textEdit !== null && globalThis.document?.hasFocus() === true) {
      execute({ type: 'exitTextEdit' });
    }
  };
  if (nodes.length === 0) {
    return (
      <>
        {appearance !== undefined && (
          <AppearanceLandmark>
            <p>{t('panel.noSelection')}</p>
          </AppearanceLandmark>
        )}
        {/* V49-U1: a pending text node is not selected yet, but its style can already change. */}
        {textEdit !== null && textEdit.pending !== null && (
          <Section legend={messages['textPanel.title']} keys={keys}>
            <Row>
              <TextStyleButtons
                document={document}
                texts={[]}
                textEdit={textEdit}
                execute={execute}
                onLeaveTextEdit={exitTextEdit}
              />
            </Row>
          </Section>
        )}
      </>
    );
  }
  const status = last?.selection === key ? refusalText(last.result, messages) : '';
  const run: Run = (command) => {
    const result = execute(command);
    setLast({ selection: key, result });
    return result.ok;
  };
  const bindRun: BindRun = (command) => {
    const result = execute(command);
    setLast({ selection: key, result });
    return result.ok ? { ok: true, ids: result.ids } : { ok: false, ids: [] };
  };
  // V-34 section 6: the children auto layout places take no constraints.
  const constrained = constrainedNodes(document, nodes).filter(
    (node) => !inAutoLayout(document, node),
  );
  const laidOut = nodes.some((node) => inAutoLayout(document, node));
  const autoLayout = autoLayoutSection(nodes);
  const placement = placementOf(document, nodes);
  const resizing = resizingSection(document, nodes);
  const limits = limitFields(document, nodes, messages);
  const texts = textNodes(nodes);
  const gridHolder = layoutGridTarget(nodes);
  const modeRow = variableModeRow(document, nodes, messages);
  const tables = tablesOfDocument(document, nodes[0]);
  const binder: Binder = { tables, run: bindRun };
  const runAction = (action: Omit<PropertyAction, 'label'>) =>
    setLast({ selection: key, result: runPropertyAction(execute, action) });
  const parts = appearance?.parts;
  // V174-P3: with a section selected, only what every selected layer has and no command refuses.
  const section = nodes.some((node) => node.type === 'section');
  // V146-O3: after its part, and only for the selection it was made on.
  const errorOf = (part: AppearancePart) =>
    appearance !== undefined &&
    appearance.error.part === part &&
    appearance.error.selection === key &&
    appearance.error.text !== '' && <AppearanceError text={appearance.error.text} />;
  return (
    <FieldOwner value={key}>
      <div style={{ fontSize: 13 }} {...keys}>
        <TransformSection
          document={document}
          selection={selection}
          keymap={keymap}
          nodes={nodes}
          target={transformTarget(nodes, handles, page)}
          run={run}
          binder={binder}
          laidOut={laidOut}
          boxOnly={section}
        />
        {!section && (
          <>
            {parts?.radii}
            {errorOf('radii')}
            {appearance !== undefined && <ShapeSection />}
            {endLayers(nodes).length > 0 && <LineSection nodes={nodes} run={run} />}
            {constrained.length > 0 && (
              <ConstraintSection nodes={constrained} editable={nodes.length === 1} run={run} />
            )}
            {autoLayout !== null && (
              <AutoLayoutSection
                state={autoLayout}
                keymap={keymap}
                run={run}
                binder={binder}
                execute={execute}
              />
            )}
            {placement !== null && <PlacementSection nodes={nodes} value={placement} run={run} />}
            {(resizing !== null || limits !== null) && (
              <Section legend={t('panel.resizing')}>
                {resizing !== null && <SizingSelects state={resizing} run={run} />}
                {limits !== null && <LimitFields nodes={nodes} fields={limits} run={run} />}
              </Section>
            )}
          </>
        )}
        <Section legend={t('panel.layer')}>
          <NameRow nodes={nodes} run={run} binder={binder} />
          {!section && parts?.layer}
        </Section>
        {errorOf('layer')}
        {!section && (
          <>
            {modeRow !== null && <VariableModeSection row={modeRow} run={run} />}
            <SymbolSection document={document} selection={selection} runAction={runAction} />
            <VariantSections
              document={document}
              selection={selection}
              focus={focus}
              run={run}
              runAction={runAction}
            />
            {texts.length > 0 && (
              <TextSection
                texts={texts}
                editable={nodes.length === 1}
                textEdit={textEdit}
                run={run}
                exitTextEdit={exitTextEdit}
                document={document}
                binder={binder}
              />
            )}
          </>
        )}
        {parts !== undefined && (parts.fill !== null || parts.stroke !== null) && (
          <AppearanceLandmark>
            {parts.fill}
            {errorOf('fill')}
            {parts.stroke}
            {errorOf('stroke')}
          </AppearanceLandmark>
        )}
        {!section && (
          <>
            <SelectionColours selection={selection} tables={tables} run={run} />
            <EffectsSection document={document} nodes={nodes} run={run} binder={binder} />
            {gridHolder !== null && (
              <LayoutGridSection node={gridHolder} run={run} binder={binder} />
            )}
            <BooleanSection document={document} selection={selection} keymap={keymap} run={run} />
            <PathSection
              document={document}
              selection={selection}
              keymap={keymap}
              bindRun={bindRun}
            />
          </>
        )}
        {status !== '' && (
          <p
            data-testid="property-refusal"
            role="status"
            style={{ color: 'var(--vs-danger, #b00)' }}
          >
            {status}
          </p>
        )}
      </div>
    </FieldOwner>
  );
}

/**
 * The sections of the property panel (MVP M8 contract, M8-R2 to M8-R5) without the appearance: in
 * V146-O1's order, with the name and "visible" in "Layer". Each section shows when a selected node
 * has its fields; a field is editable for one selected node and shows the common value or "mixed",
 * read-only, for several (the transform fields, V-25 slice 9, edit several); one committed edit is
 * one command; a refused command shows its code (`property-refusal`).
 */
export function PropertySections() {
  return (
    <PickerHost>
      <Sections />
    </PickerHost>
  );
}

/** The sections with the appearance. Its own component, so `PropertyPanel` has no subscription. */
function PanelSections() {
  return <Sections appearance={useAppearance('section')} />;
}

/**
 * The property panel (V-146 contract, section 3): the align and distribute buttons (V-42), then the
 * selection's sections in V146-O1's order, with those of the appearance (M8-R1) among them: the
 * landmark "Appearance" holds Fill and Stroke. With nothing selected, the Canvas section. A host that
 * needs the appearance panel alone, as `?bench=1` does (M8-N5), renders `AppearancePanel`.
 */
export function PropertyPanel() {
  countRender('properties');
  const t = useMessages();
  const keys = useControlKeys();
  return (
    <section aria-label={t('panel.properties')} data-testid="property-panel" {...keys}>
      <PickerHost>
        <AlignSection />
        <PanelSections />
        <CanvasSection />
      </PickerHost>
    </section>
  );
}
