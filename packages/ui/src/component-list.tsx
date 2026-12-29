import {
  useActivePage,
  useEditor,
  useEditorCommands,
  useEditorSelector,
  type CommandResult,
} from '@vector-studio/react';
import { useMemo, useState } from 'react';
import { componentRows, insertComponentCommand } from './component-model.js';
import { useMessageTable, useMessages } from './locale.js';
import { refusalText } from './property-model.js';

/**
 * V-101 contract, section 3: the document's components (test ID `components`), one button per
 * component named `Insert <name>` that places an instance at the centre of the view and selects
 * it; while a component is the scope, inside that component (V122-U1). Renders nothing while the
 * document has no component. A refusal shows its code below.
 */
export function ComponentList() {
  const editor = useEditor();
  const execute = useEditorCommands();
  const t = useMessages();
  const messages = useMessageTable();
  const document = useEditorSelector((snapshot) => snapshot.document);
  const active = useActivePage();
  const rows = useMemo(() => componentRows(document, active), [document, active]);
  const [result, setResult] = useState<CommandResult | null>(null);
  if (rows.length === 0) return null;
  return (
    <div role="group" aria-label={t('components.list')} data-testid="components">
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              aria-label={t('components.insert', { name: row.label })}
              title={t('components.insert', { name: row.label })}
              data-testid={`component-${row.id}`}
              style={{ width: '100%', textAlign: 'left' }}
              onClick={() => {
                const placed = execute(
                  insertComponentCommand(document, row.id, editor.getSnapshot()),
                );
                if (placed.ok) execute({ type: 'setSelection', ids: placed.ids });
                setResult(placed);
              }}
            >
              {row.label}
            </button>
          </li>
        ))}
      </ul>
      <output role="status" data-testid="components-refusal">
        {result === null ? '' : refusalText(result, messages)}
      </output>
    </div>
  );
}
