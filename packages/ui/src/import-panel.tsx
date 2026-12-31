import { importSvgFiles, useEditor } from '@vector-studio/react';
import { useRef, useState } from 'react';
import { useControlKeys } from './field-keys.js';
import { importMessages } from './import-model.js';
import { useMessages, useMessageTable } from './locale.js';
import { formatMessage, type Messages } from './messages.js';

// V-33 SVG import contract (docs/plans/viz-v33-svg-import-contract.md), V33-U1: the Import
// section. Its button opens a file chooser; each chosen SVG file is pasted at the viewport
// centre as editable nodes through the public `paste` command (`importSvgFiles`).

/**
 * The Import section (V33-U1): an `Import SVG…` button opening a file chooser for `.svg` files
 * (several allowed), imported centred on the viewport, with a status line per V33-U1.
 */
export function ImportPanel() {
  const t = useMessages();
  const messages = useMessageTable();
  const editor = useEditor();
  const input = useRef<HTMLInputElement>(null);
  const keys = useControlKeys();
  const [busy, setBusy] = useState(false);
  // Made when they are drawn, so that they follow the language.
  const [shown, setShown] = useState<{ lines: (messages: Messages) => readonly string[] } | null>(
    null,
  );

  const run = async (files: FileList | null) => {
    if (files === null || files.length === 0) return;
    setBusy(true);
    try {
      const outcomes = await importSvgFiles(editor, files);
      setShown({ lines: (words) => importMessages(outcomes, words) });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setShown({ lines: (words) => [formatMessage(words['import.failed'], { reason })] });
    } finally {
      setBusy(false);
      // The same file can be chosen again.
      if (input.current !== null) input.current.value = '';
    }
  };

  return (
    <fieldset className="vs-import" data-testid="import-panel" {...keys}>
      <legend>{t('panel.import')}</legend>
      <input
        ref={input}
        type="file"
        accept=".svg,image/svg+xml"
        multiple
        hidden
        data-testid="import-file"
        onChange={(event) => void run(event.currentTarget.files)}
      />
      <button
        type="button"
        data-testid="import-button"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {t('import.button')}
      </button>
      {(shown?.lines(messages) ?? []).map((line, index) => (
        <span key={index} role="status" data-testid="import-message">
          {line}
        </span>
      ))}
    </fieldset>
  );
}
