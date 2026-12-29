import { useEditor } from '@vector-studio/react';
import { clearInstanceFocus } from '@vector-studio/ui';
import type { VersionInfo } from '@vector-studio/persistence-idb';
import { useEffect, useId, useRef, useState } from 'react';
import { ignoreRepeat } from './v51-new-file-button';
import { downloadText, focusCanvas, RenameField, usedText, type FileChanges } from './v66-files';
import {
  MAX_NAME_LENGTH,
  sizeText,
  textRefusal,
  versionFailureText,
  versionsRoomText,
  type Failure,
  type FileResult,
  type LeaveResult,
  type StoredFiles,
} from './v66-stored-files';

// V-158 contract (docs/plans/viz-v158-named-versions-contract.md), H1: the button "Version
// history" of the studio's "File" section and its dialog. The rules are in v158-versions.ts.

/** The row being renamed or asked about. */
type RowMode = Readonly<{ kind: 'rename' | 'restore' | 'delete'; id: string }>;

const sentence = (code: Failure['code']) => versionFailureText({ ok: false, code, path: '' });
const STATE_TEXT = {
  newer: sentence('persistence.version-newer'),
  damaged: sentence('persistence.version-damaged'),
};
const CLOSE = '[data-control="close"]';

export function VersionHistory({
  versions,
  fileName,
  opening,
  changes,
  onFileStatus,
}: {
  versions: StoredFiles['versions'];
  /** The name of the file on screen. */
  fileName: string;
  /** Saved work is being opened. */
  opening: boolean;
  changes: FileChanges;
  onFileStatus: (status: string) => void;
}) {
  const editor = useEditor();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  /** Null until it has been read. */
  const [list, setList] = useState<readonly VersionInfo[] | null>(null);
  const [room, setRoom] = useState({});
  /** V158-S4: the versions whose text was refused since the dialog opened. */
  const [refused, setRefused] = useState<ReadonlyMap<string, 'newer' | 'damaged'>>(new Map());
  const [mode, setMode] = useState<RowMode | null>(null);
  const [newName, setNewName] = useState('');
  const [message, setMessage] = useState('');
  /** The control that gets focus once it is there again. */
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    const selector = focusNext.current;
    focusNext.current = null;
    dialog.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [mode, list]);
  const rowControl = (id: string, control: string) =>
    `[data-version="${CSS.escape(id)}"] [data-control="${control}"]`;

  /** Counts the times the dialog closed. */
  const closed = useRef(0);
  const running = useRef(false);

  /** Reads the list again; `told` keeps the message shown if that fails. */
  const refresh = async (told = false) => {
    const visit = closed.current;
    void versions.room().then((now) => {
      if (visit === closed.current) setRoom(now);
    });
    const listed = await versions.list();
    if (visit !== closed.current) return;
    if (listed.ok) setList(listed.versions);
    else if (!told) setMessage(`The versions of this file cannot be read: ${listed.code}`);
  };
  const show = () => {
    clearInstanceFocus(editor);
    setList(null);
    setRefused(new Map());
    setNewName('');
    setMessage('');
    dialog.current?.showModal();
    void refresh();
  };
  /** Shows why something failed, in the status bar once the dialog has closed. */
  const report = async (failure: Failure, id?: string) => {
    const text = versionFailureText(failure);
    if (dialog.current?.open !== true) {
      onFileStatus(text);
      return;
    }
    const state = textRefusal(failure.code);
    if (id !== undefined && state !== null) setRefused((all) => new Map(all).set(id, state));
    setMessage(text);
    await refresh(true);
  };

  /** V158-H11: runs one request at a time; null for a second one, which changes nothing. */
  const request = async <T,>(run: () => Promise<T>): Promise<T | null> => {
    if (running.current) {
      setMessage(sentence('file.busy'));
      return null;
    }
    running.current = true;
    setMessage('');
    try {
      return await run();
    } finally {
      running.current = false;
      // What a second press was told is over.
      setMessage('');
    }
  };
  /** What a press does unless a request runs, whose row and question stay as they are. */
  const unlessRunning = (act: () => void) => () => {
    if (running.current) {
      setMessage(sentence('file.busy'));
      return;
    }
    setMessage('');
    act();
  };
  const add = async () => {
    const result = await request(() => versions.add(newName));
    if (result === null) return;
    if (!result.ok) {
      await report(result);
      return;
    }
    // What was typed meanwhile stays.
    setNewName((typed) => (typed === newName ? '' : typed));
    await refresh();
  };
  /** Runs what a row's question asked about. */
  const confirm = async (id: string, run: () => Promise<FileResult>, done: string) => {
    const visit = closed.current;
    const result = await request(run);
    if (result === null) return;
    if (visit === closed.current) {
      focusNext.current = CLOSE;
      setMode(null);
    }
    if (!result.ok) {
      await report(result, id);
      return;
    }
    setMessage(done);
    await refresh();
  };
  const openAsNew = async (version: VersionInfo) => {
    const finish = (result: LeaveResult) => {
      if (result.ok) {
        onFileStatus('');
        dialog.current?.close();
        focusCanvas();
      } else if (result.code !== 'file.unsaved') void report(result, version.id);
    };
    // The question opens over this dialog, which Cancel gives back as it was (V158-H5).
    const result = await request(() =>
      changes.run((leaving) => versions.open(version, leaving), finish),
    );
    if (result !== null) finish(result);
  };
  const save = async (version: VersionInfo) => {
    setMessage('');
    const read = await versions.download(version);
    if (read.ok) downloadText(read.text, read.fileName);
    else await report(read, version.id);
  };
  const rename = async ({ id }: VersionInfo, wanted: string | null, moved: boolean) => {
    if (!moved) focusNext.current = rowControl(id, 'rename');
    setMode(null);
    if (wanted === null) return;
    const result = await versions.rename(id, wanted);
    if (result.ok) await refresh();
    else await report(result, id);
  };

  const available = versions.available();
  const row = (stored: VersionInfo) => {
    const { id, name, automatic, saved, bytes, hasText } = stored;
    const state = refused.get(id) ?? stored.state;
    const version = { ...stored, state };
    const problem = state === 'readable' ? '' : STATE_TEXT[state];
    const called = name === '' ? 'this version' : `“${name}”`;
    const control = (key: string, text: string, press: () => void, disabled = false) => (
      <button
        type="button"
        data-control={key}
        aria-label={`${text} ${name}`.trimEnd()}
        disabled={disabled}
        onClick={press}
      >
        {text}
      </button>
    );
    const ask = (kind: 'restore' | 'delete') =>
      unlessRunning(() => {
        focusNext.current = rowControl(id, 'back');
        setMode({ kind, id });
      });
    const asked = mode?.id === id && mode.kind !== 'rename' ? mode.kind : null;
    return (
      <li key={id} data-version={id} data-state={state}>
        {asked !== null ? (
          <>
            <p className="vs-version-question">
              {asked === 'restore'
                ? `Restore ${called}? What is on the canvas now is kept as a version first. Undo history starts again.`
                : `Delete ${called}? This cannot be undone.`}
            </p>
            <div className="vs-version-actions">
              <button
                type="button"
                {...(asked === 'delete' ? { className: 'vs-dialog-danger' } : {})}
                onClick={(event) => {
                  // The second press of a double click on the row's button, which was here.
                  if (event.detail > 1) return;
                  void (asked === 'restore'
                    ? confirm(id, () => versions.restore(version), `Restored ${called}.`)
                    : confirm(id, () => versions.remove(id), ''));
                }}
              >
                {asked === 'restore' ? 'Restore' : 'Delete'}
              </button>
              <button
                type="button"
                data-control="back"
                onClick={unlessRunning(() => {
                  focusNext.current = rowControl(id, asked);
                  setMode(null);
                })}
              >
                {asked === 'restore' ? 'Cancel' : 'Keep'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="vs-version-head">
              {mode?.id === id ? (
                <RenameField
                  label={`new name for ${name}`}
                  name={name}
                  onDone={(wanted, moved) => void rename(version, wanted, moved)}
                />
              ) : (
                <span className="vs-file-name" title={name}>
                  {name === '' ? problem : name}
                </span>
              )}
              <span className="vs-muted">
                {[
                  name === '' ? '' : problem,
                  automatic ? 'Automatic' : '',
                  stored.state === 'readable' ? usedText(saved) : '',
                  bytes === 0 ? '' : sizeText(2 * bytes),
                ]
                  .filter((part) => part !== '')
                  .join(', ')}
              </span>
            </div>
            <div className="vs-version-actions">
              {state === 'readable' && (
                <>
                  {control('restore', 'Restore', ask('restore'), !available)}
                  {control('open', 'Open as new file', () => void openAsNew(version))}
                </>
              )}
              {hasText && control('save', 'Save as file', () => void save(version))}
              {state === 'readable' &&
                control(
                  'rename',
                  'Rename',
                  unlessRunning(() => setMode({ kind: 'rename', id })),
                )}
              {state !== 'newer' && control('delete', 'Delete', ask('delete'))}
            </div>
          </>
        )}
      </li>
    );
  };

  return (
    <>
      <button
        type="button"
        data-testid="version-history"
        aria-haspopup="dialog"
        disabled={opening}
        onKeyDown={ignoreRepeat}
        onClick={show}
      >
        Version history
      </button>
      <dialog
        ref={dialog}
        className="vs-dialog vs-versions-dialog"
        data-testid="versions-dialog"
        aria-labelledby={title}
        onKeyDown={ignoreRepeat}
        onClose={() => {
          closed.current += 1;
          setMode(null);
        }}
      >
        <h2 id={title}>Version history</h2>
        <p>{fileName}</p>
        <form
          className="vs-versions-add"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          <input
            type="text"
            aria-label="Version name"
            placeholder="Version name"
            maxLength={MAX_NAME_LENGTH}
            value={newName}
            onChange={(event) => setNewName(event.currentTarget.value)}
          />
          <button
            type="submit"
            disabled={!available}
            onClick={(event) => {
              // A double click adds one version.
              if (event.detail > 1) event.preventDefault();
            }}
          >
            Add version
          </button>
        </form>
        {!available && <p>{sentence('version.not-saving')}</p>}
        {list?.length === 0 && <p className="vs-muted">No versions yet.</p>}
        {list !== null && list.length > 0 && <ul>{list.map(row)}</ul>}
        {list !== null && <p className="vs-muted">{versionsRoomText(list, room)}</p>}
        <p role="status">{message}</p>
        <div className="vs-dialog-actions">
          <button type="button" data-control="close" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
