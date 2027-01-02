import type {
  Command,
  DocumentV8,
  OverrideTypographyInput,
  TextWeight,
} from '@vector-studio/react';
import { Choice, NARROW_FIELD, Row, TextField } from './fields.js';
import { FontField } from './font-field.js';
import { typographyCommand, typographyControls } from './layer-typography-model.js';
import { useMessages } from './locale.js';
import { shownEntries } from './name-folders.js';
import { NUMBERS } from './number-input.js';
import {
  choiceOf,
  commonText,
  letterSpacingScope,
  lineHeightScope,
  parseFontSize,
  TEXT_WEIGHT_NAMES,
  TEXT_WEIGHTS,
  textRunStyle,
} from './property-model.js';
import { LetterSpacingField, LineHeightField } from './spacing-field.js';

/** The menu's value for "None"; no text style has an empty ID. */
const NO_STYLE = '';

/** A button that does nothing now, with no mark of a host's hover style. */
const UNAVAILABLE = { opacity: 0.4, cursor: 'default', background: 'none' } as const;

/**
 * V172-P1 to P3: the text style, font, weight, size, italic, letter spacing and line height that
 * instance `id` gives its text layer `layer`, for the whole text. Nothing for another layer. The
 * values are those of the component's space, as the sizes of the layer's words are.
 */
export function LayerTypography({
  document,
  id,
  layer,
  run,
}: {
  document: DocumentV8;
  id: string;
  layer: string;
  run: (command: Command) => boolean;
}) {
  const t = useMessages();
  const controls = typographyControls(document, id, layer);
  if (controls === null) return null;
  const { text, style, freeable, stored } = controls;
  const texts = [text];
  const { family, size, weight, italic } = textRunStyle(texts, null);
  const spacing = letterSpacingScope(texts, null);
  const lineHeight = lineHeightScope(texts);
  const styles = shownEntries(document.textStyles ?? []);
  const names = Object.fromEntries(styles.map((entry) => [entry.id, entry.name]));
  const identity = `${id}/${layer}`;
  const set = (typography: OverrideTypographyInput | null) =>
    run(typographyCommand(id, layer, typography));
  return (
    <div role="group" aria-label={t('instance.typography')} data-testid="layer-typography">
      <Row end>
        <Choice
          label={t('instance.layerStyle')}
          caption={t('instance.typography')}
          testId="layer-text-style"
          value={style}
          none={t('field.none')}
          options={[...(freeable ? [NO_STYLE] : []), ...styles.map((entry) => entry.id)]}
          format={(option) => (option === NO_STYLE ? t('field.none') : names[option]!)}
          onChange={(next) => void set({ style: next === NO_STYLE ? null : next })}
        />
      </Row>
      <Row end>
        <FontField
          identity={identity}
          label={t('instance.layerFont')}
          caption={t('styles.family')}
          value={choiceOf(family)}
          disabled={false}
          document={document}
          commit={(value) => set({ family: value })}
        />
        <TextField
          identity={identity}
          label={t('instance.layerSize')}
          number={NUMBERS.fontSize}
          caption={t('styles.size')}
          value={commonText(size)}
          commit={(typed) => {
            const value = parseFontSize(typed);
            return value !== null && set({ size: value });
          }}
        />
      </Row>
      <Row end>
        <Choice
          label={t('instance.layerWeight')}
          caption={t('styles.weight')}
          value={weight.state === 'one' ? (`${weight.value}` as const) : null}
          options={TEXT_WEIGHTS}
          names={TEXT_WEIGHT_NAMES}
          onChange={(value) => void set({ weight: Number(value) as TextWeight })}
        />
        <button
          type="button"
          aria-label={t('instance.layerItalic')}
          title={t('instance.layerItalic')}
          aria-pressed={italic.state === 'one' ? italic.value : 'mixed'}
          data-testid="layer-text-italic"
          style={{ width: 28, fontWeight: 400, fontStyle: 'italic' }}
          onClick={() => void set({ italic: choiceOf(italic) !== true })}
        >
          I
        </button>
      </Row>
      <Row end>
        <LetterSpacingField
          label={t('instance.layerLetterSpacing')}
          identity={identity}
          stored={choiceOf(spacing.value)}
          size={choiceOf(spacing.size)}
          width={NARROW_FIELD}
          commit={(letterSpacing) => set({ letterSpacing })}
        />
        <LineHeightField
          label={t('instance.layerLineHeight')}
          identity={identity}
          stored={choiceOf(lineHeight.value)}
          unit={lineHeight.unit}
          size={lineHeight.size}
          width={NARROW_FIELD}
          commit={(patch) => set(patch)}
        />
      </Row>
      <Row>
        <button
          type="button"
          data-testid="layer-typography-reset"
          // Not `disabled`: after a press the button keeps the focus, and with it the undo keys.
          aria-disabled={stored ? undefined : true}
          style={stored ? undefined : UNAVAILABLE}
          onClick={() => {
            if (stored) void set(null);
          }}
        >
          {t('instance.resetTypography')}
        </button>
      </Row>
    </div>
  );
}
