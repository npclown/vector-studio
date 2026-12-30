import type { ExportSetting } from '@vector-studio/react';
import { useState } from 'react';
import {
  FORMAT_LABELS,
  hasScale,
  isExportSuffix,
  scaleLabel,
  settingScales,
  type ExportFormat,
} from './export-model.js';
import { Choice, Row, TextField } from './fields.js';
import { useMessages } from './locale.js';

// V-165 contract (docs/plans/viz-v165-export-settings-contract.md), V165-P3 and P4: the rows of the
// Export section.

const FORMATS = Object.keys(FORMAT_LABELS) as readonly ExportFormat[];

/** The export settings `rows`, a line each; `change` stores a whole new list. */
export function ExportSettingRows({
  rows,
  change,
  remove,
}: {
  rows: readonly ExportSetting[];
  /** False when the list was refused. */
  change: (rows: readonly ExportSetting[]) => boolean;
  /** Stores the list that a press of a remove button leaves. */
  remove: (rows: readonly ExportSetting[]) => void;
}) {
  const t = useMessages();
  // A key per row that a removal of another leaves, so a refused text stays with its row.
  const [keys, setKeys] = useState<readonly number[]>([]);
  if (keys.length !== rows.length) {
    const next = Math.max(-1, ...keys) + 1;
    setKeys(rows.map((_, index) => keys[index] ?? next + index));
  }
  return rows.map((row, index) => {
    const n = index + 1;
    const set = (patch: Partial<ExportSetting>) =>
      change(rows.map((other, at) => (at === index ? { ...other, ...patch } : other)));
    const scale = row.scale ?? 1;
    const testId = `export-setting-${index}`;
    return (
      <div key={keys[index] ?? `new ${index}`} data-testid={testId} style={{ marginBottom: 4 }}>
        <Row>
          <Choice
            label={t('export.scaleOf', { n })}
            value={String(scale)}
            options={settingScales(scale).map(String)}
            format={(value) => scaleLabel(Number(value))}
            disabled={!hasScale(row.format)}
            onChange={(value) => void set({ scale: Number(value) })}
          />
          <TextField
            label={t('export.suffixOf', { n })}
            none={t('export.suffix')}
            value={row.suffix ?? ''}
            inputStyle={{ flex: '1 1 40px', width: 40 }}
            commit={(suffix) => isExportSuffix(suffix) && set({ suffix })}
          />
          <Choice
            label={t('export.formatOf', { n })}
            value={row.format}
            options={FORMATS}
            names={FORMAT_LABELS}
            onChange={(format) => void set({ format })}
          />
          <button
            type="button"
            aria-label={t('export.remove', { n })}
            title={t('export.remove', { n })}
            data-testid={`${testId}-remove`}
            onClick={() => {
              setKeys(keys.filter((_, at) => at !== index));
              remove(rows.filter((_, at) => at !== index));
            }}
          >
            −
          </button>
        </Row>
      </div>
    );
  });
}
