import {
  useEditorQuery,
  useEditorSelector,
  useSelection,
  type Command,
  type DistributeAxis,
} from '@vector-studio/react';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { alignButtons, spacingCommand, type AlignButton } from './align-model.js';
import { numberText } from './appearance-model.js';
import { FieldOwner, TextField } from './fields.js';
import { Icon } from './icons.js';
import { usePanelCommands } from './label-drag.js';
import { NUMBERS } from './number-input.js';
import { useMessageTable } from './locale.js';
import { refusalText } from './property-model.js';

// V-42 contract, section 2: the property panel's Align section, with V-151's second line.

// One line in the studio's 280 px column, scroll bar included (V42-U1).
const BUTTON = {
  width: 26,
  height: 26,
  padding: 0,
  display: 'grid',
  placeItems: 'center',
  flex: 'none',
} as const;

// V146-R1: the legend names the group and is not shown.
const HIDDEN_LEGEND = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
} as const;

/** Runs one command; false when the editor refused it. */
type Run = (command: Command) => boolean;

/** The least width of a spacing field, that of Transform's (V146-F2). */
const SPACING_WIDTH = 72;

const SPACINGS = {
  horizontal: { caption: 'Horizontal', label: 'Horizontal spacing' },
  vertical: { caption: 'Vertical', label: 'Vertical spacing' },
} as const;

/** V151-P2: the space between the columns or the rows; null shows "mixed". */
function SpacingField({
  axis,
  value,
  selection,
  run,
  tidy,
}: {
  axis: DistributeAxis;
  value: number | null;
  selection: readonly string[];
  run: Run;
  tidy: RefObject<HTMLButtonElement | null>;
}) {
  const { caption, label } = SPACINGS[axis];
  const box = useRef<HTMLSpanElement>(null);
  // V151-P1: an edit can make the columns or rows one, which takes this field away. A held arrow key
  // must not go on to the canvas then, so the focus goes to "Tidy up" while the input still has it.
  useLayoutEffect(() => {
    const field = box.current!;
    return () => {
      const { activeElement } = field.getRootNode() as Document | ShadowRoot;
      if (field.contains(activeElement)) tidy.current?.focus();
    };
  }, [tidy]);
  return (
    <span ref={box} style={{ display: 'contents' }}>
      <TextField
        label={label}
        caption={caption}
        width={SPACING_WIDTH}
        testId={`spacing-${axis}`}
        number={NUMBERS.gap}
        value={value === null ? null : numberText(value)}
        commit={(text) => {
          const command = spacingCommand(selection, axis, text);
          return command !== null && run(command);
        }}
      />
    </span>
  );
}

/** V151-P1: "Tidy up", then the space between the columns and between the rows where there are any. */
function TidyLine({
  button,
  selection,
  run,
}: {
  button: AlignButton;
  selection: readonly string[];
  run: Run;
}) {
  const spacing = useEditorQuery({ type: 'selectionSpacing' });
  const tidy = useRef<HTMLButtonElement>(null);
  const field = (axis: DistributeAxis, value: number | null) => (
    <SpacingField axis={axis} value={value} selection={selection} run={run} tidy={tidy} />
  );
  return (
    <div
      data-testid="tidy-row"
      style={{ display: 'flex', gap: 4, alignItems: 'flex-end', marginTop: 6 }}
      onKeyDown={(event) => {
        // The Enter that takes its field away, and its repeats while it is held, would go on to press
        // "Tidy up", which has the focus now.
        if (event.key === 'Enter' && (event.repeat || event.target !== tidy.current)) {
          event.preventDefault();
        }
      }}
    >
      <ActionButton button={button} run={run} ref={tidy} />
      {spacing !== null && spacing.columns > 1 && field('horizontal', spacing.horizontal)}
      {spacing !== null && spacing.rows > 1 && field('vertical', spacing.vertical)}
    </div>
  );
}

function ActionButton({
  button: { testId, label, title, command },
  run,
  ref,
}: {
  button: AlignButton;
  run: Run;
  ref?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      data-testid={testId}
      aria-label={label}
      title={title}
      disabled={command === null}
      style={BUTTON}
      onClick={() => {
        if (command !== null) run(command);
      }}
    >
      <Icon name={testId} />
    </button>
  );
}

/** The align and distribute buttons for the selection, and V-151's line; nothing without one. */
export function AlignSection() {
  const execute = usePanelCommands();
  const selection = useSelection();
  const messages = useMessageTable();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  // A refusal lasts until the selection changes (V42-U4): cleared during render, React's
  // "previous render" state pattern, so reselecting the same layers does not bring it back.
  const key = JSON.stringify(selection);
  const [refusal, setRefusal] = useState({ selection: key, text: '' });
  if (refusal.selection !== key) setRefusal({ selection: key, text: '' });
  if (selection.length === 0) return null;
  const { align, distribute, tidy } = alignButtons(document, selection, keymap);
  const run: Run = (command) => {
    const result = execute(command);
    setRefusal({ selection: key, text: refusalText(result, messages) });
    return result.ok;
  };
  const button = (entry: AlignButton) => (
    <ActionButton key={entry.testId} button={entry} run={run} />
  );
  return (
    <fieldset style={{ fontSize: 13, position: 'relative' }}>
      <legend style={HIDDEN_LEGEND}>Align</legend>
      <div data-testid="align-row" style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
        {align.map(button)}
        <span
          aria-hidden="true"
          style={{
            width: 1,
            height: 16,
            margin: '0 2px',
            background: 'currentColor',
            opacity: 0.2,
          }}
        />
        {distribute.map(button)}
      </div>
      {tidy !== null && (
        <FieldOwner value={key}>
          <TidyLine button={tidy} selection={selection} run={run} />
        </FieldOwner>
      )}
      {refusal.text !== '' && (
        <p data-testid="align-refusal" role="status" style={{ color: 'var(--vs-danger, #b00)' }}>
          {refusal.text}
        </p>
      )}
    </fieldset>
  );
}
