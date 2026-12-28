import { useEditorCommands, useEditorSelector, useSelection } from '@vector-studio/react';
import { useState } from 'react';
import { alignButtons, type AlignButton } from './align-model.js';
import { Icon } from './icons.js';
import { refusalText } from './property-model.js';

// V-42 contract, section 2: the property panel's Align section.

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

/** The align and distribute buttons for the selection; nothing without one. */
export function AlignSection() {
  const execute = useEditorCommands();
  const selection = useSelection();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  // A refusal lasts until the selection changes (V42-U4): cleared during render, React's
  // "previous render" state pattern, so reselecting the same layers does not bring it back.
  const key = JSON.stringify(selection);
  const [refusal, setRefusal] = useState({ selection: key, text: '' });
  if (refusal.selection !== key) setRefusal({ selection: key, text: '' });
  if (selection.length === 0) return null;
  const { align, distribute } = alignButtons(document, selection, keymap);
  const button = ({ testId, label, title, command }: AlignButton) => (
    <button
      key={testId}
      type="button"
      data-testid={testId}
      aria-label={label}
      title={title}
      disabled={command === null}
      style={BUTTON}
      onClick={() => {
        if (command !== null) {
          setRefusal({ selection: key, text: refusalText(execute(command)) });
        }
      }}
    >
      <Icon name={testId} />
    </button>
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
      {refusal.text !== '' && (
        <p data-testid="align-refusal" role="status" style={{ color: '#b00' }}>
          {refusal.text}
        </p>
      )}
    </fieldset>
  );
}
