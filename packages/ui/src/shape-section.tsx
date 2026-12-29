import { useEditorSelector, useSelection } from '@vector-studio/react';
import { useState } from 'react';
import { NARROW_FIELD, Row, Section, TextField } from './fields.js';
import { usePanelCommands } from './label-drag.js';
import { useMessageTable } from './locale.js';
import { NUMBERS } from './number-input.js';
import { fieldIdentity, refusalText, selectedNodes } from './property-model.js';
import { ARC_FIELDS, arcFieldRule, arcFieldText, shapeEdit, shapeTarget } from './shape-model.js';

/** V131-L1: the sides of a polygon, or the start, sweep and ratio of an ellipse or its arc. */
export function ShapeSection() {
  const execute = usePanelCommands();
  const selection = useSelection();
  const messages = useMessageTable();
  const document = useEditorSelector((snapshot) => snapshot.document);
  // A refusal lasts until the selection changes, cleared during render as in AlignSection.
  const key = JSON.stringify(selection);
  const [refusal, setRefusal] = useState({ selection: key, text: '' });
  if (refusal.selection !== key) setRefusal({ selection: key, text: '' });
  const nodes = selectedNodes(document, selection);
  const target = shapeTarget(nodes);
  if (target === null) return null;
  const commit = (field: Parameters<typeof shapeEdit>[1], text: string) => {
    const edit = shapeEdit(target, field, text);
    if (edit === null) return false;
    const result = edit === 'unchanged' ? null : execute(edit);
    setRefusal({ selection: key, text: result === null ? '' : refusalText(result, messages) });
    return result === null || result.ok;
  };
  const identity = fieldIdentity(nodes);
  return (
    <div style={{ fontSize: 13 }}>
      <Section legend={target.kind === 'polygon' ? 'Polygon' : 'Arc'}>
        <Row end>
          {target.kind === 'polygon' ? (
            <TextField
              identity={identity}
              label="Sides"
              caption="Sides"
              number={NUMBERS.polygonSides}
              value={String(target.shape.sides)}
              commit={(text) => commit('sides', text)}
            />
          ) : (
            ARC_FIELDS.map(({ field, label, suffix }) => (
              <TextField
                key={field}
                identity={identity}
                label={label}
                caption={label}
                width={NARROW_FIELD}
                suffix={suffix}
                number={arcFieldRule(target.shown, field)}
                value={arcFieldText(target.shown, field)}
                commit={(text) => commit(field, text)}
              />
            ))
          )}
        </Row>
        {refusal.text !== '' && (
          <p data-testid="shape-refusal" role="status" style={{ color: 'var(--vs-danger, #b00)' }}>
            {refusal.text}
          </p>
        )}
      </Section>
    </div>
  );
}
