import type { Command, LayoutGrid } from '@vector-studio/react';
import { colorHex } from './appearance-model.js';
import { ColorWell } from './color-controls.js';
import { Choice, ColourPair, FIELDS_STYLE, NARROW_FIELD, Row, TextField } from './fields.js';
import {
  GRID_ALIGNS,
  GRID_ALIGN_NAMES,
  GRID_NUMBER_LABELS,
  GRID_TYPES,
  GRID_TYPE_NAMES,
  addGridCommand,
  gridAlignCommand,
  gridColorCommand,
  gridNumberCommand,
  gridNumberKeys,
  gridNumberRule,
  gridNumberText,
  gridOpacityCommand,
  gridOpacityText,
  gridTypeCommand,
  removeGridCommand,
  toggleGridCommand,
  type GridList,
} from './layout-grid-model.js';
import { NUMBERS } from './number-input.js';

// The controls of a list of layout grids (V38-U1), shared by the property panel's Layout grid
// section and the grid styles of the Local styles panel (V138-C-U2).

/** Runs one command; false when it was refused. */
type Run = (command: Command) => boolean;

/** The style whose grids the controls edit; without one, they are the selected frame's. */
export type GridOwner = Readonly<{ label: string; testId: string }>;

/** A button per grid type, which adds one with its defaults to the list. */
export function GridAddButtons({
  node,
  owner,
  run,
}: {
  node: GridList;
  owner?: GridOwner;
  run: Run;
}) {
  return (
    <Row>
      {GRID_TYPES.map((type) => (
        <button
          key={type}
          type="button"
          {...(owner === undefined
            ? {}
            : { 'aria-label': `Add ${GRID_TYPE_NAMES[type].toLowerCase()} to ${owner.label}` })}
          data-testid={`${owner?.testId ?? 'layout-grid'}-add-${type}`}
          onClick={() => void run(addGridCommand(node, type))}
        >
          + {GRID_TYPE_NAMES[type]}
        </button>
      ))}
    </Row>
  );
}

/** One grid's row: visible, type, alignment, its numbers, colour, opacity and remove. */
export function GridRowFields({
  node,
  grid,
  index,
  removable = true,
  owner,
  run,
}: {
  node: GridList;
  grid: LayoutGrid;
  index: number;
  /** False for the only grid of a style, which cannot be empty. */
  removable?: boolean;
  owner?: GridOwner;
  run: Run;
}) {
  const name = `${owner === undefined ? 'Layout grid' : `${owner.label} grid`} ${index + 1}`;
  const testId = owner === undefined ? `layout-grid-${index}` : `${owner.testId}-grid-${index}`;
  const identity = `${node.id} ${index} ${JSON.stringify(grid)}`;
  const colour = colorHex(grid.color);
  const send = (command: Command | null) => command !== null && run(command);
  return (
    <div
      role="group"
      aria-label={name}
      data-testid={testId}
      data-type={grid.type}
      style={FIELDS_STYLE}
    >
      <input
        type="checkbox"
        aria-label={`${name} visible`}
        data-testid={`${testId}-visible`}
        checked={grid.visible}
        onChange={() => void send(toggleGridCommand(node, index))}
      />
      <Choice
        label={`${name} type`}
        caption="Type"
        names={GRID_TYPE_NAMES}
        width={NARROW_FIELD}
        value={grid.type}
        options={GRID_TYPES}
        onChange={(type) => void send(gridTypeCommand(node, index, type))}
      />
      {grid.type !== 'grid' && (
        <Choice
          label={`${name} alignment`}
          caption="Alignment"
          names={GRID_ALIGN_NAMES[grid.type]}
          width={NARROW_FIELD}
          value={grid.align}
          options={GRID_ALIGNS}
          onChange={(align) => void send(gridAlignCommand(node, index, align))}
        />
      )}
      {gridNumberKeys(grid).map((key) => (
        <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <span aria-hidden="true" style={{ opacity: 0.6 }}>
            {GRID_NUMBER_LABELS[key]}
          </span>
          <TextField
            identity={identity}
            label={`${name} ${GRID_NUMBER_LABELS[key].toLowerCase()}`}
            number={gridNumberRule(grid, key)}
            value={gridNumberText(grid, key)}
            commit={(text) => send(gridNumberCommand(node, index, key, text))}
          />
        </label>
      ))}
      <ColourPair>
        <TextField
          identity={identity}
          label={`${name} colour`}
          caption="Colour"
          width={72}
          value={colour}
          commit={(hex) => send(gridColorCommand(node, index, hex))}
        />
        <ColorWell
          label={`${name} colour picker`}
          name={`${name} colour`}
          testId={`${testId}-colour-picker`}
          target={`${node.id} ${node.layoutGrids?.length}`}
          value={colour}
          command={(hex) => gridColorCommand(node, index, hex)}
          run={run}
        />
      </ColourPair>
      <TextField
        identity={identity}
        label={`${name} opacity`}
        number={NUMBERS.opacity}
        caption="Opacity"
        suffix="%"
        width={NARROW_FIELD}
        value={gridOpacityText(grid)}
        commit={(text) => send(gridOpacityCommand(node, index, text))}
      />
      <button
        type="button"
        aria-label={`Remove ${name}`}
        title={`Remove ${name.toLowerCase()}`}
        data-testid={`${testId}-remove`}
        disabled={!removable}
        onClick={() => void run(removeGridCommand(node, index))}
      >
        −
      </button>
    </div>
  );
}
