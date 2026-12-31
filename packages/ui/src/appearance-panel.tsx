import {
  useEditor,
  useEditorSelector,
  type FillPaint,
  type ImageAdjust,
  type ImageAsset,
  type BlendMode,
  type Command,
  type ContainerBlendMode,
  type Fill,
  type NodeV8,
  type Paint,
  type Gradient,
  type GradientEditState,
  type Stroke,
  type StrokePatch,
  type StrokeSide,
  type StyleProps,
} from '@vector-studio/react';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  addStop,
  adjustCommand,
  adjustText,
  changedColour,
  colorHex,
  common,
  cropZoomCommand,
  dashPatch,
  dashText,
  fillPaintOf,
  idsTaking,
  IMAGE_ADJUST_VALUES,
  IMAGE_SCALE_MODES,
  imageModeCommand,
  imageScaleModeNames,
  imageThumbnailBlob,
  isGradient,
  isImagePaint,
  isSolid,
  leadGradient,
  leadImage,
  linearAngle,
  linearTransform,
  numberText,
  offersCrop,
  PANEL_MAX_STOPS,
  paintForKind,
  paintInlineName,
  paintKind,
  paintKindNames,
  paintName,
  paintSlug,
  parseDash,
  parseHex,
  parseNumber,
  radiiFor,
  radiiOf,
  removeStop,
  smoothingOf,
  solidFromHex,
  strokeOf,
  styleCommand,
  takesStrokeAlign,
  tileScaleCommand,
  tileScaleText,
  toDegrees,
  toRadians,
  withSpread,
  withStop,
  GRADIENT_KINDS,
  type Common,
  type ImageOwner,
  type PaintKind,
  type PaintOwner,
} from './appearance-model.js';
import type { ColourChange } from './colour-picker.js';
import { ColorWell, Swatches, textEditButton } from './color-controls.js';
import {
  ButtonGroup,
  Captioned,
  Choice,
  NARROW_FIELD,
  FieldOwner,
  GRID_CELL,
  GRID_INPUT,
  GRID_STYLE,
  HeadingLine,
  PlainFields,
  Row,
  ROW_STYLE,
  Section,
  TextField,
} from './fields.js';
import { useControlKeys } from './field-keys.js';
import { usePanelCommands } from './label-drag.js';
import { NUMBERS, stopOffsetRule } from './number-input.js';
import { ImageAdjustFilter } from './image-adjust.js';
import { chooseImageAsset } from './image-choice.js';
import {
  addFillCommand,
  BLEND_GROUPS,
  blendCommand,
  blendCommon,
  fillHolders,
  fillView,
  modelIndex,
  moveFillCommand,
  offersPassThrough,
  PANEL_MAX_FILLS,
  parsePercent,
  percentText,
  removeFillCommand,
  replaceFillsCommand,
  setFillCommand,
  singleFillCommand,
} from './fill-model.js';
import { editsGradient, gradientEditTarget } from './gradient-model.js';
import { Icon } from './icons.js';
import { useMessages, useMessageTable } from './locale.js';
import { optionNames } from './messages.js';
import { PickerHost } from './picker-host.js';
import { countRender } from './render-probe.js';
import {
  addStrokeCommand,
  moveStrokeCommand,
  PANEL_MAX_STROKES,
  removeStrokeCommand,
  replaceStrokesCommand,
  setStrokeCommand,
  SIDE_CHOICES,
  sideChoicePatch,
  sidesView,
  strokeHolders,
  strokeView,
  strokeWidthPatch,
} from './stroke-model.js';
import {
  BindingChip,
  RowBinding,
  wellBinding,
  type Binder,
  type BindRun,
} from './style-controls.js';
import { bindingState, tablesOfDocument, type BindingState } from './styles-model.js';

// MVP M8 contract, M8-R1 (M8-U5): the M4 appearance panel, moved from next-host's
// `src/m4-appearance-panel.tsx` with its behavior, roles, names and test IDs unchanged (M8-Q11
// (a)); its field controls are in fields.tsx. `layout` chooses the 17a2b0a aside (300 px
// wide, `maxHeight` 640, scrolling, without V-62's visible names), which `?bench=1` keeps (M8-N5),
// or a section of the right column without its own size or scroller (M8-N3), with the names.
//
// M4-U4 (MVP M4 contract, section 8): the appearance panel beside the canvas. It acts on the
// selection through public commands only: one committed change is one `setStyle` command and one
// undo step. Text fields commit on Enter and blur, the opacity slider on `change`, with no live
// preview during a drag (M4-Q13 (a)); selects, the stroke checkbox and the buttons commit on
// their one action. Mixed values show as "mixed" and are replaced by the edited value. Invalid
// input marks the field `aria-invalid` and sends nothing. Every control is found by its role and
// its accessible name (`aria-label`).

/** Runs one `setStyle`; false when the editor refused it (the panel shows its code). */
type Commit = (style: StyleProps, ids?: readonly string[]) => boolean;

/** The least width of the "Type" menu in px that shows "Diamond gradient" uncut (V146-R4). */
const GRADIENT_TYPE = 144;

/** The buttons after "Type": with a chip they leave its line together (V146-R4). */
const BOUND = { ...ROW_STYLE, minWidth: 0 } as const;
const UNBOUND = { display: 'contents' } as const;

/**
 * The paint controls of the fill or the stroke paint: kind, then the colour and alpha of a solid,
 * or the stops, the linear angle and the spread of a gradient.
 */
function PaintControls({
  owner,
  paints,
  kinds,
  command,
  run,
  binder,
  nodes,
  image,
  place = '0/1',
  editGradient,
  actions,
}: {
  owner: PaintOwner;
  /** The paints of the nodes the controls write (V-32: a fill may be an image paint). */
  paints: readonly (FillPaint | null)[];
  kinds: readonly PaintKind[];
  /** The command that writes a paint, none for null; null when there is none. */
  command: (paint: Paint | null) => Command | null;
  /** Runs one command; false for null and when the editor refused it (the panel shows its code). */
  run: (command: Command | null) => boolean;
  /**
   * The style and variable binder (V-39 U2); absent for a lower fill row, since a `fill` binding
   * holds the top fill's paint (V-35 with V-39).
   */
  binder?: Binder;
  /** The nodes the controls write, in `paints` order (V-39 U2). */
  nodes: readonly NodeV8[];
  /** The paint's index and the number of paints: what an open picker belongs to (V149-P6). */
  place?: string;
  /** V32-H3: the fill's image controls; absent for the stroke, which takes no image. */
  image?: ImageSupport;
  /** V91-U2: "Edit on canvas" of the gradient. */
  editGradient?: GradientToggle | undefined;
  /** V146-R4: the buttons after the style button. */
  actions?: ReactNode;
}) {
  const messages = useMessageTable();
  const t = useMessages();
  const name = paintName(owner, messages);
  const write = (paint: Paint | null) => run(command(paint));
  const kindValue = useMemo(() => {
    const values = new Set(paints.map(paintKind));
    return values.size === 1 ? [...values][0]! : null;
  }, [paints]);
  const sameText = (read: (paint: FillPaint | null) => string | null) => {
    const values = new Set(paints.map(read));
    return values.size === 1 ? [...values][0]! : null;
  };
  const slug = paintSlug(owner);
  const lead = leadGradient(paints);
  const kind = kindValue;
  const hexValue = sameText((paint) => (isSolid(paint) ? colorHex(paint) : null));
  const solids = new Set(paints.map((paint) => (isSolid(paint) ? paint.a : null)));
  const sameAlpha = solids.size === 1 ? [...solids][0]! : null;
  const bindingKey = owner.kind === 'fill' ? 'fill' : 'stroke';
  // U2: a row bound to one style or variable shows it in place of the hex and alpha fields.
  const plain = useContext(PlainFields);
  const binding =
    binder === undefined ? 'none' : bindingState(binder.tables, nodes, bindingKey).state;
  const bound = binding === 'one';
  const buttons = (
    <>
      {binder !== undefined && (
        <RowBinding
          binder={binder}
          nodes={nodes}
          bindingKey={bindingKey}
          label={t('paint.styleOf', { name })}
          testId={slug}
          paint={
            paints.find((paint): paint is Paint => paint !== null && !isImagePaint(paint)) ?? null
          }
        />
      )}
      {actions}
    </>
  );
  return (
    <>
      <Row end>
        <Choice
          label={t('paint.typeOf', { name })}
          caption={t('field.type')}
          names={paintKindNames(messages)}
          {...(lead === null ? {} : { width: GRADIENT_TYPE })}
          value={kind}
          options={kinds}
          format={(option) => t(`aside.${option}`)}
          onChange={(next) => {
            // An image needs a file: the chooser opens, and the choice writes the fill.
            if (next === 'image') {
              image?.choose();
              return;
            }
            const first = paints.find((paint) => paint !== null) ?? null;
            void write(paintForKind(next, first));
          }}
        />
        {plain ? buttons : <span style={binding === 'none' ? UNBOUND : BOUND}>{buttons}</span>}
      </Row>
      {kind === 'solid' && (
        <Row end>
          <ColorWell
            label={t('paint.pickerOf', { name })}
            name={t('paint.colourOf', { name })}
            testId={`${slug}-colour-picker`}
            target={place}
            value={hexValue}
            alpha={sameAlpha}
            command={(change) => {
              const color = changedColour(change, paints.find(isSolid));
              return color === null ? null : command(color);
            }}
            run={run}
            {...(binder === undefined ? {} : { binding: wellBinding(binder, nodes, bindingKey) })}
            screenPick={plain}
          />
          {!bound && (
            <>
              <TextField
                label={t('paint.colourOf', { name })}
                caption={t('field.colour')}
                width={NARROW_FIELD}
                value={hexValue}
                commit={(text) => {
                  const first = paints.find(isSolid);
                  const alpha = first === undefined ? 1 : first.a;
                  const color = parseHex(text, alpha);
                  if (color === null) return false;
                  return write(color);
                }}
              />
              <AlphaField
                label={t('paint.alphaOf', { name })}
                value={sameAlpha}
                commit={(alpha) => {
                  const color = changedColour({ alpha }, paints.find(isSolid));
                  return color !== null && write(color);
                }}
              />
            </>
          )}
        </Row>
      )}
      {/* V149-D5: beside a well the palette is in its picker. */}
      {(plain || kind !== 'solid') && !paints.some(isGradient) && (
        <Swatches
          name={name}
          testId={slug}
          current={kind === 'solid' ? hexValue : null}
          pick={(hex) => {
            const color = solidFromHex(hex, paints);
            if (color !== null) void write(color);
          }}
        />
      )}
      {kind === 'image' && image !== undefined && (
        <ImageControls owner={owner} paints={paints} image={image} />
      )}
      {lead !== null && kind === lead.kind && (
        <GradientControls
          owner={owner}
          lead={lead}
          paints={paints}
          command={command}
          run={run}
          place={place}
          edit={editGradient}
        />
      )}
    </>
  );
}

/** The least widths in px of a stop's offset and hex text: with its well the stop stays on one line. */
const STOP_OFFSET = 44;
const STOP_COLOUR = 64;

/** V149-W4: an alpha in percent; the Appearance aside keeps its number from 0 to 1. */
export function AlphaField({
  value,
  commit,
  ...field
}: {
  label: string;
  /** Null when mixed. */
  value: number | null;
  commit: (alpha: number) => boolean;
  testId?: string;
  identity?: string;
  disabled?: boolean;
  onLeaveTextEdit?: () => void;
}) {
  const plain = useContext(PlainFields);
  const t = useMessages();
  return (
    <TextField
      {...field}
      number={plain ? NUMBERS.alpha : NUMBERS.opacity}
      caption={t('field.alpha')}
      suffix="%"
      width={NARROW_FIELD}
      value={value === null ? null : plain ? numberText(value) : percentText(value)}
      commit={(text) => {
        const alpha = plain ? parseNumber(text, 0, 1) : parsePercent(text);
        return alpha !== null && commit(alpha);
      }}
    />
  );
}

/** V91-U2: "Edit on canvas" of one gradient; `active` while the canvas has its handles. */
export type GradientToggle = Readonly<{ active: boolean; toggle: () => void }>;

/** The toggle of the gradient `target` names, which `run` enters or leaves; none for null. */
export function gradientToggle(
  target: GradientEditState | null,
  state: GradientEditState | null,
  run: (command: Command) => unknown,
): GradientToggle | undefined {
  if (target === null) return undefined;
  const active = editsGradient(state, target);
  return {
    active,
    toggle: () =>
      void run(active ? { type: 'exitGradientEdit' } : { type: 'enterGradientEdit', ...target }),
  };
}

/** What a fill or stroke row needs for its gradient's toggle: that of the one at `index`. */
type GradientToggles = (kind: 'fill' | 'stroke', index: number) => GradientToggle | undefined;

/** What the fill's image controls need (V32-H3). */
export type ImageSupport = Readonly<{
  /** The nodes the image fill commands address. */
  ids: readonly string[];
  /** The document's image table, for the thumbnail. */
  images: Readonly<Record<string, ImageAsset>> | undefined;
  /** Opens the file chooser and sets the chosen image as the fill; call it from a click. */
  choose: () => void;
  /** Runs a command; false when the editor refused it (the panel shows its code). */
  run: (command: Command) => boolean;
  /** V83-U2: "Crop image", where crop mode takes the node; `active` while it is on. */
  crop?: Readonly<{ active: boolean; toggle: () => void }>;
}>;

/**
 * The object URL of image `key`'s thumbnail, made when the table entry changes and revoked when
 * it does or the panel unmounts; null until then (an object URL needs an effect, so the first
 * render and a server render have none).
 */
function useThumbnailUrl(
  images: Readonly<Record<string, ImageAsset>> | undefined,
  key: string | null,
): string | null {
  const entry = key === null || images === undefined ? undefined : images[key];
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const blob = key === null ? null : imageThumbnailBlob(images, key);
    if (blob === null || typeof URL.createObjectURL !== 'function') {
      setUrl(null);
      return undefined;
    }
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
    // The entry is the data the blob is made from; `images` itself changes with every edit.
  }, [entry, key]);
  return url;
}

/** The small picture of an image fill, in the panel with the fill's adjustments (V134-P3). */
function Thumbnail({
  testId,
  alt,
  src,
  adjust,
}: {
  testId: string;
  alt: string;
  src: string | null;
  adjust: ImageAdjust | undefined;
}) {
  const plain = useContext(PlainFields);
  const id = useId();
  const background = '#8883';
  const filter = adjust === undefined ? {} : { filter: `url("#${id}")` };
  const picture = (
    <img
      data-testid={testId}
      alt={alt}
      src={src ?? undefined}
      width={32}
      height={32}
      style={{ objectFit: 'contain', ...(plain ? { background } : filter) }}
    />
  );
  if (plain) return picture;
  // The backdrop is not the image's own element, whose filter would change it too.
  return (
    <span style={{ display: 'flex', background }}>
      {adjust !== undefined && (
        <svg aria-hidden="true" width={0} height={0} style={{ position: 'absolute' }}>
          <ImageAdjustFilter id={id} adjust={adjust} />
        </svg>
      )}
      {picture}
    </span>
  );
}

/** The top fill's image controls have names without "Fill". */
const isFirstFill = (owner: ImageOwner) => owner.kind === 'fill' && owner.position === 0;

/**
 * The image fill's controls (V32-H3): a thumbnail of the first selected image, "Choose image…",
 * the scale mode and, for Tile, the scale in percent (100 is the image's own size). For Fill
 * (V83-U2) the zoom in percent, "Crop image" and, with a crop, "Reset crop". Then the adjustments
 * (V134-P1), except in the aside.
 */
export function ImageControls({
  owner,
  paints,
  image,
}: {
  owner: ImageOwner;
  paints: readonly (FillPaint | null)[];
  image: ImageSupport;
}) {
  const plain = useContext(PlainFields);
  const messages = useMessageTable();
  const t = useMessages();
  const name = paintName(owner, messages);
  const slug = paintSlug(owner);
  const modeNames = imageScaleModeNames(messages);
  const lead = leadImage(paints);
  const modes = new Set(paints.map((paint) => (isImagePaint(paint) ? paint.scaleMode : null)));
  const scales = new Set(paints.map((paint) => (isImagePaint(paint) ? paint.scale : null)));
  const mode = modes.size === 1 ? [...modes][0]! : null;
  const crops = paints.map((paint) => (isImagePaint(paint) ? paint.crop : undefined));
  const zooms = new Set(crops.map((crop) => crop?.zoom ?? 1));
  const src = useThumbnailUrl(image.images, lead?.image ?? null);
  return (
    <>
      <Row>
        {lead !== null && Object.hasOwn(image.images ?? {}, lead.image) && (
          <Thumbnail
            testId={`${slug}-image-thumbnail`}
            alt={t('image.of', { name })}
            src={src}
            adjust={lead.adjust}
          />
        )}
        <button type="button" data-testid={`${slug}-image-choose`} onClick={() => image.choose()}>
          {t('image.choose')}
        </button>
      </Row>
      <Row end>
        <Choice
          label={t('image.scaleModeOf', { name })}
          caption={t('image.scaleMode')}
          value={mode}
          options={IMAGE_SCALE_MODES}
          format={(option) => modeNames[option]}
          onChange={(next) => void image.run(imageModeCommand(image.ids, next))}
        />
        {mode === 'tile' && (
          <TextField
            label={isFirstFill(owner) ? t('image.tileScale') : t('image.tileScaleOf', { name })}
            number={NUMBERS.tileScale}
            caption={t('image.tileScale')}
            suffix="%"
            value={scales.size === 1 ? tileScaleText([...scales][0]!) : null}
            commit={(text) => {
              const command = tileScaleCommand(image.ids, text);
              return command !== null && image.run(command);
            }}
          />
        )}
        {mode === 'fill' && (
          <TextField
            label={isFirstFill(owner) ? t('image.zoomName') : t('image.zoomOf', { name })}
            number={NUMBERS.imageZoom}
            caption={t('image.zoom')}
            suffix="%"
            value={zooms.size === 1 ? tileScaleText([...zooms][0]!) : null}
            commit={(text) => {
              const command = cropZoomCommand(image.ids, text);
              return command !== null && image.run(command);
            }}
          />
        )}
        {plain && (mode === 'tile' || mode === 'fill') && <span aria-hidden>%</span>}
      </Row>
      {mode === 'fill' &&
        (image.crop !== undefined || crops.some((crop) => crop !== undefined)) && (
          <Row>
            {image.crop !== undefined && (
              <button
                type="button"
                data-testid={`${slug}-image-crop`}
                aria-pressed={image.crop.active}
                onClick={image.crop.toggle}
              >
                {image.crop.active ? t('paint.done') : t('image.crop')}
              </button>
            )}
            {crops.some((crop) => crop !== undefined) && (
              <button
                type="button"
                data-testid={`${slug}-image-crop-reset`}
                onClick={() =>
                  void image.run({ type: 'setImagePaint', ids: [...image.ids], crop: null })
                }
              >
                {t('image.resetCrop')}
              </button>
            )}
          </Row>
        )}
      {!plain && <AdjustControls owner={owner} paints={paints} image={image} />}
    </>
  );
}

/**
 * V134-P1: the adjustments of the selected images, in percent (0 leaves the image as it is), and
 * "Reset adjustments".
 */
function AdjustControls({
  owner,
  paints,
  image,
}: {
  owner: ImageOwner;
  paints: readonly (FillPaint | null)[];
  image: ImageSupport;
}) {
  const t = useMessages();
  const name = paintName(owner, useMessageTable());
  const first = isFirstFill(owner);
  const adjusts = paints.map((paint) => (isImagePaint(paint) ? paint.adjust : undefined));
  return (
    <div
      role="group"
      aria-label={first ? t('image.adjustments') : t('image.adjustmentsOf', { name })}
      style={{ marginTop: 8 }}
    >
      <span aria-hidden="true">{t('image.adjust')}</span>
      <Row end>
        {IMAGE_ADJUST_VALUES.map((key) => {
          const values = new Set(adjusts.map((adjust) => adjust?.[key] ?? 0));
          const value = t(`image.inline.${key}`);
          return (
            <TextField
              key={key}
              label={
                first
                  ? t('image.adjustValue', { value })
                  : t('image.adjustValueOf', { name, value })
              }
              number={NUMBERS.imageAdjust}
              caption={t(`image.value.${key}`)}
              suffix="%"
              value={values.size === 1 ? adjustText([...values][0]!) : null}
              commit={(text) => {
                const command = adjustCommand(image.ids, key, text);
                return command !== null && image.run(command);
              }}
            />
          );
        })}
      </Row>
      <Row>
        <button
          type="button"
          data-testid={`${paintSlug(owner)}-image-adjust-reset`}
          disabled={adjusts.every((adjust) => adjust === undefined)}
          onClick={() =>
            void image.run({ type: 'setImagePaint', ids: [...image.ids], adjust: null })
          }
        >
          {t('image.resetAdjustments')}
        </button>
      </Row>
    </div>
  );
}

/**
 * The stop rows, "add stop", "Edit on canvas", the linear angle and the spread of the selected
 * gradients. For a text's runs (V85-U2) the fields belong to the text edit focus target, as `TextField`'s.
 */
export function GradientControls({
  owner,
  lead,
  paints,
  command,
  run,
  place = '',
  identity,
  disabled = false,
  onLeaveTextEdit,
  edit,
}: {
  owner: PaintOwner;
  lead: Gradient;
  paints: readonly (FillPaint | null)[];
  /** As those of the paint controls. */
  command: (paint: Paint) => Command | null;
  run: (command: Command | null) => boolean;
  /** What the gradient belongs to, for an open picker of a stop (V149-P6). */
  place?: string;
  /** As `TextField`'s, for every field. */
  identity?: string;
  disabled?: boolean;
  onLeaveTextEdit?: () => void;
  edit?: GradientToggle | undefined;
}) {
  const plain = useContext(PlainFields);
  const messages = useMessageTable();
  const t = useMessages();
  const name = paintName(owner, messages);
  const inline = paintInlineName(owner, messages);
  const write = (paint: Paint) => run(command(paint));
  // V91-U3: the stop a key has just removed. The focus moves before the browser sees it lost.
  const removed = useRef<number | null>(null);
  const removeButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const addButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const index = removed.current;
    if (index === null) return;
    removed.current = null;
    const last = lead.stops.length - 1;
    const next = last < 1 ? addButton.current : removeButtons.current[Math.min(index, last)];
    next?.focus();
  }, [lead]);
  // A held Enter would click whatever button the focus has moved to.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  };
  const field = {
    disabled,
    ...(identity === undefined ? {} : { identity }),
    ...(onLeaveTextEdit === undefined ? {} : { onLeaveTextEdit }),
  };
  const button = onLeaveTextEdit === undefined ? {} : textEditButton(onLeaveTextEdit);
  // A field shows its common value over the selected gradients, or mixed.
  const gradients = paints.filter(isGradient);
  const same = (read: (gradient: Gradient) => string) => {
    const values = new Set(gradients.map(read));
    return values.size === 1 ? [...values][0]! : null;
  };
  const alphaOf = (index: number) => {
    const alphas = new Set(gradients.map((gradient) => gradient.stops[index]?.color.a));
    return alphas.size === 1 ? ([...alphas][0] ?? null) : null;
  };
  const sameCount = new Set(gradients.map((gradient) => gradient.stops.length)).size === 1;
  return (
    <>
      {sameCount &&
        lead.stops.map((stop, index) => {
          const n = index + 1;
          return (
            <Row key={index} end>
              <TextField
                {...field}
                label={t('paint.stopOffsetOf', { name, n })}
                number={stopOffsetRule(lead.stops, index)}
                caption={t('paint.stop', { n })}
                width={STOP_OFFSET}
                value={same((gradient) => numberText(gradient.stops[index]!.offset))}
                commit={(text) => {
                  const offset = parseNumber(text, 0, 1);
                  if (offset === null) return false;
                  return write(withStop(lead, index, { offset }));
                }}
              />
              {/* V149-W2: the picker has the screen eyedropper, so the row stays on one line. */}
              {!plain && (
                <ColorWell
                  label={t('paint.stopPickerOf', { name, n })}
                  name={t('paint.stopColourOf', { name, n })}
                  testId={`${paintSlug(owner)}-stop-${n}-colour-picker`}
                  target={`${place} ${lead.stops.length}`}
                  value={same((gradient) => colorHex(gradient.stops[index]!.color))}
                  alpha={alphaOf(index)}
                  disabled={disabled}
                  screenPick={false}
                  {...(onLeaveTextEdit === undefined
                    ? {}
                    : { textEdit: { onLeave: onLeaveTextEdit } })}
                  command={(change: ColourChange) => {
                    const color = changedColour(change, stop.color);
                    return color === null ? null : command(withStop(lead, index, { color }));
                  }}
                  run={run}
                />
              )}
              <TextField
                {...field}
                label={t('paint.stopColourOf', { name, n })}
                caption={t('field.colour')}
                width={STOP_COLOUR}
                value={same((gradient) => colorHex(gradient.stops[index]!.color))}
                commit={(text) => {
                  const color = parseHex(text, stop.color.a);
                  if (color === null) return false;
                  return write(withStop(lead, index, { color }));
                }}
              />
              <AlphaField
                {...field}
                label={t('paint.stopAlphaOf', { name, n })}
                value={alphaOf(index)}
                commit={(a) => write(withStop(lead, index, { color: { ...stop.color, a } }))}
              />
              <button
                type="button"
                {...button}
                ref={(element) => {
                  removeButtons.current[index] = element;
                }}
                aria-label={t('paint.removeStop', { name: inline, n })}
                disabled={disabled || lead.stops.length <= 1}
                onKeyDown={onKeyDown}
                onClick={(event) => {
                  // A click made by a key has detail 0.
                  if (event.detail === 0) removed.current = index;
                  if (!write(removeStop(lead, index))) removed.current = null;
                }}
              >
                −
              </button>
            </Row>
          );
        })}
      <Row end>
        <button
          type="button"
          {...button}
          ref={addButton}
          aria-label={t('paint.addStopTo', { name: inline })}
          disabled={disabled || lead.stops.length >= PANEL_MAX_STOPS}
          onKeyDown={onKeyDown}
          onClick={() => void write(addStop(lead))}
        >
          {t('paint.addStop')}
        </button>
        {edit !== undefined && (
          <button
            type="button"
            {...button}
            aria-label={t(edit.active ? 'paint.doneOf' : 'paint.editOnCanvasOf', { name: inline })}
            aria-pressed={edit.active}
            data-testid={`${paintSlug(owner)}-gradient-edit`}
            disabled={disabled}
            onKeyDown={onKeyDown}
            onClick={edit.toggle}
          >
            {t(edit.active ? 'paint.done' : 'paint.editOnCanvas')}
          </button>
        )}
        {lead.kind === 'linear' && (
          <TextField
            {...field}
            label={t('paint.angleOf', { name })}
            number={NUMBERS.any}
            caption={t('paint.angle')}
            width={NARROW_FIELD}
            value={same((gradient) =>
              gradient.kind === 'linear'
                ? numberText(toDegrees(linearAngle(gradient.transform)))
                : '',
            )}
            commit={(text) => {
              const degrees = parseNumber(text);
              if (degrees === null) return false;
              return write({ ...lead, transform: linearTransform(toRadians(degrees)) });
            }}
          />
        )}
        {/* V133-P3: it changes nothing in an angular gradient. */}
        {lead.kind !== 'angular' && (
          <Choice
            {...(onLeaveTextEdit === undefined ? {} : { onLeaveTextEdit })}
            disabled={disabled}
            label={t('paint.spreadOf', { name })}
            caption={t('paint.spread')}
            names={optionNames(messages, 'paint.spread', SPREADS)}
            format={(option) => t(`aside.${option}`)}
            width={NARROW_FIELD}
            value={same((gradient) => gradient.spread) as Gradient['spread'] | null}
            options={SPREADS}
            onChange={(spread) => void write(withSpread(lead, spread))}
          />
        )}
      </Row>
    </>
  );
}

/** A field's text for a number, null for a mixed one. */
const shownNumber = (value: number | null) => (value === null ? null : numberText(value));

/**
 * The fields of one stroke of each of `nodes` (section 8): paint, width, position, sides, cap, join,
 * miter limit and dash, two or three to a line (V146-R5, V167-P1). `position` is its display position, 0 on top.
 */
function StrokeFields({
  nodes,
  strokes,
  position,
  count = 1,
  command,
  run,
  binder,
  editGradient,
}: {
  nodes: readonly NodeV8[];
  /** The strokes the fields write, in `nodes` order; at least one. */
  strokes: readonly Stroke[];
  position: number;
  /** How many strokes each node has. */
  count?: number;
  /** The command that patches the stroke of `nodes`, or of the nodes given. */
  command: (value: StrokePatch, nodes?: readonly NodeV8[]) => Command;
  run: (command: Command | null) => boolean;
  /** Absent for a stroke above the bottom one, which takes no binding (V86-S4). */
  binder?: Binder;
  editGradient?: GradientToggle | undefined;
}) {
  const patch = (value: StrokePatch, only?: readonly NodeV8[]) => run(command(value, only));
  const same = (read: (stroke: Stroke) => string) => {
    const values = new Set(strokes.map(read));
    return values.size === 1 ? [...values][0]! : null;
  };
  const plain = useContext(PlainFields);
  const messages = useMessageTable();
  const t = useMessages();
  const owner: PaintOwner = { kind: 'stroke', position };
  const name = paintName(owner, messages);
  const aside = (option: StrokeOption) => t(`aside.${option}`);
  const lead = strokes[0]!;
  const sides = sidesView(nodes, strokes);
  // V167-P3: no variable where every side of every layer has a width of its own.
  const widthBinder = sides.bindable ? binder : undefined;
  const bound: BindingState =
    widthBinder === undefined
      ? { state: 'none' }
      : bindingState(widthBinder.tables, nodes, 'strokeWidth');
  // V71-U1: the layers whose stroke can lie on one side of the edge.
  const placed = nodes.filter(takesStrokeAlign);
  const positions = new Set(
    strokes.filter((_, i) => placed.includes(nodes[i]!)).map((stroke) => stroke.align ?? 'center'),
  );
  const width = (
    <TextField
      label={t('stroke.widthOf', { name })}
      number={NUMBERS.length}
      caption={t('stroke.width')}
      value={shownNumber(sides.width)}
      commit={(text) => {
        const width = parseNumber(text, 0);
        if (width === null) return false;
        return patch(strokeWidthPatch(sides, width));
      }}
    />
  );
  const variable = widthBinder !== undefined && (
    <RowBinding
      binder={widthBinder}
      nodes={nodes}
      bindingKey="strokeWidth"
      label={t('stroke.widthVariableOf', { name })}
      testId="stroke-width"
      chip={plain}
    />
  );
  const place = placed.length > 0 && (
    <Choice
      label={t('stroke.positionOf', { name })}
      caption={t('stroke.position')}
      names={optionNames(messages, 'stroke.position', POSITIONS)}
      format={aside}
      value={positions.size === 1 ? [...positions][0]! : null}
      options={POSITIONS}
      onChange={(align) => patch({ align }, placed)}
    />
  );
  // V167-P1: one side alone, or a width for each, of the layers that are boxes.
  const slug = paintSlug(owner);
  const sideNames = optionNames(messages, 'stroke.sides', SIDE_CHOICES);
  const sidesMenu =
    sides.boxes.length === 0 ? null : (
      <Choice
        label={t('stroke.sidesOf', { name })}
        caption={t('stroke.sides')}
        testId={`${slug}-sides`}
        names={sideNames}
        format={(choice) => sideNames[choice]}
        value={sides.choice}
        options={SIDE_CHOICES}
        onChange={(choice) => patch(sideChoicePatch(sides, choice), sides.boxes)}
      />
    );
  const custom = sides.choice === 'custom';
  const sideField = (side: StrokeSide) => (
    <TextField
      label={t(`stroke.sideWidth.${side}`, { name })}
      number={NUMBERS.length}
      caption={sideNames[side]}
      testId={`${slug}-side-${side}`}
      value={shownNumber(sides.sides[side])}
      commit={(text) => {
        const width = parseNumber(text, 0);
        return width !== null && patch({ sides: { [side]: width } }, sides.boxes);
      }}
    />
  );
  const ends = (
    <>
      <Choice
        label={t('stroke.capOf', { name })}
        caption={t('stroke.cap')}
        names={optionNames(messages, 'stroke.cap', CAPS)}
        format={aside}
        value={same((stroke) => stroke.cap) as Stroke['cap'] | null}
        options={CAPS}
        onChange={(cap) => patch({ cap })}
      />
      <Choice
        label={t('stroke.joinOf', { name })}
        caption={t('stroke.join')}
        names={optionNames(messages, 'stroke.join', JOINS)}
        format={aside}
        value={same((stroke) => stroke.join) as Stroke['join'] | null}
        options={JOINS}
        onChange={(join) => patch({ join })}
      />
    </>
  );
  const miter = (
    <TextField
      label={position === 0 ? t('stroke.miterLimit') : t('stroke.miterLimitOf', { name })}
      number={NUMBERS.miterLimit}
      caption={t('stroke.miterLimit')}
      width={NARROW_FIELD}
      value={same((stroke) => numberText(stroke.miterLimit))}
      commit={(text) => {
        const miterLimit = parseNumber(text, 1);
        if (miterLimit === null) return false;
        return patch({ miterLimit });
      }}
    />
  );
  const dash = (
    <>
      <TextField
        label={position === 0 ? t('stroke.dashPattern') : t('stroke.dashPatternOf', { name })}
        caption={t('stroke.dashPattern')}
        width={NARROW_FIELD}
        value={same((stroke) => dashText(stroke.dash?.pattern ?? null))}
        commit={(text) => {
          const parsed = parseDash(text);
          if (parsed === null) return false;
          return patch(dashPatch(lead.dash, { pattern: parsed.pattern }));
        }}
      />
      <TextField
        label={position === 0 ? t('stroke.dashPhase') : t('stroke.dashPhaseOf', { name })}
        number={NUMBERS.any}
        caption={t('stroke.dashPhase')}
        width={NARROW_FIELD}
        value={same((stroke) => (stroke.dash === null ? '' : numberText(stroke.dash.phase)))}
        disabled={lead.dash === null}
        commit={(text) => {
          const phase = parseNumber(text);
          if (phase === null || lead.dash === null) return false;
          return patch(dashPatch(lead.dash, { phase }));
        }}
      />
    </>
  );
  return (
    <>
      <PaintControls
        owner={owner}
        paints={strokes.map((stroke) => stroke.color)}
        kinds={['solid', ...GRADIENT_KINDS]}
        command={(paint) => (paint === null ? null : command({ color: paint }))}
        run={run}
        nodes={nodes}
        place={`${modelIndex(count, position)}/${count}`}
        editGradient={editGradient}
        {...(binder === undefined ? {} : { binder })}
      />
      {plain ? (
        <>
          <Row end>
            {width}
            {variable}
            {place}
            {sidesMenu}
            {ends}
            {miter}
          </Row>
          {custom && (
            <Row>
              {sideField('top')}
              {sideField('right')}
              {sideField('bottom')}
              {sideField('left')}
            </Row>
          )}
          <Row>{dash}</Row>
        </>
      ) : (
        <>
          <Row end>
            {width}
            {variable}
            {place}
          </Row>
          {bound.state !== 'none' && (
            <Row>
              <BindingChip testId="stroke-width" state={bound} />
            </Row>
          )}
          {sidesMenu !== null && <Row end>{sidesMenu}</Row>}
          {custom && (
            <>
              <Row end>
                {sideField('top')}
                {sideField('right')}
              </Row>
              <Row end>
                {sideField('bottom')}
                {sideField('left')}
              </Row>
            </>
          )}
          <Row end>{ends}</Row>
          <Row end>
            {miter}
            {dash}
          </Row>
        </>
      )}
    </>
  );
}

const SPREADS = ['pad', 'reflect', 'repeat'] as const;
const POSITIONS = ['center', 'inside', 'outside'] as const;
const CAPS = ['butt', 'round', 'square'] as const;
const JOINS = ['miter', 'round', 'bevel'] as const;
type StrokeOption = (typeof POSITIONS | typeof CAPS | typeof JOINS)[number];

/** One of several strokes (V86-U1): its order buttons, then its fields. */
function StrokeRow({
  nodes,
  strokes,
  position,
  run,
  binder,
  toggles,
}: {
  nodes: readonly NodeV8[];
  strokes: readonly Stroke[];
  position: number;
  run: (command: Command | null) => boolean;
  binder: Binder;
  toggles: GradientToggles;
}) {
  const index = modelIndex(strokes.length, position);
  const messages = useMessageTable();
  const t = useMessages();
  const owner: PaintOwner = { kind: 'stroke', position };
  const name = paintInlineName(owner, messages);
  return (
    <div
      role="group"
      aria-label={t('paint.name.strokeN', { n: position + 1 })}
      data-testid={`stroke-row-${position}`}
    >
      <Row end>
        <span>{paintName(owner, messages)}</span>
        <ButtonGroup>
          <button
            type="button"
            aria-label={t('paint.moveUp', { name })}
            data-testid={`stroke-${position}-up`}
            disabled={position === 0}
            onClick={() => void run(moveStrokeCommand(nodes, strokes.length, position, 'up'))}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={t('paint.moveDown', { name })}
            data-testid={`stroke-${position}-down`}
            disabled={position === strokes.length - 1}
            onClick={() => void run(moveStrokeCommand(nodes, strokes.length, position, 'down'))}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label={t('paint.remove', { name })}
            data-testid={`stroke-${position}-remove`}
            onClick={() => void run(removeStrokeCommand(nodes, index))}
          >
            −
          </button>
        </ButtonGroup>
      </Row>
      <StrokeFields
        nodes={nodes}
        strokes={nodes.map(() => strokes[index]!)}
        position={position}
        count={strokes.length}
        command={(value, only = nodes) => setStrokeCommand(only, index, value)}
        run={run}
        editGradient={toggles('stroke', index)}
        {...(index === 0 ? { binder } : {})}
      />
    </div>
  );
}

/**
 * The Stroke section (V86-U1): `+` to add a stroke, then one stroke's checkbox and fields, or a
 * group per stroke, top first; "Mixed" when the layers differ and one has several, where `+`
 * replaces the strokes of all of them by one.
 */
function StrokeSection({
  nodes,
  run,
  commit,
  binder,
  toggles,
}: {
  nodes: readonly NodeV8[];
  run: (command: Command | null) => boolean;
  commit: Commit;
  binder: Binder;
  toggles: GradientToggles;
}) {
  const t = useMessages();
  const holders = strokeHolders(nodes);
  const view = strokeView(holders);
  const full = view.state === 'list' && view.strokes.length >= PANEL_MAX_STROKES;
  const stroked = holders.filter((node) => strokeOf(node) !== null);
  const on = stroked.length === holders.length ? true : stroked.length === 0 ? false : null;
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = on === null;
  }, [on, view.state]);
  const mixed = view.state === 'mixed';
  const Heading = useContext(PlainFields) ? Row : HeadingLine;
  return (
    <fieldset>
      <legend>{t('paint.name.stroke')}</legend>
      <Heading>
        {view.state === 'single' && (
          <label>
            <input
              ref={box}
              type="checkbox"
              aria-label={t('paint.name.stroke')}
              checked={on === true}
              onChange={() => void commit({ stroke: on === true ? null : {} })}
            />{' '}
            {t('paint.inline.stroke')}
          </label>
        )}
        <button
          type="button"
          aria-label={t('stroke.add')}
          title={t(mixed ? 'stroke.replaceTitle' : 'stroke.addTitle')}
          aria-description={mixed ? t('stroke.replaceDescription') : undefined}
          data-testid="stroke-add"
          disabled={full}
          onClick={() =>
            void run(mixed ? replaceStrokesCommand(holders) : addStrokeCommand(holders))
          }
        >
          +
        </button>
      </Heading>
      {view.state === 'mixed' ? (
        <p data-testid="stroke-mixed" style={{ margin: '4px 0' }}>
          {t('field.mixedTitle')} <small>{t('stroke.replaceNote')}</small>
        </p>
      ) : view.state === 'list' ? (
        view.strokes.map((_, position) => (
          <StrokeRow
            key={position}
            nodes={holders}
            strokes={view.strokes}
            position={position}
            run={run}
            binder={binder}
            toggles={toggles}
          />
        ))
      ) : (
        stroked.length > 0 && (
          <StrokeFields
            nodes={stroked}
            strokes={stroked.map((node) => strokeOf(node)!)}
            position={0}
            command={(value, only = stroked) =>
              styleCommand(
                only.map((node) => node.id),
                { stroke: value },
              )
            }
            run={run}
            binder={binder}
            editGradient={toggles('stroke', 0)}
          />
        )
      )}
    </fieldset>
  );
}

/** A blend-mode menu (V35-C3): optgroups in Figma's order; a mixed value shows a disabled "mixed". */
function BlendSelect({
  label,
  value,
  passThrough,
  testId,
  width,
  beside = false,
  onChange,
}: {
  label: string;
  /** The shared mode, or null when mixed. */
  value: ContainerBlendMode | null;
  /** Whether `Pass through` is offered (containers only). */
  passThrough: boolean;
  testId?: string;
  /** The least width of the menu under its name, in px. */
  width?: number;
  /** Whether the name stands beside the menu instead of above it. */
  beside?: boolean;
  onChange: (mode: ContainerBlendMode) => void;
}) {
  const plain = useContext(PlainFields);
  const t = useMessages();
  return (
    <Captioned
      caption={t('field.blendMode')}
      beside={beside}
      {...(width === undefined ? {} : { width })}
    >
      <select
        style={plain ? undefined : { width: '100%', minWidth: 0 }}
        aria-label={label}
        data-testid={testId}
        data-mixed={value === null ? 'true' : undefined}
        value={value ?? ''}
        onChange={(event) => onChange(event.currentTarget.value as ContainerBlendMode)}
      >
        {value === null && (
          <option value="" disabled>
            {t('field.mixed')}
          </option>
        )}
        {passThrough && <option value="passThrough">{t('blend.passThrough')}</option>}
        {BLEND_GROUPS.map((group) =>
          group.id === 'normal' ? (
            <option key={group.id} value="normal">
              {t('blend.normal')}
            </option>
          ) : (
            <optgroup key={group.id} label={t(`blend.group.${group.id}`)}>
              {group.modes.map((mode) => (
                <option key={mode} value={mode}>
                  {t(`blend.${mode}`)}
                </option>
              ))}
            </optgroup>
          ),
        )}
      </select>
    </Captioned>
  );
}

/**
 * One row of the fill list (V35-C2): visibility, opacity in percent, blend mode, paint, move up and
 * down among several fills (V146-R4), and remove. `position` is the display position, 0 on top. The
 * Appearance aside keeps its buttons, all three, before the paint (V146-O6).
 */
function FillRow({
  nodes,
  fills,
  position,
  run,
  binder,
  image,
  toggles,
}: {
  nodes: readonly NodeV8[];
  fills: readonly Fill[];
  position: number;
  run: (command: Command | null) => boolean;
  binder?: Binder;
  image?: ImageSupport;
  toggles: GradientToggles;
}) {
  const plain = useContext(PlainFields);
  const index = modelIndex(fills.length, position);
  const fill = fills[index]!;
  const messages = useMessageTable();
  const t = useMessages();
  const owner: PaintOwner = { kind: 'fill', position };
  const label = paintName(owner, messages);
  const name = paintInlineName(owner, messages);
  const actions = (
    <ButtonGroup>
      {(plain || fills.length > 1) && (
        <>
          <button
            type="button"
            aria-label={t('paint.moveUp', { name })}
            data-testid={`fill-${position}-up`}
            disabled={position === 0}
            onClick={() => void run(moveFillCommand(nodes, fills.length, position, 'up'))}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={t('paint.moveDown', { name })}
            data-testid={`fill-${position}-down`}
            disabled={position === fills.length - 1}
            onClick={() => void run(moveFillCommand(nodes, fills.length, position, 'down'))}
          >
            ↓
          </button>
        </>
      )}
      <button
        type="button"
        aria-label={t('paint.remove', { name })}
        data-testid={`fill-${position}-remove`}
        onClick={() => void run(removeFillCommand(nodes, index))}
      >
        −
      </button>
    </ButtonGroup>
  );
  return (
    <div
      role="group"
      aria-label={t('paint.name.fillN', { n: position + 1 })}
      data-testid={`fill-row-${position}`}
    >
      <Row end>
        <label>
          <input
            type="checkbox"
            aria-label={t('paint.visibleOf', { name: label })}
            data-testid={`fill-${position}-visible`}
            checked={fill.visible}
            onChange={() => void run(setFillCommand(nodes, index, { visible: !fill.visible }))}
          />{' '}
          {t('field.visible')}
        </label>
        <TextField
          label={t('paint.opacityOf', { name: label })}
          number={NUMBERS.opacity}
          caption={t('field.opacity')}
          suffix="%"
          width={NARROW_FIELD}
          value={percentText(fill.opacity)}
          commit={(text) => {
            const opacity = parsePercent(text);
            return opacity !== null && run(setFillCommand(nodes, index, { opacity }));
          }}
        />
        {plain && <span>%</span>}
        <BlendSelect
          label={t('paint.blendModeOf', { name: label })}
          testId={`fill-${position}-blend`}
          value={fill.blendMode}
          passThrough={false}
          onChange={(mode) =>
            void run(setFillCommand(nodes, index, { blendMode: mode as BlendMode }))
          }
        />
        {plain && actions}
      </Row>
      <PaintControls
        owner={owner}
        paints={[fill.paint]}
        kinds={
          image !== undefined || isImagePaint(fill.paint)
            ? ['none', 'solid', ...GRADIENT_KINDS, 'image']
            : ['none', 'solid', ...GRADIENT_KINDS]
        }
        // "none" removes the fill (a fill always has a paint); any other kind patches its paint.
        command={(paint) =>
          paint === null ? removeFillCommand(nodes, index) : setFillCommand(nodes, index, { paint })
        }
        run={run}
        nodes={nodes}
        place={`${index}/${fills.length}`}
        editGradient={toggles('fill', index)}
        actions={plain ? null : actions}
        {...(binder === undefined ? {} : { binder })}
        {...(image === undefined ? {} : { image })}
      />
    </div>
  );
}

const TOP_FILL: PaintOwner = { kind: 'fill', position: 0 };

/**
 * The Fill section (V35-C2): the fills top first, with `+` to add and a row each; "Mixed" when
 * the selected nodes' fills differ, where `+` replaces every selected node's fills by one fill.
 * A node with no fill keeps the single "none" paint control, which makes its first fill.
 */
function FillSection({
  nodes,
  run,
  binder,
  image,
  toggles,
}: {
  nodes: readonly NodeV8[];
  run: (command: Command | null) => boolean;
  binder: Binder;
  /** V32-H3: the image controls, offered where the edit addresses the top fill. */
  image: ImageSupport;
  toggles: GradientToggles;
}) {
  const t = useMessages();
  const holders = fillHolders(nodes);
  const view = fillView(holders);
  const full = view.state === 'list' && view.fills.length >= PANEL_MAX_FILLS;
  const Heading = useContext(PlainFields) ? Row : HeadingLine;
  return (
    <fieldset>
      <legend>{t('paint.name.fill')}</legend>
      <Heading>
        <button
          type="button"
          aria-label={t('fill.add')}
          title={t(view.state === 'mixed' ? 'fill.replaceTitle' : 'fill.addTitle')}
          aria-description={view.state === 'mixed' ? t('fill.replaceDescription') : undefined}
          data-testid="fill-add"
          disabled={full}
          onClick={() =>
            void run(
              view.state === 'mixed' ? replaceFillsCommand(holders) : addFillCommand(holders),
            )
          }
        >
          +
        </button>
      </Heading>
      {view.state === 'mixed' ? (
        <p data-testid="fill-mixed" style={{ margin: '4px 0' }}>
          {t('field.mixedTitle')} <small>{t('fill.replaceNote')}</small>
        </p>
      ) : view.state === 'single' ? (
        <PaintControls
          owner={TOP_FILL}
          paints={holders.map((node) => node.fills.at(-1)?.paint ?? null)}
          kinds={['none', 'solid', ...GRADIENT_KINDS, 'image']}
          command={(paint) => singleFillCommand(holders, paint)}
          run={run}
          binder={binder}
          nodes={holders}
          image={image}
          editGradient={toggles('fill', holders[0]!.fills.length - 1)}
        />
      ) : view.fills.length === 0 ? (
        <PaintControls
          owner={TOP_FILL}
          paints={[null]}
          kinds={['none', 'solid', ...GRADIENT_KINDS, 'image']}
          command={(fill) =>
            styleCommand(
              nodes.map((node) => node.id),
              { fill },
            )
          }
          run={run}
          binder={binder}
          nodes={holders}
          image={image}
        />
      ) : (
        [...view.fills].reverse().map((_, position) => (
          <FillRow
            key={position}
            nodes={holders}
            fills={view.fills}
            position={position}
            run={run}
            toggles={toggles}
            // V-39: the top row binds the `fill` binding (the top fill's paint); V32-H3: the
            // image commands address the top fill, so only its row offers the image controls.
            {...(position === 0 ? { binder, image } : {})}
          />
        ))
      )}
    </fieldset>
  );
}

/** The least width of the opacity field with its name beside it and its unit, in px. */
const OPACITY_FIELD = 136;

/**
 * The layer opacity: a percent field (V-99) and a slider that commits on its `change` event only
 * (no live preview, M4-Q13 (a)); both write the same `opacity` in [0, 1]. The Appearance aside
 * keeps the slider and the read-only number it had (V62-N3).
 */
function OpacitySlider({
  value,
  commit,
  binder,
  nodes,
}: {
  value: Common<number>;
  commit: Commit;
  binder: Binder;
  nodes: readonly NodeV8[];
}) {
  const plain = useContext(PlainFields);
  const t = useMessages();
  const slider = useRef<HTMLInputElement>(null);
  const mixed = value.state === 'mixed';
  const shown = value.state === 'one' ? value.value : 1;
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => {
    const element = slider.current;
    if (element === null) return;
    // React's onChange on a range input follows `input`; the commit listens to `change` itself.
    const changed = () => {
      const opacity = Number(element.value);
      if (Number.isFinite(opacity)) void latest.current({ opacity });
    };
    element.addEventListener('change', changed);
    return () => element.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    if (slider.current !== null) slider.current.value = String(shown);
  }, [shown]);
  return (
    <Row beside>
      {!plain && (
        <TextField
          label={t('opacity.value')}
          number={NUMBERS.opacity}
          caption={t('field.opacity')}
          suffix="%"
          beside
          width={OPACITY_FIELD}
          value={mixed ? null : percentText(shown)}
          commit={(text) => {
            const opacity = parsePercent(text);
            return opacity !== null && commit({ opacity });
          }}
        />
      )}
      <input
        ref={slider}
        type="range"
        aria-label={t('field.opacity')}
        aria-valuetext={
          mixed ? t('field.mixed') : plain ? numberText(shown) : `${percentText(shown)}%`
        }
        data-mixed={mixed ? 'true' : undefined}
        min={0}
        max={1}
        step={0.01}
        defaultValue={shown}
        style={plain ? undefined : { flex: '1 1 48px', minWidth: 0 }}
      />
      {plain && (
        <output aria-label={t('opacity.value')}>
          {mixed ? t('field.mixed') : numberText(shown)}
        </output>
      )}
      <ButtonGroup>
        <RowBinding
          binder={binder}
          nodes={nodes}
          bindingKey="opacity"
          label={t('opacity.variable')}
          testId="opacity"
        />
      </ButtonGroup>
    </Row>
  );
}

const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const;
/** V146-R2: the corners as they stand in the panel, two to a line. */
const CORNER_LINES = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

/**
 * V146-R2: the four radii with a corner mark each. The variable button stands on the heading's line,
 * and once a radius is bound on a line of its own after the fields, with the variable's chip. A button
 * beside it opens a line with the corner smoothing (V170-C1). The Appearance aside keeps its one row
 * of controls, clockwise (V146-O6), the smoothing after the radii.
 */
function RadiiControls({
  nodes,
  commit,
  binder,
}: {
  nodes: readonly NodeV8[];
  commit: Commit;
  binder: Binder;
}) {
  const plain = useContext(PlainFields);
  const t = useMessages();
  const [linked, setLinked] = useState(true);
  const takers = nodes.filter((node) => radiiOf(node) !== null);
  const radii = takers.map((node) => radiiOf(node)!);
  const bound = bindingState(binder.tables, takers, 'cornerRadius').state !== 'none';
  // The variable button is another element once it changes its line, and takes the focus along. An
  // edit that a Tab to the button commits ends the binding before the button has the focus, so it
  // leaves its own line a task later.
  const [lingers, setLingers] = useState(bound);
  useEffect(() => {
    const timer = setTimeout(() => setLingers(bound));
    return () => clearTimeout(timer);
  }, [bound]);
  const below = bound || lingers;
  // V170-C1: the smoothing's line opens by its button, and by itself for a layer that is smoothed; it
  // then stays until the selection changes, also when an edit in it takes the smoothing away.
  const owner = useContext(FieldOwner);
  const smoothing = common(nodes, 'cornerSmoothing', smoothingOf);
  const smoothed = takers.some((node) => smoothingOf(node) > 0);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (smoothed && openedFor !== owner) setOpenedFor(owner);
  else if (openedFor !== null && openedFor !== owner) setOpenedFor(null);
  const open = smoothed || openedFor === owner;
  const button = useRef<HTMLSpanElement>(null);
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (focused.current) button.current?.querySelector('button')?.focus();
  }, [below]);
  const link = (
    <button
      type="button"
      aria-label={t('radii.linkName')}
      aria-pressed={linked}
      onClick={() => setLinked((value) => !value)}
    >
      {t('radii.link')}
    </button>
  );
  const field = (corner: (typeof CORNERS)[number], inputStyle?: CSSProperties) => {
    const index = CORNERS.indexOf(corner);
    const values = new Set(radii.map((each) => each[index]!));
    return (
      <TextField
        key={corner}
        label={t(`radii.radius.${corner}`)}
        number={NUMBERS.length}
        {...(inputStyle === undefined ? {} : { inputStyle })}
        value={values.size === 1 ? numberText([...values][0]!) : null}
        commit={(text) => {
          const radius = parseNumber(text, 0);
          if (radius === null) return false;
          return commit({ cornerRadii: radiiFor(radii[0]!, index, radius, linked) });
        }}
      />
    );
  };
  const smooth = (
    <TextField
      label={t('radii.smoothing')}
      caption={t('radii.smoothing')}
      testId="corner-smoothing"
      number={NUMBERS.opacity}
      suffix="%"
      beside
      value={smoothing.state === 'one' ? percentText(smoothing.value) : null}
      commit={(text) => {
        const share = parsePercent(text);
        const ids = takers.map((node) => node.id);
        return share !== null && commit({ cornerSmoothing: share }, ids);
      }}
    />
  );
  const variable = (
    <RowBinding
      binder={binder}
      nodes={takers}
      bindingKey="cornerRadius"
      label={t('radii.variable')}
      testId="corner-radius"
    />
  );
  if (plain) {
    return (
      <Section legend={t('radii.title')}>
        <Row>
          {link}
          {CORNERS.map((corner) => field(corner))}
          {smooth}
          {variable}
        </Row>
      </Section>
    );
  }
  const binding = (
    <span
      ref={button}
      style={{ display: 'flex', gap: 4, marginTop: below ? 6 : 0 }}
      onFocus={() => (focused.current = true)}
      onBlur={() => (focused.current = false)}
    >
      {variable}
    </span>
  );
  return (
    <Section legend={t('radii.title')}>
      <HeadingLine>
        {link}
        <button
          type="button"
          aria-label={t('radii.smoothingToggle')}
          title={t('radii.smoothingToggle')}
          aria-expanded={open}
          data-testid="corner-smoothing-toggle"
          // A line that shows a smoothed layer's value does not close.
          onClick={() => !smoothed && setOpenedFor(open ? null : owner)}
        >
          <Icon name="corner-smoothing" />
        </button>
        {!below && binding}
      </HeadingLine>
      <div data-testid="corner-grid" style={GRID_STYLE}>
        {CORNER_LINES.map((corner) => (
          <label key={corner} style={GRID_CELL} title={t(`radii.corner.${corner}`)}>
            <span aria-hidden="true" style={{ opacity: 0.6, flex: 'none' }}>
              <Icon name={`corner-${corner}`} size={12} />
            </span>
            {field(corner, GRID_INPUT)}
          </label>
        ))}
      </div>
      {open && <Row beside>{smooth}</Row>}
      {below && binding}
    </Section>
  );
}

/** Props of `AppearancePanel` (MVP M8 contract, M8-R1). */
export type AppearancePanelProps = Readonly<{
  /**
   * The outer box: `'aside'` (the default) is next-host's 17a2b0a panel, 300 px wide with
   * `maxHeight` 640 and its own vertical scroller, as `?bench=1` keeps it (M8-N5); `'section'`
   * fills its container's width with neither, for the right column that scrolls itself (M8-N3).
   * Only the section shows each field's name above it and words for the menus' options (V-62).
   */
  layout?: 'aside' | 'section';
}>;

/** The aside's 17a2b0a style, and the right column's section style (M8-N3, M8-N5). */
const ASIDE_STYLE = { width: 300, maxHeight: 640, overflowY: 'auto', fontSize: 13 } as const;
const SECTION_STYLE = { fontSize: 13 } as const;

/** The parts of the appearance, each a section of the panel or the opacity and blend mode of one. */
export type AppearancePart = 'fill' | 'stroke' | 'layer' | 'radii';

/** What `useAppearance` makes: the parts of the selection's appearance and their last error. */
export type Appearance = Readonly<{
  /** The selection, as the fields' `FieldOwner`. */
  owner: string;
  empty: boolean;
  /**
   * Each part's section, null where no selected layer takes it; `layer` is the opacity and the
   * blend mode alone, for a section "Layer" its user makes.
   */
  parts: Readonly<Record<AppearancePart, ReactNode>>;
  /** The last command's refusal ('' for none), the part that sent it and the selection it was on. */
  error: Readonly<{ part: AppearancePart; selection: string; text: string }>;
}>;

/** The code of a refused appearance command. */
export const AppearanceError = ({ text }: { text: string }) => (
  <p data-testid="appearance-error" role="status" style={{ color: 'var(--vs-danger, #b00)' }}>
    {text}
  </p>
);

/** The "Appearance" landmark as a section of the right column (M8-R1). */
export function AppearanceLandmark({ children }: { children: ReactNode }) {
  const t = useMessages();
  return (
    <aside aria-label={t('panel.appearance')} data-testid="appearance-panel" style={SECTION_STYLE}>
      {children}
    </aside>
  );
}

/** The appearance of the selection for `AppearancePanel` and, part by part, `PropertyPanel`. */
export function useAppearance(layout: 'aside' | 'section'): Appearance {
  countRender(layout === 'aside' ? 'aside' : 'appearance');
  const t = useMessages();
  const editor = useEditor();
  const execute = usePanelCommands();
  const selection = useEditorSelector((snapshot) => snapshot.selection);
  const content = useEditorSelector((snapshot) => snapshot.document);
  const cropped = useEditorSelector((snapshot) => snapshot.imageCrop?.id ?? null);
  const graded = useEditorSelector((snapshot) => snapshot.gradientEdit);
  const nodes = useMemo(
    () =>
      selection.flatMap((id) =>
        Object.hasOwn(content.nodes, id) ? [content.nodes[id] as NodeV8] : [],
      ),
    [selection, content],
  );
  const owner = useMemo(() => JSON.stringify(selection), [selection]);
  const [error, setError] = useState<Appearance['error']>({
    part: 'fill',
    selection: '',
    text: '',
  });
  const tables = useMemo(() => tablesOfDocument(content, nodes[0]), [content, nodes]);
  /** How the controls of `part` run their commands; a refusal is that part's error. */
  const sender = (part: AppearancePart) => {
    const send = (command: Command) => {
      const result = execute(command);
      const text = result.ok ? '' : `${result.code} ${result.path ?? ''}`.trimEnd();
      setError({ part, selection: owner, text });
      return result;
    };
    const commit: Commit = (style, ids = selection) =>
      ids.length > 0 && send(styleCommand(ids, style)).ok;
    const run = (command: Command | null) => command !== null && send(command).ok;
    const bindRun: BindRun = (command) => {
      const result = send(command);
      return result.ok ? { ok: true, ids: result.ids } : { ok: false, ids: [] };
    };
    const binder: Binder = { tables, run: bindRun };
    return { commit, run, binder };
  };
  const senders = {
    fill: sender('fill'),
    stroke: sender('stroke'),
    layer: sender('layer'),
    radii: sender('radii'),
  };
  const blend = blendCommon(nodes);
  const fillTakers = nodes.filter((node) => idsTaking([node], 'fill').length > 0);
  // V32-H3: the fill's image controls. The chooser opens from the click (the user activation),
  // then the chosen file is read, hashed and set as the fill of every fill-taking node, keeping
  // the lead image's scale mode when there is one.
  const fillIds = fillTakers.map((node) => node.id);
  const leadMode = leadImage(fillTakers.map(fillPaintOf))?.scaleMode;
  const only = nodes.length === 1 ? nodes[0]! : null;
  // V91-U2: one layer's gradient has handles on the canvas. The aside stays as it was (V62-A3).
  const toggles: GradientToggles = (kind, index) =>
    only === null || layout === 'aside'
      ? undefined
      : gradientToggle(
          gradientEditTarget(content, only, { kind, index }),
          graded,
          senders[kind].run,
        );
  const image: ImageSupport = {
    ...(only !== null && offersCrop(content, only)
      ? {
          crop: {
            active: cropped === only.id,
            toggle: () =>
              void senders.fill.run(
                cropped === only.id
                  ? { type: 'exitImageCrop' }
                  : { type: 'enterImageCrop', id: only.id },
              ),
          },
        }
      : {}),
    ids: fillIds,
    images: content.images,
    run: senders.fill.run,
    choose: () => {
      void (async () => {
        const asset = await chooseImageAsset(editor);
        if (asset === null) return;
        senders.fill.run({
          type: 'setImageFill',
          ids: fillIds,
          asset,
          ...(leadMode === undefined ? {} : { scaleMode: leadMode }),
        });
      })();
    },
  };
  const opacity = common(nodes, 'opacity', (node) => node.opacity);
  return {
    owner,
    empty: nodes.length === 0,
    error,
    parts: {
      fill:
        fillTakers.length > 0 ? (
          <FillSection nodes={nodes} {...senders.fill} image={image} toggles={toggles} />
        ) : null,
      stroke: nodes.some((node) => idsTaking([node], 'stroke').length > 0) ? (
        <StrokeSection nodes={nodes} {...senders.stroke} toggles={toggles} />
      ) : null,
      layer: (
        <>
          <OpacitySlider
            value={opacity}
            commit={senders.layer.commit}
            binder={senders.layer.binder}
            nodes={nodes}
          />
          <Row beside>
            <BlendSelect
              beside
              label={t('field.blendMode')}
              testId="layer-blend"
              value={blend.state === 'one' ? blend.value : null}
              passThrough={offersPassThrough(nodes)}
              onChange={(mode) => void senders.layer.run(blendCommand(nodes, mode))}
            />
          </Row>
        </>
      ),
      radii: nodes.some((node) => radiiOf(node) !== null) ? (
        <RadiiControls nodes={nodes} commit={senders.radii.commit} binder={senders.radii.binder} />
      ) : null,
    },
  };
}

/**
 * The appearance panel (MVP M8 contract, M8-R1; M4 contract, section 8), the `complementary`
 * landmark named "Appearance" (test ID `appearance-panel`): fill, stroke, opacity and corner
 * radii of the selection, each section shown when some selected node takes its key. One
 * committed edit is one `setStyle` command over the selected nodes (one undo step); text fields
 * commit on Enter and blur, the opacity slider on `change`; a mixed value shows "mixed"; input
 * that cannot be a value marks the field `aria-invalid` and sends nothing; a refused command
 * shows its code (`appearance-error`).
 */
export function AppearancePanel({ layout = 'aside' }: AppearancePanelProps) {
  return (
    <PlainFields value={layout === 'aside'}>
      <PickerHost>
        <AppearanceAside layout={layout} />
      </PickerHost>
    </PlainFields>
  );
}

/** The panel within its `PickerHost`, through which its commands go (V-150). */
function AppearanceAside({ layout }: { layout: 'aside' | 'section' }) {
  const { owner, empty, parts, error } = useAppearance(layout);
  const keys = useControlKeys();
  const t = useMessages();
  return (
    <FieldOwner value={owner}>
      <aside
        aria-label={t('panel.appearance')}
        data-testid="appearance-panel"
        style={layout === 'aside' ? ASIDE_STYLE : SECTION_STYLE}
        {...keys}
      >
        {empty ? (
          <p>{t('panel.noSelection')}</p>
        ) : (
          <>
            {parts.fill}
            {parts.stroke}
            <Section legend={t('panel.layer')}>{parts.layer}</Section>
            {parts.radii}
          </>
        )}
        {error.text !== '' && <AppearanceError text={error.text} />}
      </aside>
    </FieldOwner>
  );
}
