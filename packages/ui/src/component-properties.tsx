import { useActivePage, type Command, type DocumentV8 } from '@vector-studio/react';
import { useMemo, useRef } from 'react';
import { componentRows } from './component-model.js';
import {
  addDefinitionCommand,
  exposeCommand,
  layerReferences,
  moveDefinitionCommand,
  newReferenceCommand,
  PROPERTY_TYPES,
  propertyControls,
  propertyValueCommand,
  referenceCommand,
  removeDefinitionCommand,
  renameDefinitionCommand,
  selectedComponent,
  type PropertyControl,
} from './component-property-model.js';
import { Captioned, Choice, FIELDS_STYLE, MENU_STYLE, Row, Section, TextField } from './fields.js';
import { Icon } from './icons.js';
import { useMessages, useMessageTable } from './locale.js';
import { optionNames } from './messages.js';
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
  const t = useMessages();
  const types = optionNames(useMessageTable(), 'property.type', PROPERTY_TYPES);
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
    <Section legend={t('panel.component')}>
      <div ref={rows} data-testid="component-property-list" style={LIST_STYLE}>
        {properties.map((property, index) => {
          const { marks, style } = dragMarks(drag.view, property.id, index, properties.length);
          return (
            <div
              key={property.id}
              role="group"
              aria-label={t('property.of', { name: property.name })}
              {...marks}
              style={{ ...(movable ? HANDLED_STYLE : DEFINITION_STYLE), ...style }}
            >
              {movable && (
                <button
                  type="button"
                  aria-label={t('property.move', { name: property.name })}
                  title={t('property.moveTitle')}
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
                label={t('property.nameOf', { n: index + 1 })}
                caption={t('field.name')}
                value={property.name}
                commit={(text) => {
                  const command = renameDefinitionCommand(document, component, property.id, text);
                  return command !== null && run(command);
                }}
              />
              <span data-testid={`component-property-type-${index}`} style={TYPE_STYLE}>
                {types[property.type]}
              </span>
              <button
                type="button"
                aria-label={t('property.remove', { name: property.name })}
                onClick={() => void run(removeDefinitionCommand(component, property.id))}
              >
                −
              </button>
            </div>
          );
        })}
      </div>
      <Row>
        <Captioned caption={t('property.add')}>
          <select
            aria-label={t('property.add')}
            value=""
            style={MENU_STYLE}
            onChange={(event) => {
              const kind = PROPERTY_TYPES.find((type) => type === event.currentTarget.value);
              if (kind !== undefined) run(addDefinitionCommand(document, component, kind));
            }}
          >
            <option value="" disabled>
              {t('property.chooseType')}
            </option>
            {PROPERTY_TYPES.map((type) => (
              <option key={type} value={type}>
                {types[type]}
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
  const t = useMessages();
  const found = layerReferences(document, selection);
  if (found === null) return null;
  const { layer, component, fields, exposed } = found;
  return (
    <Section legend={t('panel.componentProperties')}>
      <Row>
        {fields.map(({ field, property, options }) => {
          const names: Record<string, string> = {
            [NO_PROPERTY]: t('field.none'),
            ...Object.fromEntries(options.map(({ id, name }) => [optionOf(id), name])),
            [NEW_PROPERTY]: t('property.new'),
          };
          return (
            <Choice
              key={field}
              label={t(`property.ref.${field}`)}
              caption={t(`property.ref.${field}`)}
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
      {exposed !== null && (
        <label style={{ display: 'block', marginTop: 6 }}>
          <input
            type="checkbox"
            role="switch"
            aria-label={t('property.expose')}
            data-testid="expose-properties"
            checked={exposed}
            onChange={() => void run(exposeCommand(layer, !exposed))}
          />{' '}
          {t('property.expose')}
        </label>
      )}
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
  const t = useMessages();
  const controls = propertyControls(document, id, layer);
  if (controls.length === 0) return null;
  const nested = layer !== undefined;
  return (
    <Section legend={t(nested ? 'panel.layerProperties' : 'panel.properties')}>
      <ValueRows
        document={document}
        id={id}
        layer={layer}
        controls={controls}
        valueName={(name) => t(nested ? 'property.layerValue' : 'property.value', { name })}
        resetName={(name) => t(nested ? 'property.layerReset' : 'property.reset', { name })}
        run={run}
      />
    </Section>
  );
}

/** The rows of `controls`, with their accessible names. */
export function ValueRows({
  document,
  id,
  layer,
  controls,
  valueName,
  resetName,
  run,
}: {
  document: DocumentV8;
  id: string;
  layer: string | undefined;
  controls: readonly PropertyControl[];
  valueName: (name: string) => string;
  resetName: (name: string) => string;
  run: Run;
}) {
  const t = useMessages();
  return controls.map((control) => {
    const set = (value: Parameters<typeof propertyValueCommand>[3]) =>
      run(propertyValueCommand(id, layer, control.id, value));
    return (
      <Row key={control.id} end>
        <ValueControl
          document={document}
          control={control}
          label={valueName(control.name)}
          identity={`${id} ${layer ?? ''} ${control.id} ${control.set}`}
          set={set}
        />
        {control.set && (
          <button type="button" aria-label={resetName(control.name)} onClick={() => void set(null)}>
            {t('field.reset')}
          </button>
        )}
      </Row>
    );
  });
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
  const t = useMessages();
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
      none={t('field.none')}
      options={components.map((row) => row.id)}
      names={Object.fromEntries(components.map((row) => [row.id, row.label]))}
      onChange={(symbol) => void set({ symbol })}
    />
  );
}
