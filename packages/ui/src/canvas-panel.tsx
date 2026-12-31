import { useActivePage, useEditorSelector, useSelection, type Command } from '@vector-studio/react';
import {
  backgroundCommand,
  canvasFields,
  gridColorCommand,
  gridOpacityCommand,
  gridSizeCommand,
} from './canvas-model.js';
import { ColorWell } from './color-controls.js';
import { useControlKeys } from './field-keys.js';
import { Row, TextField } from './fields.js';
import { usePanelCommands } from './label-drag.js';
import { useMessages } from './locale.js';
import { NUMBERS } from './number-input.js';
import { PickerHost } from './picker-host.js';

/**
 * V-41 contract, V41-U1: the property panel's Canvas section, shown while nothing is selected:
 * the active page's background colour, and its canvas grid's colour, opacity and size. Each
 * commit is one `setPageCanvas`; a field whose text is not a value or whose command is refused is
 * marked `aria-invalid`.
 */
export function CanvasSection() {
  return (
    <PickerHost>
      <CanvasFields />
    </PickerHost>
  );
}

function CanvasFields() {
  const keys = useControlKeys();
  const t = useMessages();
  const execute = usePanelCommands();
  const selection = useSelection();
  const activePage = useActivePage();
  const page = useEditorSelector((snapshot) =>
    snapshot.document.pages.find((entry) => entry.id === activePage),
  );
  if (selection.length > 0 || page === undefined) return null;
  const fields = canvasFields(page);
  const run = (command: Command | null) => command !== null && execute(command).ok;
  return (
    <fieldset data-testid="canvas-panel" {...keys}>
      <legend>{t('panel.canvas')}</legend>
      <Row end>
        <TextField
          identity={page.id}
          label={t('canvas.backgroundOf')}
          caption={t('canvas.background')}
          value={fields.background}
          commit={(text) => run(backgroundCommand(page, text))}
        />
        <ColorWell
          label={t('canvas.backgroundPicker')}
          name={t('canvas.backgroundOf')}
          testId="canvas-background-picker"
          target={page.id}
          value={fields.background}
          command={(hex) => backgroundCommand(page, hex)}
          run={run}
        />
      </Row>
      <Row end>
        <TextField
          identity={page.id}
          label={t('canvas.gridColourOf')}
          caption={t('canvas.gridColour')}
          value={fields.gridColor}
          commit={(text) => run(gridColorCommand(page, text))}
        />
        <ColorWell
          label={t('canvas.gridColourPicker')}
          name={t('canvas.gridColourOf')}
          testId="canvas-grid-colour-picker"
          target={page.id}
          value={fields.gridColor}
          command={(hex) => gridColorCommand(page, hex)}
          run={run}
        />
        <TextField
          identity={page.id}
          label={t('canvas.gridOpacityOf')}
          number={NUMBERS.opacity}
          caption={t('canvas.gridOpacity')}
          suffix="%"
          value={fields.gridOpacity}
          commit={(text) => run(gridOpacityCommand(page, text))}
        />
      </Row>
      <Row end>
        <TextField
          identity={page.id}
          label={t('canvas.gridSizeOf')}
          number={NUMBERS.gridSize}
          caption={t('canvas.gridSize')}
          value={fields.gridSize}
          commit={(text) => run(gridSizeCommand(page, text))}
        />
      </Row>
    </fieldset>
  );
}
