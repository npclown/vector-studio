import { useEditor } from '@vector-studio/react';
import { clearInstanceFocus } from '@vector-studio/ui';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { isBlankDocument, startNewDocument } from './v51-new-document';

/** A held Enter presses once: focus moves between the button and the dialog under it. */
const ignoreRepeat = (event: KeyboardEvent) => {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
};

/** Props of `NewFileButton`. */
export type NewFileButtonProps = Readonly<{
  /** Saved work is being opened: a new document now would conflict with it (V43-H5). */
  opening: boolean;
  /** The browser holds other saved work (V43-H3), which the question then mentions. */
  conflict: boolean;
  /** Downloads the current document. */
  onSave: () => void;
  onFileStatus: (status: string) => void;
}>;

/**
 * V-51: "New file". It asks before it replaces a document that is not blank; the question's own
 * "Save file" never goes on by itself, since a page cannot tell whether a download was kept.
 */
export function NewFileButton({ opening, conflict, onSave, onFileStatus }: NewFileButtonProps) {
  const editor = useEditor();
  const dialog = useRef<HTMLDialogElement>(null);
  const [downloaded, setDownloaded] = useState(false);
  const title = useId();
  const question = useId();
  const start = () => {
    const result = startNewDocument(editor);
    onFileStatus(result.ok ? '' : `error ${result.code} ${result.path}`.trimEnd());
    dialog.current?.close();
  };
  const press = () => {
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
        New file
      </button>
      <dialog
        ref={dialog}
        className="vs-dialog"
        data-testid="new-file-dialog"
        aria-labelledby={title}
        aria-describedby={question}
        onKeyDown={ignoreRepeat}
      >
        <h2 id={title}>Start a new file?</h2>
        <div id={question}>
          <p>
            The current document will be replaced, and this cannot be undone. To keep it, save it to
            a file first.
          </p>
          {conflict && (
            <p>
              Other saved work exists in this browser. It is kept unless you press “Save this
              version”.
            </p>
          )}
        </div>
        <p role="status">
          {downloaded && 'Download started. Check that you have the file before you start new.'}
        </p>
        <div className="vs-dialog-actions">
          <button
            type="button"
            onClick={() => {
              onSave();
              setDownloaded(true);
            }}
          >
            Save file
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className="vs-dialog-danger" onClick={start}>
            Start new
          </button>
        </div>
      </dialog>
    </>
  );
}
