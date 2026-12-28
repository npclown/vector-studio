import {
  splitOverridePath,
  useActivePage,
  useEditor,
  useEditorCommands,
  useEditorQuery,
  useEditorSelector,
  useSelection,
  type AutoLayout,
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
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  colorHex,
  fillPaintOf,
  isImagePaint,
  leadGradient,
  paintForKind,
  paintKind,
  parseNumber,
  GRADIENT_KINDS,
  PAINT_KIND_NAMES,
  type Common,
  type PaintKind,
} from './appearance-model.js';
import { GradientControls, gradientToggle } from './appearance-panel.js';
import {
  BOOLEAN_OPS,
  booleanActions,
  booleanCommand,
  booleanSign,
  booleanTarget,
  flattenAction,
} from './boolean-model.js';
import { EffectAddButtons, EffectRowFields } from './effect-fields.js';
import {
  BACKGROUND_BLUR_NESTED_NOTE,
  backgroundBlurNested,
  spreadIgnored,
  SPREAD_IGNORED_NOTE,
  effectRows,
  isMaskSource,
} from './effects-model.js';
import { shortcutFor, withShortcut } from './editor-toolbar-model.js';
import {
  GRID_ALIGNS,
  GRID_ALIGN_NAMES,
  GRID_NUMBER_LABELS,
  GRID_TYPES,
  GRID_TYPE_NAMES,
  addGridCommand,
  gridAlignCommand,
  gridColorCommand,
  gridNumberCommand,
  gridNumberKeys,
  gridNumberRule,
  gridNumberText,
  gridOpacityCommand,
  gridOpacityText,
  gridTypeCommand,
  layoutGridTarget,
  removeGridCommand,
  toggleGridCommand,
  type GridHolder,
} from './layout-grid-model.js';
import {
  ALIGN_LABELS,
  COUNTER_ALIGNS,
  PADDING_SIDES,
  PLACEMENT_LABELS,
  PRIMARY_ALIGNS,
  SIZING_LABELS,
  autoLayoutSection,
  gapCommand,
  inAutoLayout,
  layoutPatchCommand,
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
import { AppearancePanel, ImageControls, type ImageSupport } from './appearance-panel.js';
import { AlignSection } from './align-section.js';
import { lockedInTree } from './context-menu-model.js';
import { FLIP_NOTE, flipActions, keepsDirection } from './flip-model.js';
import { Icon } from './icons.js';
import { pathActions, SIMPLIFY_NOTE } from './path-model.js';
import { CanvasSection } from './canvas-panel.js';
import { ColorWell, Swatches, textEditButton } from './color-controls.js';
import {
  Captioned,
  Choice,
  ColourPair,
  FieldOwner,
  FIELDS_STYLE,
  MENU_STYLE,
  NARROW_FIELD,
  Row,
  ROW_STYLE,
  Section,
  TextField,
} from './fields.js';
import { NUMBERS } from './number-input.js';
import { DefinitionsSection, ReferencesSection, ValuesSection } from './component-properties.js';
import { FontField } from './font-field.js';
import {
  ARROWS,
  ARROW_NAMES,
  CONSTRAINT_NAMES,
  CONSTRAINTS,
  LETTER_SPACING_RANGE,
  LINE_HEIGHT_RANGE,
  MAX_LINES_RANGE,
  maxLinesText,
  PARAGRAPH_SPACING_RANGE,
  TEXT_CASE_NAMES,
  TEXT_CASE_OPTIONS,
  TEXT_ALIGNS,
  TEXT_ALIGN_NAMES,
  TEXT_FLAG_BUTTONS,
  TEXT_WEIGHT_NAMES,
  TEXT_WEIGHTS,
  TEXT_SIZINGS,
  TEXT_SIZING_NAMES,
  TRANSFORM_FIELDS,
  clipCommand,
  clipSection,
  commonOf,
  commonText,
  constrainedNodes,
  constraintsCommand,
  lineNodes,
  nameCommand,
  visibleCommand,
  arrowCommand,
  choiceOf,
  fieldIdentity,
  parseFontSize,
  parseTransform,
  refusalText,
  runPropertyAction,
  textRunStyle,
  textListState,
  TEXT_VERTICAL_ALIGNS,
  TEXT_VERTICAL_ALIGN_NAMES,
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
import { countRender } from './render-probe.js';
import { ShapeSection } from './shape-section.js';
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
import { keysAbove, shownPaint } from './nested-layers.js';
import { RowBinding, type Binder, type BindRun } from './style-controls.js';
import {
  bindingState,
  effectStyleActions,
  tablesOfDocument,
  textStyleActions,
  type StyleTables,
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

/** A field's input fills its grid cell. */
const GRID_INPUT = { width: '100%', minWidth: 0, boxSizing: 'border-box' } as const;

/** The short visible label before each transform field (the accessible name stays the label). */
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

function TransformSection({
  document,
  selection,
  keymap,
  nodes,
  target,
  run,
  laidOut = false,
}: {
  document: DocumentV8;
  selection: readonly string[];
  keymap: readonly KeyBinding[];
  nodes: readonly NodeV8[];
  target: TransformTarget | null;
  run: Run;
  /** V-34 section 6: a selected node is placed by auto layout, so X and Y are read-only. */
  laidOut?: boolean;
}) {
  // V-25 slice 9: X and Y, W and H, then the rotation, in a two-column grid (Figma), each with a
  // short visible label; values are the selection box's, editable for several nodes too.
  // V53-U2: the note lasts until the selection changes, cleared during render as in AlignSection.
  const key = JSON.stringify(selection);
  const [note, setNote] = useState({ selection: key, shown: false });
  if (note.selection !== key) setNote({ selection: key, shown: false });
  const clip = clipSection(nodes);
  return (
    <Section legend="Transform">
      <div
        data-testid="transform-grid"
        style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, alignItems: 'center' }}
      >
        {TRANSFORM_FIELDS.map(({ key, label }) => (
          <label
            key={key}
            style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}
            title={label === 'Rotation' ? 'Rotation (degrees)' : label}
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
        ))}
        <div data-testid="flip-buttons" style={{ display: 'flex', gap: 2 }}>
          {flipActions(selection, keymap).map(({ id, label, shortcut, command }) => (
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
      </div>
      {clip !== null && (
        <label style={{ display: 'block', marginTop: 6 }}>
          <input
            type="checkbox"
            aria-label="Clip content"
            data-testid="clip-content"
            data-mixed={clip.clips.state === 'one' ? undefined : 'true'}
            ref={(input) => {
              if (input !== null) input.indeterminate = clip.clips.state === 'mixed';
            }}
            checked={clip.clips.state === 'one' && clip.clips.value}
            onChange={() => void run(clipCommand(clip))}
          />{' '}
          Clip content
        </label>
      )}
      {note.shown && (
        <p data-testid="flip-note" role="status" style={{ margin: '6px 0 0', opacity: 0.7 }}>
          {FLIP_NOTE}
        </p>
      )}
    </Section>
  );
}

function LayerSection({ nodes, run }: { nodes: readonly NodeV8[]; run: Run }) {
  const only = nodes.length === 1 ? nodes[0]! : null;
  const name = commonOf(nodes, (node) => node.name);
  const visible = commonOf(nodes, (node) => node.visible);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = visible.state === 'mixed';
  }, [visible.state]);
  return (
    <Section legend="Name and visibility">
      <Row end>
        <TextField
          identity={fieldIdentity(nodes)}
          label="Name"
          caption="Name"
          value={name.state === 'one' ? name.value : null}
          disabled={only === null}
          commit={(text) => only !== null && run(nameCommand(only, text))}
        />
        <label>
          <input
            ref={box}
            type="checkbox"
            aria-label="Visible"
            checked={visible.state === 'one' && visible.value}
            disabled={only === null}
            onChange={() => {
              if (only !== null) {
                void run(visibleCommand(only));
              }
            }}
          />{' '}
          visible
        </label>
      </Row>
    </Section>
  );
}

/**
 * V138-B-U1: the variable mode of the selected frames, components and instances. A mode's ID follows
 * a `:`, so none is taken for "Auto" or "Mixed".
 */
function VariableModeSection({ row, run }: { row: VariableModeRow; run: Run }) {
  const mixed = row.value.state === 'mixed';
  return (
    <Section legend="Mode">
      <Row end>
        <Captioned caption="Variable mode">
          <select
            style={MENU_STYLE}
            aria-label="Variable mode"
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
                Mixed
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

function LineSection({ nodes, run }: { nodes: readonly NodeV8[]; run: Run }) {
  const lines = lineNodes(nodes);
  const only = nodes.length === 1 ? lines[0] : undefined;
  return (
    <Section legend="Line">
      <Row end>
        {(['startArrow', 'endArrow'] as const).map((key) => (
          <Choice
            key={key}
            label={key === 'startArrow' ? 'Start arrow' : 'End arrow'}
            caption={key === 'startArrow' ? 'Start arrow' : 'End arrow'}
            names={ARROW_NAMES}
            value={choiceOf(commonOf(lines, (line) => line[key]))}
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
  const only = editable ? nodes[0] : undefined;
  return (
    <Section legend="Constraints">
      <Row end>
        {(['horizontal', 'vertical'] as const satisfies readonly (keyof Constraints)[]).map(
          (axis) => (
            <Choice
              key={axis}
              label={axis === 'horizontal' ? 'Horizontal constraint' : 'Vertical constraint'}
              caption={axis === 'horizontal' ? 'Horizontal' : 'Vertical'}
              names={CONSTRAINT_NAMES[axis]}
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

/** V49-U1, V70-U1, V112-U1: Bold, Italic, Underline and Strikethrough, then the two lists. */
function TextStyleButtons({
  document,
  texts,
  textEdit,
  execute,
  onLeaveTextEdit,
}: {
  document: DocumentV8;
  texts: readonly TextNodeV8[];
  textEdit: TextEditState | null;
  execute: (command: Command) => unknown;
  onLeaveTextEdit: () => void;
}) {
  const style = textRunStyle(texts, textEdit);
  // V70-E5: the toggle leaves locked texts alone.
  const free = texts.filter((node) => !lockedInTree(document, node.id));
  return (
    <div role="group" aria-label="Text formatting" style={{ display: 'flex', gap: 4 }}>
      {TEXT_FLAG_BUTTONS.map(({ key, label }) => (
        <TextToggle
          key={key}
          name={key}
          label={label}
          value={style[key]}
          onClick={() => void execute({ type: 'toggleTextStyle', key })}
          onLeaveTextEdit={onLeaveTextEdit}
          style={TEXT_FLAG_STYLES[key]}
        >
          {label[0]}
        </TextToggle>
      ))}
      <TextToggle
        name="bullet-list"
        label="Bullet list"
        value={textListState(free, textEdit)}
        onClick={() => void execute({ type: 'toggleTextList', list: 'bullet' })}
        onLeaveTextEdit={onLeaveTextEdit}
      >
        <Icon name="bullet-list" />
      </TextToggle>
      <TextToggle
        name="numbered-list"
        label="Numbered list"
        value={textListState(free, textEdit, 'number')}
        onClick={() => void execute({ type: 'toggleTextList', list: 'number' })}
        onLeaveTextEdit={onLeaveTextEdit}
      >
        <Icon name="numbered-list" />
      </TextToggle>
    </div>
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
  tables,
  bindRun,
}: {
  document: DocumentV8;
  /** What the text colour's Style menu lists (V-39 U2). */
  tables: StyleTables;
  bindRun: BindRun;
  texts: readonly TextNodeV8[];
  /** One node is selected, and it is this text node. */
  editable: boolean;
  textEdit: TextEditState | null;
  run: Run;
  /** Ends text edit mode when focus leaves a run field for outside the canvas (M8-R4). */
  exitTextEdit: () => void;
}) {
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
  // V85-U1: the runs' common paint kind, null when mixed.
  const paintType = choiceOf(commonOf(paints, paintKind));
  const lead = leadGradient(paints);
  const runsDisabled = only === null || range === null;
  const truncate = commonOf(texts, (node) => node.truncate === true);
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
  // V-25 slice 5: the hex field, the colour picker and the swatches write the run colour with
  // the shown colour's alpha (opaque when colour or alpha differ), one `setTextStyle` each.
  const colorValue = choiceOf(runStyle.hex);
  // V-39 U2: the text colour row's binding; bound to one style or variable, the chip replaces
  // the hex field.
  const colorBound = bindingState(tables, texts, 'text').state === 'one';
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
  const pickColor = (hex: string) => {
    const target = picked.current;
    const command = target === null ? null : pickedColorCommand(target, hex);
    return command !== null && run(command);
  };
  return (
    <Section legend="Text">
      {/* V81-U1: the text style the whole of each selected text follows. */}
      <Row>
        <span aria-hidden="true" style={{ fontSize: 11, opacity: 0.7 }}>
          Text style
        </span>
        <RowBinding
          binder={{ tables, run: bindRun }}
          nodes={texts}
          bindingKey="textStyle"
          label="Text style"
          testId="text-style"
          {...textStyleActions(tables, texts)}
        />
      </Row>
      <Row end>
        <Choice
          label="Text sizing"
          caption="Sizing"
          names={TEXT_SIZING_NAMES}
          value={choiceOf(commonOf(texts, (node) => node.sizing))}
          options={TEXT_SIZINGS}
          disabled={only === null}
          onChange={(sizing) => {
            if (only !== null) void run(textPropsCommand(only, { sizing }));
          }}
        />
        <Choice
          label="Text align"
          caption="Align"
          names={TEXT_ALIGN_NAMES}
          value={choiceOf(commonOf(texts, (node) => node.align))}
          options={TEXT_ALIGNS}
          disabled={only === null}
          onChange={(align) => {
            if (only !== null) void run(textPropsCommand(only, { align }));
          }}
        />
        <Choice
          label="Vertical align"
          caption="Vertical"
          names={TEXT_VERTICAL_ALIGN_NAMES}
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
        <TextField
          identity={fieldIdentity(texts)}
          label="Letter spacing"
          number={NUMBERS.letterSpacing}
          caption="Letter spacing"
          value={commonText(commonOf(texts, (node) => node.letterSpacing))}
          disabled={only === null}
          commit={(text) => {
            const letterSpacing = parseNumber(text, ...LETTER_SPACING_RANGE);
            if (letterSpacing === null || only === null) return false;
            return run(textPropsCommand(only, { letterSpacing }));
          }}
        />
        <TextField
          identity={fieldIdentity(texts)}
          label="Line height"
          number={NUMBERS.lineHeight}
          caption="Line height"
          value={commonText(commonOf(texts, (node) => node.lineHeight))}
          disabled={only === null}
          commit={(text) => {
            const lineHeight = parseNumber(text, ...LINE_HEIGHT_RANGE);
            if (lineHeight === null || only === null) return false;
            return run(textPropsCommand(only, { lineHeight }));
          }}
        />
        {/* V115-U2: the space between paragraphs, in page units. */}
        <TextField
          identity={fieldIdentity(texts)}
          label="Paragraph spacing"
          number={NUMBERS.paragraphSpacing}
          caption="Paragraph"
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
            aria-label="Truncate text"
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
          Truncate
        </label>
        <TextField
          identity={fieldIdentity(texts)}
          label="Max lines"
          number={NUMBERS.maxLines}
          caption="Max lines"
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
        />
      </Row>
      <Row end>
        <FontField
          identity={runIdentity}
          label="Font family"
          caption="Family"
          value={family.state === 'one' ? family.value : null}
          disabled={runsDisabled}
          document={document}
          onLeaveTextEdit={exitTextEdit}
          commit={(value) => setStyle({ family: value })}
        />
        <TextField
          identity={runIdentity}
          label="Font size"
          number={NUMBERS.fontSize}
          caption="Size"
          value={commonText(size)}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          commit={(text) => {
            const value = parseFontSize(text);
            return value !== null && setStyle({ size: value });
          }}
        />
      </Row>
      <Row end>
        <Choice
          label="Font weight"
          caption="Weight"
          value={weight.state === 'one' ? (`${weight.value}` as const) : null}
          options={TEXT_WEIGHTS}
          names={TEXT_WEIGHT_NAMES}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          onChange={(value) => void setStyle({ weight: Number(value) as TextWeight })}
        />
        {/* V115-U1: how the covered runs' characters are shown. */}
        <Choice
          label="Letter case"
          caption="Case"
          value={choiceOf(runStyle.case)}
          options={TEXT_CASE_OPTIONS}
          names={TEXT_CASE_NAMES}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          onChange={(value) => void setStyle({ case: value })}
        />
        <Choice
          label="Text type"
          caption="Type"
          names={PAINT_KIND_NAMES}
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
          binder={{ tables, run: bindRun }}
          nodes={texts}
          bindingKey="text"
          label="Text colour style"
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
              label="Text colour"
              caption="Colour"
              value={colorValue}
              disabled={runsDisabled}
              onLeaveTextEdit={exitTextEdit}
              commit={setColor}
            />
          )}
          <ColorWell
            label="Text colour picker"
            testId="text-colour-picker"
            value={colorValue}
            disabled={runsDisabled}
            textEdit={{ onLeave: exitTextEdit }}
            onOpen={openPicker}
            commit={pickColor}
          />
        </Row>
      )}
      {paintType === 'solid' && (
        <Swatches
          name="Text"
          testId="text"
          current={colorValue}
          disabled={runsDisabled}
          textEdit={{ onLeave: exitTextEdit }}
          pick={(hex) => void setColor(hex)}
        />
      )}
      {lead !== null && paintType === lead.kind && !colorBound && (
        <GradientControls
          prefix="Text"
          lower="text"
          lead={lead}
          paints={paints}
          identity={runIdentity}
          disabled={runsDisabled}
          onLeaveTextEdit={exitTextEdit}
          write={(paint) => setStyle({ color: paint })}
          edit={gradientEdit}
        />
      )}
    </Section>
  );
}

function ActionButton({ action, onRun }: { action: PropertyAction; onRun: () => void }) {
  return (
    <button type="button" onClick={onRun}>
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
  runAction: (action: PropertyAction) => void;
}) {
  const activePage = useActivePage();
  const components = useMemo(() => componentRows(document, activePage), [document, activePage]);
  const labels = useMemo(
    () => Object.fromEntries(components.map((row) => [row.id, row.label])),
    [components],
  );
  const section = symbolSection(document, selection);
  if (section === null) return null;
  const resetAll = resetAllAction(selection[0]!);
  if (section.kind === 'source') {
    return (
      <Section legend="Symbol">
        <Row>
          <ActionButton action={section.create} onRun={() => runAction(section.create)} />
        </Row>
      </Section>
    );
  }
  const instance = selection[0]!;
  return (
    <Section legend="Instance">
      {/* V101-S1: the instance's component; another one swaps it. */}
      <Row>
        <Choice
          label="Instance component"
          caption="Component"
          value={componentOfInstance(document, instance)}
          options={components.map((row) => row.id)}
          names={labels}
          format={(id) => labels[id] ?? id}
          onChange={(symbol) =>
            runAction({
              label: 'Swap component',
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
  run,
  binder = null,
  legend = 'Effects',
}: {
  document: DocumentV8;
  nodes: readonly NodeV8[];
  run: Run;
  /** V88-U1: for the `Effect style` row; null for a layer of an instance, which takes no style. */
  binder?: Binder | null;
  /** V-37: "Layer effects" for the focused layer of an instance. */
  legend?: string;
}) {
  const masked = nodes.some((node) => isMaskSource(document, node));
  const rows = effectRows(nodes);
  // The kinds the host projects (V-36 contract, section 6).
  const offered = useEditorQuery({ type: 'effectKinds' });
  return (
    <Section legend={legend}>
      {binder !== null && (
        <Row>
          <span aria-hidden="true" style={{ fontSize: 11, opacity: 0.7 }}>
            Effect style
          </span>
          <RowBinding
            binder={binder}
            nodes={nodes}
            bindingKey="effectStyle"
            label="Effect style"
            testId="effect-style"
            disabled={masked}
            {...effectStyleActions(binder.tables, nodes)}
          />
        </Row>
      )}
      <EffectAddButtons nodes={nodes} offered={offered} disabled={masked} run={run} />
      {masked && (
        <p data-testid="effects-mask-note" style={{ margin: '4px 0', opacity: 0.7 }}>
          A mask uses its shape only, so its effects do not show
        </p>
      )}
      {rows.map((row) => (
        <Fragment key={row.index}>
          <EffectRowFields nodes={nodes} row={row} offered={offered} disabled={masked} run={run} />
          {/* V109-C3: a spread on a layer that does not show it. */}
          {spreadIgnored(document, nodes, row) && (
            <p
              data-testid={`effect-${row.index}-spread-note`}
              style={{ margin: '0 0 4px', opacity: 0.7 }}
            >
              {SPREAD_IGNORED_NOTE}
            </p>
          )}
          {/* V-36 section 5.3: a nested background blur does not show. */}
          {backgroundBlurNested(document, nodes, row) && (
            <p
              data-testid={`effect-${row.index}-nested-note`}
              style={{ margin: '0 0 4px', opacity: 0.7 }}
            >
              {BACKGROUND_BLUR_NESTED_NOTE}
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

/**
 * V-34 section 6, V-78 section 5 (wrap and line gap): the "Auto layout" section for a selection
 * with frames or components (V125-C1): "+" when none has auto layout; otherwise direction, gap,
 * padding, main and cross alignment and "−", "mixed" where they differ. Each edit is one `setLayout`.
 */
function AutoLayoutSection({
  state,
  keymap,
  run,
  execute,
}: {
  state: AutoLayoutState;
  keymap: readonly KeyBinding[];
  run: Run;
  execute: (command: Command) => CommandResult;
}) {
  const identity = fieldIdentity(state.holders);
  const frames = state.frames.map((node) => node.id);
  if (state.holders.length === 0) {
    return (
      <Section legend="Auto layout">
        <button
          type="button"
          data-testid="auto-layout-add"
          title={withShortcut('Add auto layout', shortcutFor(keymap, 'addAutoLayout'))}
          onClick={() => void runAddAutoLayout(execute, frames)}
        >
          + Auto layout
        </button>
      </Section>
    );
  }
  const select = <T extends string>(
    label: string,
    testId: string,
    value: Common<T>,
    options: readonly T[],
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
            mixed
          </option>
        )}
        {options.map((option) => (
          <option key={option} value={option}>
            {ALIGN_LABELS[option] ?? option}
          </option>
        ))}
      </select>
    </Captioned>
  );
  return (
    <Section legend="Auto layout">
      <Row>
        <Toggle
          label="Direction"
          value={state.direction}
          options={[
            { value: 'horizontal', text: '→', testId: 'auto-layout-horizontal' },
            { value: 'vertical', text: '↓', testId: 'auto-layout-vertical' },
          ]}
          run={(direction) => void run(layoutPatchCommand(state, { direction }))}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <span aria-hidden="true" style={{ opacity: 0.6 }}>
            Gap
          </span>
          <TextField
            identity={identity}
            label="Gap"
            number={NUMBERS.gap}
            value={commonText(state.gap)}
            commit={(text) => {
              const command = gapCommand(state, text);
              return command !== null && run(command);
            }}
          />
        </label>
        <button
          type="button"
          data-testid="auto-layout-remove"
          aria-label="Remove auto layout"
          title={withShortcut('Remove auto layout', shortcutFor(keymap, 'removeAutoLayout'))}
          onClick={() =>
            void run({ type: 'removeAutoLayout', ids: state.holders.map((node) => node.id) })
          }
        >
          −
        </button>
      </Row>
      {state.wrap !== null && (
        <Row>
          <label>
            <input
              type="checkbox"
              aria-label="Wrap"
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
            Wrap
          </label>
          {state.lineGap !== null && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <span aria-hidden="true" style={{ opacity: 0.6 }}>
                Line gap
              </span>
              <TextField
                identity={identity}
                label="Line gap"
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
      <Row>
        {PADDING_SIDES.map((side, index) => (
          <label key={side} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <span aria-hidden="true" style={{ opacity: 0.6 }}>
              {side[0]!.toUpperCase()}
            </span>
            <TextField
              identity={identity}
              label={`Padding ${side}`}
              number={NUMBERS.padding}
              value={commonText(state.padding[index]!)}
              commit={(text) => {
                const command = paddingCommand(state, index, text);
                return command !== null && run(command);
              }}
            />
          </label>
        ))}
      </Row>
      <Row>
        {select(
          'Main alignment',
          'auto-layout-primary',
          state.primaryAlign,
          PRIMARY_ALIGNS,
          (primaryAlign) => ({ primaryAlign }),
        )}
        {select(
          'Cross alignment',
          'auto-layout-counter',
          state.counterAlign,
          COUNTER_ALIGNS,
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
  return (
    <Section legend="Position in layout">
      <Captioned caption="Placement">
        <select
          style={MENU_STYLE}
          aria-label="Placement"
          data-testid="layout-placement"
          data-mixed={value.state === 'one' ? undefined : 'true'}
          value={value.state === 'one' ? value.value : ''}
          onChange={(event) =>
            void run(placementCommand(nodes, event.currentTarget.value as Placement))
          }
        >
          {value.state !== 'one' && (
            <option value="" disabled>
              mixed
            </option>
          )}
          {(['auto', 'absolute'] as const).map((choice) => (
            <option key={choice} value={choice}>
              {PLACEMENT_LABELS[choice]}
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
  return (
    <Row>
      {(['horizontal', 'vertical'] as const).map((axis) => {
        const { value, choices } = state[axis];
        return (
          <Captioned key={axis} caption={axis === 'horizontal' ? 'Width' : 'Height'}>
            <select
              style={MENU_STYLE}
              aria-label={axis === 'horizontal' ? 'Width sizing' : 'Height sizing'}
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
                  mixed
                </option>
              )}
              {choices.map((choice) => (
                <option key={choice.value} value={choice.value} disabled={!choice.enabled}>
                  {SIZING_LABELS[choice.value]}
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
  runAction: (action: PropertyAction) => void;
}) {
  const properties = setProperties(document, set);
  const addVariant = addVariantAction(document, set);
  // A rename or a removal rewrites the variants, so the field drafts reset with their values.
  const identity = `${set.id} ${JSON.stringify(properties)}`;
  return (
    <Section legend="Properties">
      {properties.map((property, index) => (
        <div
          key={property.name}
          role="group"
          aria-label={`Property ${property.name}`}
          style={FIELDS_STYLE}
        >
          <TextField
            identity={identity}
            label={`Property ${index + 1} name`}
            caption="Name"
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
            aria-label={`Remove property ${property.name}`}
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
          Add property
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
  const section = variantFields(document, selection);
  if (section === null) return null;
  return (
    <Section legend="Variant properties">
      {section.fields.map((field) => (
        <label key={field.name} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span style={{ minWidth: 60 }}>{field.name}</span>
          <TextField
            identity={section.id}
            label={`Variant ${field.name}`}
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
  const dropdowns = variantDropdowns(document, id);
  if (dropdowns === null) return null;
  return (
    <Section legend="Variant">
      {dropdowns.map((dropdown) => (
        <VariantMenu
          key={dropdown.name}
          label={`Variant ${dropdown.name}`}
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
    <Section legend="Layers">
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
              aria-label={row.overridden ? `${row.name} (overridden)` : row.name}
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
                aria-label={`Layers of ${row.name}`}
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

/**
 * V122-U2: the component that a focused nested instance shows, and its variant when that is in a
 * set. A choice writes the `symbol` override of that instance.
 */
function NestedInstanceSection({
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
  runAction: (action: PropertyAction) => void;
}) {
  const activePage = useActivePage();
  const components = useMemo(() => componentRows(document, activePage), [document, activePage]);
  const shown = shownComponent(document, id, layer);
  if (shown === null) return null;
  const labels = Object.fromEntries(components.map((row) => [row.id, row.label]));
  const dropdowns = variantDropdowns(document, id, layer) ?? [];
  return (
    <Section legend="Nested instance">
      <Row>
        <Choice
          label="Layer component"
          caption="Component"
          value={componentOfSource(document, shown)}
          options={components.map((row) => row.id)}
          names={labels}
          format={(component) => labels[component] ?? component}
          onChange={(symbol) =>
            runAction({
              label: 'Swap component',
              command: overrideCommand(id, layer, { symbol }),
              selectResult: false,
            })
          }
        />
      </Row>
      {dropdowns.map((dropdown) => (
        <VariantMenu
          key={dropdown.name}
          label={`Layer variant ${dropdown.name}`}
          dropdown={dropdown}
          choose={(value) => {
            const command = layerVariantCommand(document, id, layer, dropdown.name, value);
            if (command !== null) void run(command);
          }}
        />
      ))}
    </Section>
  );
}

/** V77-N1: a layer colour field's placeholder, the paint's kind when it is no solid colour. */
const placeholderOf = (kind: PaintKind) =>
  kind === 'solid' ? {} : { none: PAINT_KIND_NAMES[kind] };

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
  runAction: (action: PropertyAction) => void;
}) {
  const editor = useEditor();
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
  const reset = resetLayerAction(id, layer);
  // The fields list the component's stored colours; an edit keeps the alpha and the stroke width
  // that the canvas shows, which are another mode's in a frame with a mode (V-138).
  const inPlace = shownPaint(document, id, paint.layer);
  const setFill = (hex: string) => {
    const command = fillOverrideCommand(id, paint.layer, inPlace.fill, hex);
    return command !== null && run(command);
  };
  const setStroke = (hex: string) => {
    const command = strokeOverrideCommand(id, paint.layer, inPlace.stroke, hex);
    return command !== null && run(command);
  };
  // The effects rows build node-level effect commands; they become overrides of the layer.
  const effectRun: Run = (command) => {
    const override = effectOverrideCommand(id, layer, node.effects, command);
    return override !== null && run(override);
  };
  return (
    <FieldOwner value={identity}>
      <Section legend="Layer overrides">
        <div role="group" aria-label={`Layer ${node.name}`} data-testid="layer-controls">
          <p style={{ margin: '0 0 4px' }}>{node.name}</p>
          {text !== null && (
            <label style={{ display: 'flex', flexDirection: 'column', marginBottom: 4 }}>
              <span style={{ fontSize: 11, opacity: 0.7 }}>Text</span>
              <textarea
                key={`${identity} ${text}`}
                aria-label="Layer text"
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
          {controls.fill && 'fills' in painted && painted.fills.length > 1 && (
            // A single-colour edit would replace every fill (V35-S5), as in the appearance panel.
            <p data-testid="layer-fill-multiple">Multiple fills</p>
          )}
          {singleFill && (
            <Row end>
              <TextField
                identity={`${identity} ${fill ?? paintKind(fillShown)}`}
                label="Layer fill colour"
                caption="Fill colour"
                value={fill}
                {...placeholderOf(paintKind(fillShown))}
                commit={setFill}
              />
              <ColorWell
                label="Layer fill colour picker"
                testId="layer-fill-picker"
                value={fill === null || fill === '' ? null : fill}
                commit={setFill}
              />
            </Row>
          )}
          {singleFill &&
            (isImagePaint(fillShown) ? (
              <>
                <ImageControls paints={[fillShown]} image={image} prefix="Layer fill" />
                <Row>
                  <button
                    type="button"
                    data-testid="layer-fill-remove"
                    onClick={() => void run(overrideCommand(id, paint.layer, { fills: [] }))}
                  >
                    Remove fill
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
                  Choose image…
                </button>
              </Row>
            ))}
          {controls.stroke && strokesOf(painted).length > 1 && (
            // V86-U2: one colour field cannot stand for several strokes, as for fills above.
            <p data-testid="layer-stroke-multiple">Multiple strokes</p>
          )}
          {controls.stroke && strokesOf(painted).length <= 1 && (
            <Row end>
              <TextField
                identity={`${identity} ${strokeText ?? ''} ${strokeKind}`}
                label="Layer stroke colour"
                caption="Stroke colour"
                value={strokeText}
                {...placeholderOf(strokeKind)}
                commit={setStroke}
              />
              <ColorWell
                label="Layer stroke colour picker"
                testId="layer-stroke-picker"
                value={strokeText === '' ? null : strokeText}
                commit={setStroke}
              />
            </Row>
          )}
          {controls.inner && (
            <Row end>
              <TextField
                identity={`${identity} ${node.opacity}`}
                label="Layer opacity"
                number={NUMBERS.opacity}
                caption="Opacity"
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
                  aria-label="Layer visible"
                  checked={node.visible}
                  onChange={() => void run(visibleOverrideCommand(id, layer, node.visible))}
                />{' '}
                visible
              </label>
            </Row>
          )}
          <Row>
            <ActionButton action={reset} onRun={() => runAction(reset)} />
          </Row>
        </div>
      </Section>
      {controls.inner && (
        <EffectsSection document={document} nodes={[node]} run={effectRun} legend="Layer effects" />
      )}
    </FieldOwner>
  );
}

/**
 * V-37 sections 6.1 and 6.2: "Combine as variants", a set's properties, a variant's value
 * fields and, for the target instance (the one selected, or under the selected group's focus),
 * its Variant dropdowns, Layers list and focused layer controls; with the component properties of
 * V-122 (V122-U3 to U5): a component's list, a layer's references and an instance's values.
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
  runAction: (action: PropertyAction) => void;
}) {
  const combine = combineAction(document, selection);
  const set = selectedSet(document, selection);
  const target = targetInstance(document, selection, focus);
  const layer = target !== null && focus?.instance === target ? focus.layer : null;
  return (
    <>
      {combine !== null && (
        <Section legend="Component">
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
 * edit is one `setNodeProps` of the whole list.
 */
function LayoutGridSection({ node, run }: { node: GridHolder; run: Run }) {
  const grids = node.layoutGrids ?? [];
  const send = (command: Command | null) => command !== null && run(command);
  return (
    <Section legend="Layout grid">
      <Row>
        {GRID_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            data-testid={`layout-grid-add-${type}`}
            onClick={() => void run(addGridCommand(node, type))}
          >
            + {type === 'grid' ? 'Grid' : type === 'columns' ? 'Columns' : 'Rows'}
          </button>
        ))}
      </Row>
      {grids.map((grid, index) => {
        const name = `Layout grid ${index + 1}`;
        const identity = `${node.id} ${index} ${JSON.stringify(grid)}`;
        const colour = colorHex(grid.color);
        return (
          <div
            key={index}
            role="group"
            aria-label={name}
            data-testid={`layout-grid-${index}`}
            data-type={grid.type}
            style={FIELDS_STYLE}
          >
            <input
              type="checkbox"
              aria-label={`${name} visible`}
              data-testid={`layout-grid-${index}-visible`}
              checked={grid.visible}
              onChange={() => void send(toggleGridCommand(node, index))}
            />
            <Choice
              label={`${name} type`}
              caption="Type"
              names={GRID_TYPE_NAMES}
              width={NARROW_FIELD}
              value={grid.type}
              options={GRID_TYPES}
              onChange={(type) => void send(gridTypeCommand(node, index, type))}
            />
            {grid.type !== 'grid' && (
              <Choice
                label={`${name} alignment`}
                caption="Alignment"
                names={GRID_ALIGN_NAMES[grid.type]}
                width={NARROW_FIELD}
                value={grid.align}
                options={GRID_ALIGNS}
                onChange={(align) => void send(gridAlignCommand(node, index, align))}
              />
            )}
            {gridNumberKeys(grid).map((key) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <span aria-hidden="true" style={{ opacity: 0.6 }}>
                  {GRID_NUMBER_LABELS[key]}
                </span>
                <TextField
                  identity={identity}
                  label={`${name} ${GRID_NUMBER_LABELS[key].toLowerCase()}`}
                  number={gridNumberRule(grid, key)}
                  value={gridNumberText(grid, key)}
                  commit={(text) => send(gridNumberCommand(node, index, key, text))}
                />
              </label>
            ))}
            <ColourPair>
              <TextField
                identity={identity}
                label={`${name} colour`}
                caption="Colour"
                width={72}
                value={colour}
                commit={(hex) => send(gridColorCommand(node, index, hex))}
              />
              <ColorWell
                label={`${name} colour picker`}
                testId={`layout-grid-${index}-colour-picker`}
                value={colour}
                commit={(hex) => send(gridColorCommand(node, index, hex))}
              />
            </ColourPair>
            <TextField
              identity={identity}
              label={`${name} opacity`}
              number={NUMBERS.opacity}
              caption="Opacity"
              suffix="%"
              width={NARROW_FIELD}
              value={gridOpacityText(grid)}
              commit={(text) => send(gridOpacityCommand(node, index, text))}
            />
            <button
              type="button"
              aria-label={`Remove ${name}`}
              title={`Remove ${name.toLowerCase()}`}
              data-testid={`layout-grid-${index}-remove`}
              onClick={() => void run(removeGridCommand(node, index))}
            >
              −
            </button>
          </div>
        );
      })}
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
  const target = booleanTarget(document, selection);
  const flatten = flattenAction(document, selection, keymap);
  if (target === null && flatten === null) return null;
  const sign = target?.type === 'change' ? booleanSign(editor.booleanState(target.id)) : null;
  return (
    <Section legend="Boolean">
      <Row>
        {target?.type === 'create' &&
          booleanActions(document, selection, keymap).map((action) => (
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
          <Captioned caption="Operation">
            <select
              style={MENU_STYLE}
              aria-label="Operation"
              data-testid="property-boolean-operation"
              value={target.op}
              onChange={(event) =>
                void run(booleanCommand(target, selection, event.currentTarget.value as BooleanOp))
              }
            >
              {BOOLEAN_OPS.map(([op, label]) => (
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
            title={withShortcut('Flatten', flatten.shortcut)}
            onClick={() => run(flatten.command)}
          >
            Flatten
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
  const zoom = useEditorSelector((snapshot) => snapshot.viewport.zoom);
  // The note shows until the selection or the document changes.
  const [note, setNote] = useState<{ selection: string; document: DocumentV8 } | null>(null);
  const { points, outline, simplify } = pathActions(document, selection, keymap, zoom);
  if (outline === null && simplify === null) return null;
  const key = JSON.stringify(selection);
  return (
    <Section legend="Path">
      <Row>
        {outline !== null && (
          <button
            type="button"
            data-testid="path-outline"
            title={withShortcut('Outline stroke', outline.shortcut)}
            onClick={() => bindRun(outline.command)}
          >
            Outline stroke
          </button>
        )}
        {simplify !== null && (
          <button
            type="button"
            data-testid="path-simplify"
            title={withShortcut('Simplify path', simplify.shortcut)}
            onClick={() => {
              const result = bindRun(simplify.command);
              setNote(result.ok && result.ids.length === 0 ? { selection: key, document } : null);
            }}
          >
            Simplify
          </button>
        )}
        {points !== null && (
          <span data-testid="path-points" style={{ opacity: 0.7 }}>
            {points === 1 ? '1 point' : `${points} points`}
          </span>
        )}
      </Row>
      {note !== null && note.selection === key && note.document === document && (
        <p data-testid="path-note" role="status" style={{ margin: '6px 0 0', opacity: 0.7 }}>
          {SIMPLIFY_NOTE}
        </p>
      )}
    </Section>
  );
}

/**
 * The transform, layer, line, constraint, text and symbol sections of the property panel
 * (MVP M8 contract, M8-R2 to M8-R5), without the appearance panel. Each section shows when a
 * selected node has its fields; a field is editable for one selected node and shows the common
 * value or "mixed", read-only, for several (the transform fields, V-25 slice 9, edit several); one committed edit is one command; a refused command
 * shows its code (`property-refusal`).
 */
export function PropertySections() {
  const execute = useEditorCommands();
  const selection = useSelection();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  const textEdit = useEditorSelector((snapshot) => snapshot.textEdit);
  const handles = useEditorQuery({ type: 'handles' });
  const page = useActivePage();
  const focus = useInstanceFocus();
  // A refusal shows only while the selection it was made on stays selected.
  const [refusal, setRefusal] = useState({ selection: '', text: '' });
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
    // V49-U1: a pending text node is not selected yet, but its style can already change.
    if (textEdit === null || textEdit.pending === null) return null;
    return (
      <Section legend="Text">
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
    );
  }
  const setStatus = (text: string) => setRefusal({ selection: key, text });
  const status = refusal.selection === key ? refusal.text : '';
  const run: Run = (command) => {
    const result = execute(command);
    setStatus(refusalText(result));
    return result.ok;
  };
  const bindRun: BindRun = (command) => {
    const result = execute(command);
    setStatus(refusalText(result));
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
  const limits = limitFields(document, nodes);
  const texts = textNodes(nodes);
  const gridHolder = layoutGridTarget(nodes);
  const modeRow = variableModeRow(document, nodes);
  const tables = tablesOfDocument(document, nodes[0]);
  return (
    <FieldOwner value={key}>
      <div style={{ fontSize: 13 }}>
        <TransformSection
          document={document}
          selection={selection}
          keymap={keymap}
          nodes={nodes}
          target={transformTarget(nodes, handles, page)}
          run={run}
          laidOut={laidOut}
        />
        <LayerSection nodes={nodes} run={run} />
        {modeRow !== null && <VariableModeSection row={modeRow} run={run} />}
        {lineNodes(nodes).length > 0 && <LineSection nodes={nodes} run={run} />}
        {constrained.length > 0 && (
          <ConstraintSection nodes={constrained} editable={nodes.length === 1} run={run} />
        )}
        {texts.length > 0 && (
          <TextSection
            texts={texts}
            editable={nodes.length === 1}
            textEdit={textEdit}
            run={run}
            exitTextEdit={exitTextEdit}
            document={document}
            tables={tables}
            bindRun={bindRun}
          />
        )}
        {autoLayout !== null && (
          <AutoLayoutSection state={autoLayout} keymap={keymap} run={run} execute={execute} />
        )}
        {placement !== null && <PlacementSection nodes={nodes} value={placement} run={run} />}
        {(resizing !== null || limits !== null) && (
          <Section legend="Resizing">
            {resizing !== null && <SizingSelects state={resizing} run={run} />}
            {limits !== null && <LimitFields nodes={nodes} fields={limits} run={run} />}
          </Section>
        )}
        <EffectsSection
          document={document}
          nodes={nodes}
          run={run}
          binder={{ tables, run: bindRun }}
        />
        {gridHolder !== null && <LayoutGridSection node={gridHolder} run={run} />}
        <BooleanSection document={document} selection={selection} keymap={keymap} run={run} />
        <PathSection document={document} selection={selection} keymap={keymap} bindRun={bindRun} />
        <SymbolSection
          document={document}
          selection={selection}
          runAction={(action) => setStatus(refusalText(runPropertyAction(execute, action)))}
        />
        <VariantSections
          document={document}
          selection={selection}
          focus={focus}
          run={run}
          runAction={(action) => setStatus(refusalText(runPropertyAction(execute, action)))}
        />
        {status !== '' && (
          <p data-testid="property-refusal" role="status" style={{ color: '#b00' }}>
            {status}
          </p>
        )}
      </div>
    </FieldOwner>
  );
}

/**
 * The property panel (MVP M8 contract, section 7.3): the align and distribute buttons (V-42),
 * the sides of a polygon or the arc of an ellipse (V131-L1),
 * the appearance panel as a section of the right column (M8-R1, `AppearancePanel` with
 * `layout="section"`), then `PropertySections`
 * (M8-R2 to M8-R5). A host that needs the appearance panel alone, as `?bench=1` does (M8-N5),
 * renders `AppearancePanel`.
 */
export function PropertyPanel() {
  countRender('properties');
  return (
    <section aria-label="Properties" data-testid="property-panel">
      <AlignSection />
      <ShapeSection />
      <AppearancePanel layout="section" />
      <PropertySections />
      <CanvasSection />
    </section>
  );
}
