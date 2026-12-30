import { useEditorSelector, useSelection, type CommandResult } from '@vector-studio/react';
import { useState } from 'react';
import { numberText } from './appearance-model.js';
import { NARROW_FIELD, Row, Section, TextField } from './fields.js';
import { usePanelCommands } from './label-drag.js';
import { useMessages, useMessageTable } from './locale.js';
import { NUMBERS } from './number-input.js';
import { fieldIdentity, refusalText, selectedNodes } from './property-model.js';
import { ARC_FIELDS, arcFieldRule, arcFieldText, shapeEdit, shapeTarget } from './shape-model.js';

/**
 * V131-L1, V170-C2: the sides and the corner radius of a polygon, or the start, sweep and ratio of
 * an ellipse or its arc.
 */
export function ShapeSection() {
  const execute = usePanelCommands();
  const selection = useSelection();
  const t = useMessages();
  const messages = useMessageTable();
  const document = useEditorSelector((snapshot) => snapshot.document);
  // A refusal lasts until the selection changes, cleared during render as in AlignSection.
  const key = JSON.stringify(selection);
  const [last, setLast] = useState<{ selection: string; result: CommandResult | null }>({
    selection: key,
    result: null,
  });
  if (last.selection !== key) setLast({ selection: key, result: null });
  const nodes = selectedNodes(document, selection);
  const target = shapeTarget(nodes);
  if (target === null) return null;
  const commit = (field: Parameters<typeof shapeEdit>[1], text: string) => {
    const edit = shapeEdit(target, field, text);
    if (edit === null) return false;
    const result = edit === 'unchanged' ? null : execute(edit);
    setLast({ selection: key, result });
    return result === null || result.ok;
  };
  const refusal = last.result === null ? '' : refusalText(last.result, messages);
  const identity = fieldIdentity(nodes);
  return (
    <div style={{ fontSize: 13 }}>
      <Section legend={t(`panel.${target.kind}`)}>
        <Row end>
          {target.kind === 'polygon' ? (
            <>
              <TextField
                identity={identity}
                label={t('toolbar.sides')}
                caption={t('toolbar.sides')}
                number={NUMBERS.polygonSides}
                value={String(target.shape.sides)}
                commit={(text) => commit('sides', text)}
              />
              <TextField
                identity={identity}
                label={t('shape.cornerRadius')}
                caption={t('shape.cornerRadius')}
                testId="shape-corner-radius"
                number={NUMBERS.length}
                value={numberText(target.shape.radius ?? 0)}
                commit={(text) => commit('radius', text)}
              />
            </>
          ) : (
            ARC_FIELDS.map(({ field, label, suffix }) => (
              <TextField
                key={field}
                identity={identity}
                label={t(label)}
                caption={t(label)}
                width={NARROW_FIELD}
                suffix={suffix}
                number={arcFieldRule(target.shown, field)}
                value={arcFieldText(target.shown, field)}
                commit={(text) => commit(field, text)}
              />
            ))
          )}
        </Row>
        {refusal !== '' && (
          <p data-testid="shape-refusal" role="status" style={{ color: 'var(--vs-danger, #b00)' }}>
            {refusal}
          </p>
        )}
      </Section>
    </div>
  );
}
