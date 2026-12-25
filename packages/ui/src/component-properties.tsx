import { useActivePage, type Command, type DocumentV8 } from '@vector-studio/react';
import { useMemo } from 'react';
import { componentRows } from './component-model.js';
import {
  addDefinitionCommand,
  layerReferences,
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

// V-122 contract, V122-U3 to U5 (U6): the component property sections of the property panel.

type Run = (command: Command) => boolean;
/** One row of the list: the words and the button stand on the line of the name's text. */
const DEFINITION_STYLE = { ...FIELDS_STYLE, alignItems: 'last baseline' } as const;
/** The room of the longest type name, so that the name fields are equally wide. */
const TYPE_STYLE = { flex: '0 0 8em', opacity: 0.7, whiteSpace: 'nowrap' } as const;

type Props = Readonly<{ document: DocumentV8; selection: readonly string[]; run: Run }>;

/** V122-U3: the properties of a selected component, set or variant. */
export function DefinitionsSection({ document, selection, run }: Props) {
  const component = selectedComponent(document, selection);
  if (component === null) return null;
  const properties = component.properties ?? [];
  return (
    <Section legend="Component">
      {properties.map((property, index) => (
        <div
          key={property.id}
          role="group"
          aria-label={`Component property ${property.name}`}
          style={DEFINITION_STYLE}
        >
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
      ))}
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
