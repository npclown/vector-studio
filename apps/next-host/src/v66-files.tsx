import { useEditor } from '@vector-studio/react';
import { clearInstanceFocus } from '@vector-studio/ui';
import type { DocumentV8 } from '@vector-studio/editor-core';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ignoreRepeat } from './v51-new-file-button';
import {
  MAX_NAME_LENGTH,
  UNTITLED,
  type FileResult,
  type LeaveResult,
  type Removal,
  type StoredFile,
  type StoredFiles,
} from './v66-stored-files';

// V-66 contract (docs/plans/viz-v66-stored-files-contract.md): the studio's "File" section, its
// dialog (V66-H4) and the question before unsaved work is left (V66-H7).

/** A change of file that may first have to ask; `leaving` is the document agreed to be lost. */
type FileChange = (leaving?: DocumentV8) => Promise<LeaveResult>;

export type FileChanges = Readonly<{
  /** Runs a change; null when it asks instead, or another change is still running. */
  run(change: FileChange): Promise<Exclude<LeaveResult, { code: 'file.unsaved' }> | null>;
  question: ReactNode;
}>;

const focusCanvas = () =>
  document
    .querySelector<HTMLElement>('.vs-studio .vs-canvas canvas')
    ?.focus({ preventScroll: true });

const failureText = ({ code, path }: { code: string; path: string }) =>
  code === 'file.missing'
    ? 'This file is no longer in this browser.'
    : code === 'file.name-not-saved'
      ? 'The browser did not store the name.'
      : code === 'persistence.conflict'
        ? 'Another tab has saved this file since. It was not deleted.'
        : `That did not work: ${code} ${path}`.trimEnd();

/** V66-H7: runs changes of file and asks before unsaved work is lost. */
export function useFileChanges({
  conflict,
  onSave,
  onFileStatus,
}: {
  /** The browser holds another saved version of this file (V43-H3). */
  conflict: boolean;
  onSave: () => void;
  onFileStatus: (status: string) => void;
}): FileChanges {
  const dialog = useRef<HTMLDialogElement>(null);
  const [asked, setAsked] = useState<{ change: FileChange; document: DocumentV8 } | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const title = useId();
  const text = useId();
  useEffect(() => {
    if (asked !== null && dialog.current?.open === false) dialog.current.showModal();
  }, [asked]);
  const run = async (change: FileChange, leaving?: DocumentV8) => {
    const result = await change(leaving);
    if (result.ok) return result;
    if (result.code === 'file.busy') return null;
    if (result.code !== 'file.unsaved') return result;
    setDownloaded(false);
    setAsked({ change, document: result.document });
    return null;
  };
  const leave = async () => {
    if (asked === null) return;
    dialog.current?.close();
    const result = await run(asked.change, asked.document);
    if (result === null) return;
    onFileStatus(result.ok ? '' : `error ${result.code} ${result.path}`.trimEnd());
    if (result.ok) focusCanvas();
  };
  return {
    run: (change) => run(change),
    question: (
      <dialog
        ref={dialog}
        className="vs-dialog"
        data-testid="leave-dialog"
        aria-labelledby={title}
        aria-describedby={text}
        onKeyDown={ignoreRepeat}
        onClose={() => setAsked(null)}
      >
        <h2 id={title}>Leave without saving?</h2>
        <div id={text}>
          <p>
            The latest changes are not saved in this browser and will be lost. To keep them, save
            them to a file first.
          </p>
          {conflict && <p>The other saved version of this file is kept.</p>}
        </div>
        <p role="status">
          {downloaded && 'Download started. Check that you have the file before you leave.'}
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
          <button type="button" className="vs-dialog-danger" onClick={() => void leave()}>
            Leave
          </button>
        </div>
      </dialog>
    ),
  };
}

const usedText = (used: number | null): string =>
  used === null
    ? ''
    : new Date(used).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The row being renamed or asked about. */
type RowMode =
  | Readonly<{ kind: 'rename'; key: string }>
  | Readonly<{ kind: 'delete'; key: string; removal: Extract<Removal, { ok: true }> }>;

/** A deleted file and how to bring it back. */
type Deleted = Readonly<{ file: StoredFile; undo: () => Promise<FileResult> }>;

function RenameField({
  file,
  onDone,
}: {
  file: StoredFile;
  onDone: (name: string | null) => void;
}) {
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <input
      autoFocus
      aria-label="file name"
      defaultValue={file.name}
      maxLength={MAX_NAME_LENGTH}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        // Prevented, Escape does not also close the dialog.
        event.preventDefault();
        finish(event.key === 'Enter' ? event.currentTarget.value : null);
      }}
    />
  );
}

/** V66-H4: the current file's name, and the dialog that lists every stored file. */
export function FileSection({
  files,
  name,
  opening,
  changes,
  onFileStatus,
}: {
  files: StoredFiles;
  name: string;
  /** Saved work is being opened. */
  opening: boolean;
  changes: FileChanges;
  onFileStatus: (status: string) => void;
}) {
  const editor = useEditor();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [list, setList] = useState<readonly StoredFile[]>([]);
  const [mode, setMode] = useState<RowMode | null>(null);
  const [message, setMessage] = useState('');
  /** V76-H3: the last delete, which can be undone while the dialog stays open. */
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const deletedText = useId();
  /** The control that gets focus once it is there again. */
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    const selector = focusNext.current;
    focusNext.current = null;
    dialog.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [mode, list, deleted]);
  const rowControl = (key: string, control: string) =>
    `[data-file="${CSS.escape(key)}"] [data-control="${control}"]`;

  /** Counts the times the dialog closed. */
  const closed = useRef(0);
  const busy = useRef(false);

  const refresh = async () => {
    const result = await files.list();
    if (result.ok) setList(result.files);
    else setMessage(failureText(result));
  };
  const show = async () => {
    clearInstanceFocus(editor);
    setMessage('');
    setList([]);
    dialog.current?.showModal();
    await refresh();
  };
  const onClose = () => {
    closed.current += 1;
    setDeleted(null);
    endMode();
  };
  const endMode = () => {
    if (mode?.kind === 'delete') mode.removal.cancel();
    setMode(null);
  };
  const choose = async (file: StoredFile) => {
    if (!file.current) {
      setMessage('');
      let asks = true;
      const result = await changes.run(async (leaving) => {
        const answer = await files.open(file.key, leaving);
        asks = !answer.ok && answer.code === 'file.unsaved';
        return answer;
      });
      if (result === null) {
        // The question takes this dialog's place.
        if (asks) dialog.current?.close();
        return;
      }
      if (!result.ok) {
        setMessage(failureText(result));
        await refresh();
        return;
      }
      onFileStatus('');
    }
    dialog.current?.close();
    focusCanvas();
  };
  const rename = async (file: StoredFile, wanted: string | null) => {
    focusNext.current = rowControl(file.key, 'rename');
    setMode(null);
    if (wanted === null) return;
    const result = files.rename(file.key, wanted);
    setMessage(result.ok ? '' : failureText(result));
    await refresh();
  };
  const asking = useRef(false);
  const ask = async (file: StoredFile) => {
    if (asking.current) return;
    asking.current = true;
    setMessage('');
    const removal = await files.askRemoval(file.key);
    asking.current = false;
    if (!removal.ok) {
      setMessage(failureText(removal));
      await refresh();
      return;
    }
    if (dialog.current?.open !== true) {
      removal.cancel();
      return;
    }
    focusNext.current = rowControl(file.key, 'keep');
    setMode({ kind: 'delete', key: file.key, removal });
  };
  /** Runs a delete or an undo, one at a time; null when the dialog closed meanwhile. */
  const inDialog = async <T,>(run: () => Promise<T>): Promise<T | null> => {
    if (busy.current) return null;
    busy.current = true;
    const visit = closed.current;
    const result = await run();
    busy.current = false;
    if (visit === closed.current) return result;
    // Opened again meanwhile, it may show the list from before.
    if (dialog.current?.open === true) await refresh();
    return null;
  };
  const remove = async (file: StoredFile, removal: Extract<Removal, { ok: true }>) => {
    const result = await inDialog(() => removal.confirm());
    if (result === null) return;
    const undo = result.ok ? result.undo : null;
    focusNext.current = `[data-control="${undo === null ? 'close' : 'undo'}"]`;
    setMode(null);
    if (result.ok) setDeleted(undo === null ? null : { file, undo });
    setMessage(result.ok ? '' : failureText(result));
    await refresh();
  };
  const undo = async ({ file, undo: putBack }: Deleted) => {
    // The list is read before Undo goes, so the row is there to get focus.
    const done = await inDialog(async () => ({
      result: await putBack(),
      listed: await files.list(),
    }));
    if (done === null) return;
    const { result, listed } = done;
    const taken = !result.ok && result.code === 'persistence.conflict';
    const unnamed = !result.ok && result.code === 'file.name-not-saved';
    setMessage(
      taken
        ? 'Another tab has stored this file again. That version was kept.'
        : unnamed
          ? `The file is back as “${UNTITLED}”. The browser did not store its name.`
          : !result.ok
            ? failureText(result)
            : listed.ok
              ? ''
              : failureText(listed),
    );
    if (listed.ok) setList(listed.files);
    if (!result.ok && !taken && !unnamed) return;
    const row = listed.ok && listed.files.some(({ key }) => key === file.key);
    focusNext.current = row ? rowControl(file.key, 'delete') : '[data-control="close"]';
    setDeleted(null);
  };

  return (
    <section className="vs-files">
      <h2 className="vs-heading">File</h2>
      <button
        type="button"
        data-testid="files"
        aria-haspopup="dialog"
        title={`${name}: show the files in this browser`}
        disabled={opening}
        onKeyDown={ignoreRepeat}
        onClick={() => void show()}
      >
        <span className="vs-file-name">{name}</span>
        <span className="vs-muted">All files</span>
      </button>
      <dialog
        ref={dialog}
        className="vs-dialog vs-files-dialog"
        data-testid="files-dialog"
        aria-labelledby={title}
        onKeyDown={ignoreRepeat}
        onClose={onClose}
      >
        <h2 id={title}>Files in this browser</h2>
        <ul>
          {list.map((file) => (
            <li key={file.key} data-file={file.key} data-current={file.current}>
              {mode?.key === file.key && mode.kind === 'rename' ? (
                <RenameField file={file} onDone={(wanted) => void rename(file, wanted)} />
              ) : mode?.key === file.key && mode.kind === 'delete' ? (
                <>
                  <span className="vs-file-name">
                    Delete “{file.name}”?{mode.removal.undoable ? '' : ' This cannot be undone.'}
                  </span>
                  <button
                    type="button"
                    className="vs-dialog-danger"
                    onClick={() => void remove(file, mode.removal)}
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    data-control="keep"
                    onClick={() => {
                      focusNext.current = rowControl(file.key, 'delete');
                      endMode();
                    }}
                  >
                    Keep
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="vs-file-open"
                    aria-current={file.current ? 'true' : undefined}
                    onClick={() => void choose(file)}
                  >
                    <span className="vs-file-name">{file.name}</span>
                    <span className="vs-muted">
                      {[
                        file.current ? 'Open now' : '',
                        file.stored ? usedText(file.used) : 'Not stored yet',
                      ]
                        .filter((part) => part !== '')
                        .join(', ')}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-control="rename"
                    aria-label={`Rename ${file.name}`}
                    onClick={() => {
                      endMode();
                      setMode({ kind: 'rename', key: file.key });
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    data-control="delete"
                    aria-label={`Delete ${file.name}`}
                    disabled={file.current}
                    title={file.current ? 'Open another file to delete this one' : undefined}
                    onClick={() => {
                      endMode();
                      void ask(file);
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {deleted !== null && (
          <p>
            <span id={deletedText}>Deleted “{deleted.file.name}”.</span>{' '}
            <button
              type="button"
              data-control="undo"
              aria-describedby={deletedText}
              onClick={() => void undo(deleted)}
            >
              Undo
            </button>
          </p>
        )}
        <p role="status">{message}</p>
        <div className="vs-dialog-actions">
          <button type="button" data-control="close" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </section>
  );
}
