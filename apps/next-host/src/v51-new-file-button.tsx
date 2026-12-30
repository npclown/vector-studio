import { useEditor } from '@vector-studio/react';
import { clearInstanceFocus } from '@vector-studio/ui';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { isBlankDocument, startNewDocument } from './v51-new-document';
import { useStudioWords } from './v162-locale';
import { fileStatus, type FileStatus } from './v66-stored-files';

/** A held Enter presses once: focus moves between the button and the dialog under it. */
export const ignoreRepeat = (event: KeyboardEvent) => {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
};

/** Props of `NewFileButton`. */
export type NewFileButtonProps = Readonly<{
  /** Saved work is being opened: a new document now would conflict with it (V43-H5). */
  opening: boolean;
  /**
   * V66-H6: where the browser stores files, makes a new one in place of the question and the
   * replacement below.
   */
  onNew: (() => void) | undefined;
  /** Downloads the current document. */
  onSave: () => void;
  onFileStatus: (status: FileStatus) => void;
}>;

/**
 * V-51: "New file". It asks before it replaces a document that is not blank; the question's own
 * "Save file" never goes on by itself, since a page cannot tell whether a download was kept.
 */
export function NewFileButton({ opening, onNew, onSave, onFileStatus }: NewFileButtonProps) {
  const editor = useEditor();
  const { t, messages } = useStudioWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const [downloaded, setDownloaded] = useState(false);
  const title = useId();
  const question = useId();
  const start = () => {
    const result = startNewDocument(editor);
    onFileStatus(fileStatus(result, messages));
    dialog.current?.close();
  };
  const press = () => {
    if (onNew !== undefined) {
      clearInstanceFocus(editor);
      onNew();
      return;
    }
    if (isBlankDocument(editor.getSnapshot().document)) {
      start();
      return;
    }
    // A focused instance layer would take the dialog's first Escape.
    clearInstanceFocus(editor);
    setDownloaded(false);
    dialog.current?.showModal();
  };
  return (
    <>
      <button
        type="button"
        data-testid="new-file"
        disabled={opening}
        onKeyDown={ignoreRepeat}
        onClick={press}
      >
        {t('file.new')}
      </button>
      <dialog
        ref={dialog}
        className="vs-dialog"
        data-testid="new-file-dialog"
        aria-labelledby={title}
        aria-describedby={question}
        onKeyDown={ignoreRepeat}
      >
        <h2 id={title}>{t('new.title')}</h2>
        <div id={question}>
          <p>{t('new.text')}</p>
        </div>
        <p role="status">{downloaded && t('new.downloaded')}</p>
        <div className="vs-dialog-actions">
          <button
            type="button"
            onClick={() => {
              onSave();
              setDownloaded(true);
            }}
          >
            {t('file.save')}
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            {t('dialog.cancel')}
          </button>
          <button type="button" className="vs-dialog-danger" onClick={start}>
            {t('new.start')}
          </button>
        </div>
      </dialog>
    </>
  );
}
