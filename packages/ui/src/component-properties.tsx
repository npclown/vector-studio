import { useActivePage, type Command, type DocumentV8 } from '@vector-studio/react';
import { useMemo, useRef } from 'react';
import { componentRows } from './component-model.js';
import {
  addDefinitionCommand,
  layerReferences,
  moveDefinitionCommand,
  newReferenceCommand,
  PROPERTY_TYPE_NAMES,
  PROPERTY_TYPES,
  propertyControls,
  propertyValueCommand,
  REFERENCE_NAMES,
  referenceCommand,
  removeDefinitionCommand,
  renameDefinitionCommand,
  selectedComponent,
  type PropertyControl,
} from './component-property-model.js';
import { Captioned, Choice, FIELDS_STYLE, MENU_STYLE, Row, Section, TextField } from './fields.js';
import { Icon } from './icons.js';
import {
  DROP_COLOR,
  DROP_LINE_PX,
  dropEdge,
  dropIndex,
  pageKeyStep,
  stepIndex,
} from './page-drag.js';
import { usePageDrag, type PageDragView } from './use-page-drag.js';

// V-122 contract, V122-U3 to U5 (U6): the component property sections of the property panel.

type Run = (command: Command) => boolean;
/** One row of the list: the words and the button stand on the line of the name's text. */
const DEFINITION_STYLE = { ...FIELDS_STYLE, alignItems: 'last baseline' } as const;
/** A column, as the drag reads its direction. */
const LIST_STYLE = { display: 'flex', flexDirection: 'column' } as const;
/** The room of the longest type name, so that the name fields are equally wide. */
const TYPE_STYLE = { flex: '0 0 8em', opacity: 0.7, whiteSpace: 'nowrap' } as const;

type Props = Readonly<{ document: DocumentV8; selection: readonly string[]; run: Run }>;

/** V159-U1: a handle's look; the name field gives the room, so the row stays on one line. */
const HANDLED_STYLE = { ...DEFINITION_STYLE, flexWrap: 'nowrap' } as const;
const HANDLE_STYLE = {
  flex: 'none',
  alignSelf: 'flex-end',
  padding: '6px 2px',
  border: 'none',
  background: 'none',
  cursor: 'grab',
} as const;

/** V159-U2: the marks of row `index` of `count` during a drag. The line lies between the rows. */
function dragMarks(view: PageDragView | null, id: string, index: number, count: number) {
  if (view === null) return { marks: {}, style: {} };
  const edge = dropEdge(view.gap, index, count);
  const dragged = view.id === id;
  return {
    marks: {
      'data-property-dragged': dragged ? '' : undefined,
      'data-property-drop': edge ?? undefined,
    },
    style: {
      ...(dragged ? { opacity: 0.5 } : {}),
      ...(edge === null
        ? {}
        : {
            boxShadow: `0 ${edge === 'before' ? -DROP_LINE_PX : DROP_LINE_PX}px 0 ${DROP_COLOR}`,
          }),
    },
  };
}

/** V122-U3: the properties of a selected component, set or variant. */
export function DefinitionsSection({ document, selection, run }: Props) {
  const component = selectedComponent(document, selection);
  // The key ends a drag when another component is selected, also a copy with the same property IDs.
  return component === null ? null : (
    <Definitions key={component.id} document={document} component={component} run={run} />
  );
}

function Definitions({
  document,
  component,
  run,
}: Readonly<{
  document: DocumentV8;
  component: NonNullable<ReturnType<typeof selectedComponent>>;
  run: Run;
}>) {
  const properties = component.properties ?? [];
  const movable = properties.length > 1;
  const rows = useRef<HTMLDivElement | null>(null);
  const move = (id: string, index: number | null) => {
    const command = moveDefinitionCommand(component, id, index);
    if (command !== null) run(command);
  };
  const drag = usePageDrag({
    nav: rows,
    pages: properties,
    drop: (id, gap) => move(id, dropIndex(properties, id, gap)),
  });
  return (
    <Section legend="Component">
      <div ref={rows} data-testid="component-property-list" style={LIST_STYLE}>
        {properties.map((property, index) => {
          const { marks, style } = dragMarks(drag.view, property.id, index, properties.length);
          return (
            <div
              key={property.id}
              role="group"
              aria-label={`Component property ${property.name}`}
              {...marks}
              style={{ ...(movable ? HANDLED_STYLE : DEFINITION_STYLE), ...style }}
            >
              {movable && (
                <button
                  type="button"
                  aria-label={`Move component property ${property.name}`}
                  title="Drag to reorder, or press Alt+Up or Alt+Down"
                  style={HANDLE_STYLE}
                  onPointerDown={(event) => drag.onPointerDown(event, property.id)}
                  onKeyDown={(event) => {
                    const step = pageKeyStep(event);
                    if (step === 0) return;
                    // Alt+ArrowLeft and Alt+ArrowRight are the browser's back and forward.
                    event.preventDefault();
                    // React keeps the focus on the handle it moves.
                    move(property.id, stepIndex(properties, property.id, step));
                  }}
                >
                  <Icon name="grip" size={12} />
                </button>
              )}
              <TextField
                identity={`${component.id} ${property.id}`}
                label={`Component property ${index + 1} name`}
                caption="Name"
                value={property.name}
                commit={(text) => {
                  const command = renameDefinitionCommand(document, component, property.id, text);
                  return command !== null && run(command);
                }}
              />
              <span data-testid={`component-property-type-${index}`} style={TYPE_STYLE}>
                {PROPERTY_TYPE_NAMES[property.type]}
              </span>
              <button
                type="button"
                aria-label={`Remove component property ${property.name}`}
                onClick={() => void run(removeDefinitionCommand(component, property.id))}
              >
                −
              </button>
            </div>
          );
        })}
      </div>
      <Row>
        <Captioned caption="Add property">
          <select
            aria-label="Add property"
            value=""
            style={MENU_STYLE}
            onChange={(event) => {
              const kind = PROPERTY_TYPES.find((type) => type === event.currentTarget.value);
              if (kind !== undefined) run(addDefinitionCommand(document, component, kind));
            }}
          >
            <option value="" disabled>
              Choose a type
            </option>
            {PROPERTY_TYPES.map((type) => (
              <option key={type} value={type}>
                {PROPERTY_TYPE_NAMES[type]}
              </option>
            ))}
          </select>
        </Captioned>
      </Row>
    </Section>
  );
}

// The values of a reference menu, apart from the property IDs, which are any text.
const NO_PROPERTY = 'none';
const NEW_PROPERTY = 'new';
const optionOf = (property: string) => `id:${property}`;

/** V122-U4: the properties that a selected layer of a component follows. */
export function ReferencesSection({ document, selection, run }: Props) {
  const found = layerReferences(document, selection);
  if (found === null) return null;
  const { layer, component, fields } = found;
  return (
    <Section legend="Component properties">
      <Row>
        {fields.map(({ field, property, options }) => {
          const names: Record<string, string> = {
            [NO_PROPERTY]: 'None',
            ...Object.fromEntries(options.map(({ id, name }) => [optionOf(id), name])),
            [NEW_PROPERTY]: 'New property',
          };
          return (
            <Choice
              key={field}
              label={REFERENCE_NAMES[field]}
              caption={REFERENCE_NAMES[field]}
              value={property === null ? NO_PROPERTY : optionOf(property)}
              options={[NO_PROPERTY, ...options.map(({ id }) => optionOf(id)), NEW_PROPERTY]}
              names={names}
              onChange={(option) => {
                const chosen = options.find(({ id }) => optionOf(id) === option);
                run(
                  option === NEW_PROPERTY
                    ? newReferenceCommand(document, component, layer, field)
                    : referenceCommand(layer, field, chosen?.id ?? null),
                );
              }}
            />
          );
        })}
      </Row>
    </Section>
  );
}

/**
 * V122-U5: one control per property of the component that instance `id` shows, or that its nested
 * instance `layer` shows; a set value has a "Reset" button.
 */
export function ValuesSection({
  document,
  id,
  layer,
  run,
}: {
  document: DocumentV8;
  id: string;
  /** The key of a focused layer; nothing shows unless it is a nested instance. */
  layer?: string;
  run: Run;
}) {
  const controls = propertyControls(document, id, layer);
  if (controls.length === 0) return null;
  const nested = layer !== undefined;
  return (
    <Section legend={nested ? 'Layer properties' : 'Properties'}>
      {controls.map((control) => {
        const set = (value: Parameters<typeof propertyValueCommand>[3]) =>
          run(propertyValueCommand(id, layer, control.id, value));
        return (
          <Row key={control.id} end>
            <ValueControl
              document={document}
              control={control}
              label={`${nested ? 'Layer property' : 'Property'} ${control.name}`}
              identity={`${id} ${layer ?? ''} ${control.id} ${control.set}`}
              set={set}
            />
            {control.set && (
              <button
                type="button"
                aria-label={`Reset ${nested ? 'layer property' : 'property'} ${control.name}`}
                onClick={() => void set(null)}
              >
                Reset
              </button>
            )}
          </Row>
        );
      })}
    </Section>
  );
}

function ValueControl({
  document,
  control,
  label,
  identity,
  set,
}: {
  document: DocumentV8;
  control: PropertyControl;
  label: string;
  identity: string;
  set: (value: string | boolean | { symbol: string }) => boolean;
}) {
  const activePage = useActivePage();
  const components = useMemo(() => componentRows(document, activePage), [document, activePage]);
  if (control.type === 'text') {
    return (
      <TextField
        identity={identity}
        label={label}
        caption={control.name}
        value={control.value}
        none={control.set ? '' : control.own}
        commit={set}
      />
    );
  }
  if (control.type === 'boolean') {
    return (
      <label style={{ flex: '1 1 96px', minWidth: 0, overflowWrap: 'anywhere' }}>
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          checked={control.value}
          onChange={() => void set(!control.value)}
        />{' '}
        {control.name}
      </label>
    );
  }
  return (
    <Choice
      label={label}
      caption={control.name}
      value={control.value}
      none="None"
      options={components.map((row) => row.id)}
      names={Object.fromEntries(components.map((row) => [row.id, row.label]))}
      onChange={(symbol) => void set({ symbol })}
    />
  );
}
