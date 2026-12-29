import {
  useEditor,
  useEditorQuery,
  type Color,
  type ColorPlace,
  type Command,
  type SelectionColors,
} from '@vector-studio/react';
import { useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { changedColour, colorHex, parseHex } from './appearance-model.js';
import { AlphaField } from './appearance-panel.js';
import { ColorWell, useOpenTarget } from './color-controls.js';
import { roundAlpha } from './colour-math.js';
import { NARROW_FIELD, ROW_STYLE, Section, TextField } from './fields.js';
import { useMessages, useMessageTable } from './locale.js';
import { BindingChip } from './style-controls.js';
import { refState, type StyleTables } from './styles-model.js';

// V-153 contract (docs/plans/viz-v153-selection-colours-contract.md), section 5: the colours of the
// selected layers and of what is inside them, each changed in all its places by one `replaceColor`.

/** V153-P3: how many rows show before "Show all". */
const FIRST_ROWS = 6;

/** What the section's wells write to, whatever number their rows have (V153-P5). */
const WELLS = 'selection-colour';

type ColourRow = SelectionColors['rows'][number];

/** What a write starts from (V153-P4): the row's places, and the colour that gives the rest of `to`. */
type Start = Readonly<{ from: ColourRow['color'] | NonNullable<ColourRow['ref']>; color: Color }>;

type Props = Readonly<{
  selection: readonly string[];
  tables: StyleTables;
  /** Runs one command; false when the editor refused it (the panel shows its code). */
  run: (command: Command) => boolean;
}>;

/** V153-P1: the section, only where at least two layers hold a colour. */
export function SelectionColours(props: Props) {
  const colors = useEditorQuery({ type: 'selectionColors' });
  if (colors === null || colors.layers < 2) return null;
  // Another selection starts again with six rows.
  return <Rows key={JSON.stringify(props.selection)} rows={colors.rows} {...props} />;
}

function Rows({ rows, selection, tables, run }: Props & Pick<SelectionColors, 'rows'>) {
  const t = useMessages();
  const messages = useMessageTable();
  const editor = useEditor();
  const [all, setAll] = useState(false);
  // P5: an open picker belongs to a place, and so to the row that holds it now.
  const target = useOpenTarget(WELLS);
  const place = target === null ? null : (JSON.parse(target) as ColorPlace);
  const open = useEditorQuery({ type: 'selectionColorAt', place: place ?? rows[0]!.first });
  const openRow = place === null ? null : (open?.row ?? null);

  /** P4: held here for a whole drag in the picker, since the drag can move or join the row. */
  const held = useRef<Start | null>(null);
  /**
   * What a write at `place` starts from now. Read from the editor and not from the last render: a press
   * in the picker first writes a typed text, and its drag starts from that colour.
   */
  const startAt = (place: ColorPlace): Start | null => {
    const at = editor.query({ type: 'selectionColorAt', place });
    const row = at === null ? undefined : editor.query({ type: 'selectionColors' })?.rows[at.row];
    return row === undefined ? null : { from: row.ref ?? row.color, color: at!.color };
  };
  const replace = ({ from }: Start, to: Color): Command => ({
    type: 'replaceColor',
    ids: [...selection],
    from,
    to,
  });

  const list = useRef<HTMLDivElement>(null);
  /** The control with the focus, by its row's first place and its test ID after the row's number. */
  const focused = useRef<{ element: HTMLElement; first: ColorPlace; part: string } | null>(null);
  const focus = (element: EventTarget | null) => {
    const row = element instanceof HTMLElement ? element.closest<HTMLElement>('[data-row]') : null;
    const at = Number(row?.dataset.row);
    const first = rows[at]?.first;
    focused.current =
      row === null || first === undefined || !list.current!.contains(row)
        ? null
        : {
            element: element as HTMLElement,
            first,
            part: ((element as HTMLElement).dataset.testid ?? '').slice(rowId(at).length),
          };
  };
  // P5: a write joined the row with an earlier one, whose same control takes the focus. React reports
  // no blur for a control that it takes away. A row past the sixth goes with its picker, and the focus
  // to the button that shows it again.
  useLayoutEffect(() => {
    if (focused.current === null || focused.current.element.isConnected) return;
    const { first, part } = focused.current;
    focused.current = null;
    const at = editor.query({ type: 'selectionColorAt', place: first });
    if (at === null) return;
    const find = (testId: string) =>
      list.current!.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    (find(`${rowId(at.row)}${part}`) ?? find(ALL))?.focus();
  });

  return (
    <Section legend={t('selectionColours.title')}>
      <div
        ref={list}
        data-testid="selection-colours"
        onFocus={(event: FocusEvent) => focus(event.target)}
        // A typed text is written by this blur, before the focus reaches the next control.
        onBlur={(event: FocusEvent) => focus(event.relatedTarget)}
      >
        {rows.map((row, index) => {
          if (!all && index >= FIRST_ROWS && index !== openRow) return null;
          const n = index + 1;
          const isOpen = index === openRow;
          const shown = isOpen ? open!.color : row.color;
          const start: Start = { from: row.ref ?? row.color, color: row.color };
          const write = (to: Color | null) => to !== null && run(replace(start, to));
          const count = row.uses;
          const plural = count === 1 ? 'one' : 'other';
          return (
            <div
              key={JSON.stringify(row.first)}
              role="group"
              aria-label={t(`selectionColours.row.${plural}`, { n, count })}
              title={t(`selectionColours.used.${plural}`, { count })}
              data-testid={`${rowId(index)}-row`}
              data-row={index}
              style={{
                ...ROW_STYLE,
                alignItems: row.ref === undefined ? 'flex-end' : 'center',
                margin: '6px 0',
              }}
            >
              <ColorWell
                label={t('selectionColours.pickerOf', { n })}
                name={t('selectionColours.nameOf', { n })}
                testId={`${rowId(index)}-picker`}
                identity={WELLS}
                target={isOpen ? target! : JSON.stringify(row.first)}
                value={colorHex(shown)}
                alpha={shown.a}
                onOpen={() => {
                  held.current = startAt(isOpen ? place! : row.first);
                }}
                command={(change) => {
                  const from = held.current;
                  const to = from === null ? null : changedColour(change, from.color);
                  return to === null ? null : replace(from!, to);
                }}
                relative
                run={run}
                screenPick={false}
              />
              {row.ref === undefined ? (
                <>
                  <TextField
                    label={t('selectionColours.colour', { n })}
                    testId={rowId(index)}
                    caption={t('field.colour')}
                    width={NARROW_FIELD}
                    value={colorHex(row.color)}
                    commit={(text) => write(parseHex(text, row.color.a))}
                  />
                  <AlphaField
                    label={t('selectionColours.alpha', { n })}
                    testId={`${rowId(index)}-alpha`}
                    value={roundAlpha(row.color.a)}
                    commit={(alpha) => write({ ...row.color, a: roundAlpha(alpha) })}
                  />
                </>
              ) : (
                <BindingChip
                  testId={rowId(index)}
                  state={refState(tables, row.ref, messages)}
                  swatch={false}
                />
              )}
            </div>
          );
        })}
        {rows.length > FIRST_ROWS && (
          <button type="button" aria-expanded={all} data-testid={ALL} onClick={() => setAll(!all)}>
            {all ? t('selectionColours.fewer') : t('selectionColours.all', { count: rows.length })}
          </button>
        )}
      </div>
    </Section>
  );
}

/** The test ID of the button that shows every row. */
const ALL = 'selection-colours-all';

/** The test ID of the row at `index`, which numbers from 1. */
const rowId = (index: number) => `selection-colour-${index + 1}`;
