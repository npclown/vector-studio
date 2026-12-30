import type { HostCommand } from '@vector-studio/ui';
import {
  englishKeywords,
  STUDIO_EN,
  type StudioMessageKey,
  type StudioMessages,
} from './v162-studio-messages';

// V-106 contract, V106-U3: the studio's own buttons as commands of the command search. A command
// presses its button, so the button's rules, questions and disabled state stay in one place.

type Control = Readonly<{
  id: string;
  group: string;
  /** The control's test ID. */
  testId: string;
  /** The entry's name; without one, the control's own text. */
  label?: string;
}>;

/** The controls the search offers, in the list's order. */
export const STUDIO_CONTROLS: readonly Control[] = [
  { id: 'new-file', group: 'File', testId: 'new-file', label: 'New file' },
  { id: 'save-file', group: 'File', testId: 'save-file', label: 'Save file' },
  { id: 'open-file', group: 'File', testId: 'open-file-button', label: 'Open file…' },
  { id: 'files', group: 'File', testId: 'files', label: 'Show all files' },
  { id: 'version-history', group: 'File', testId: 'version-history', label: 'Version history' },
  { id: 'import-svg', group: 'File', testId: 'import-button', label: 'Import SVG…' },
  { id: 'export', group: 'File', testId: 'export-button' },
  { id: 'add-page', group: 'Pages', testId: 'add-page', label: 'Add page' },
  { id: 'duplicate-page', group: 'Pages', testId: 'duplicate-page', label: 'Duplicate page' },
  { id: 'remove-page', group: 'Pages', testId: 'remove-page', label: 'Remove page' },
];

/** The entries' names by ID; the export button's is its own text (V162-S5). */
const NAMES: Readonly<Record<string, StudioMessageKey>> = {
  'new-file': 'file.new',
  'save-file': 'file.save',
  'open-file': 'command.openFile',
  files: 'command.files',
  'version-history': 'versions.title',
  'import-svg': 'command.importSvg',
  'add-page': 'command.addPage',
  'duplicate-page': 'command.duplicatePage',
  'remove-page': 'command.removePage',
};
/** The groups' names by their English ones. */
const GROUPS: Readonly<Record<string, StudioMessageKey>> = {
  File: 'files.heading',
  Pages: 'studio.pages',
};

const find = (root: ParentNode, testId: string) =>
  root.querySelector<HTMLButtonElement>(`button[data-testid="${testId}"]`);

/**
 * The commands for the controls that `root` shows now: greyed for a disabled control, none for a
 * missing one. A command looks its control up again when it runs.
 */
export function studioCommands(
  root: ParentNode,
  messages: StudioMessages = STUDIO_EN,
): HostCommand[] {
  const commands: HostCommand[] = [];
  for (const { id, group, testId, label } of STUDIO_CONTROLS) {
    const control = find(root, testId);
    if (control === null) continue;
    const name = NAMES[id];
    commands.push({
      id,
      group: messages[GROUPS[group]!],
      label:
        name === undefined
          ? (control.textContent ?? '').trim().replace(/\s+/gu, ' ')
          : messages[name],
      ...englishKeywords(messages, label ?? 'Export'),
      disabled: control.disabled,
      run: () => {
        const now = find(root, testId);
        if (now !== null && !now.disabled) now.click();
      },
    });
  }
  return commands;
}
