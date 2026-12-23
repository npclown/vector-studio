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

/** The align and distribute buttons for the selection; nothing without one. */
export function AlignSection() {
  const execute = useEditorCommands();
  const selection = useSelection();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const keymap = useEditorSelector((snapshot) => snapshot.keymap);
  // A refusal shows only while the selection it was made on stays selected.
  const [refusal, setRefusal] = useState({ selection: '', text: '' });
  if (selection.length === 0) return null;
  const key = JSON.stringify(selection);
  const status = refusal.selection === key ? refusal.text : '';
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
    <fieldset style={{ fontSize: 13 }}>
      <legend>Align</legend>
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
      {status !== '' && (
        <p data-testid="align-refusal" role="status" style={{ color: '#b00' }}>
          {status}
        </p>
      )}
    </fieldset>
  );
}
