/**
 * The English words (V162-L1), in the sections of the files that show them. Add a key here and in
 * messages-ko.ts together; the type of `KO_WORDS` fails otherwise.
 */
export const EN_WORDS = {
  // Tools, by ID: the studio toolbar and the shortcut list.
  'tool.select': 'Select',
  'tool.scale': 'Scale',
  'tool.hand': 'Hand',
  'tool.rectangle': 'Rectangle',
  'tool.ellipse': 'Ellipse',
  'tool.line': 'Line',
  'tool.frame': 'Frame',
  'tool.path': 'Pen',
  'tool.text': 'Text',
  'tool.pencil': 'Pencil',
  'tool.polygon': 'Polygon',
  'tool.star': 'Star',
  'tool.eyedropper': 'Eyedropper',

  // Actions, by the test ID of their button: the studio toolbar, the zoom menu, the shortcut list.
  'action.group': 'Group selection',
  'action.mask': 'Use as mask',
  'action.ungroup': 'Ungroup',
  'action.undo': 'Undo',
  'action.redo': 'Redo',
  'action.delete': 'Delete',
  'action.toggle-closed': 'Open or close path',
  'action.zoom-in': 'Zoom in',
  'action.zoom-out': 'Zoom out',
  'action.zoom-fit': 'Zoom to fit',
  'action.zoom-selection': 'Zoom to selection',
  'action.zoom-actual': 'Zoom to 100%',
  'action.create-symbol': 'Create component',
  'action.create-instance': 'Create instance',
  'action.detach': 'Detach instance',

  // The two plain toolbar rows (toolbar-model.ts): the tools, then the actions by test ID.
  'row.tool.select': 'select',
  'row.tool.scale': 'scale',
  'row.tool.hand': 'hand',
  'row.tool.rectangle': 'rectangle',
  'row.tool.ellipse': 'ellipse',
  'row.tool.polygon': 'polygon',
  'row.tool.line': 'line',
  'row.tool.frame': 'frame',
  'row.tool.path': 'path',
  'row.tool.pencil': 'pencil',
  'row.tool.text': 'text',
  'row.tool.eyedropper': 'dropper',
  'row.group': 'group',
  'row.mask': 'mask',
  'row.ungroup': 'ungroup',
  'row.undo': 'undo',
  'row.redo': 'redo',
  'row.delete': 'delete',
  'row.toggle-closed': 'toggle closed',
  'row.zoom-in': 'zoom in',
  'row.zoom-out': 'zoom out',
  'row.zoom-fit': 'fit',
  'row.zoom-selection': 'selection',
  'row.zoom-actual': '100%',
  'row.create-symbol': 'component',
  'row.create-instance': 'instance',
  'row.detach': 'detach',

  // The toolbars' groups, which a screen reader says.
  'toolbar.tools': 'tools',
  'toolbar.tool': 'tool',
  'toolbar.history': 'history',
  'toolbar.grouping': 'grouping',
  'toolbar.components': 'components',
  'toolbar.edit': 'edit',
  'toolbar.boolean': 'boolean',
  'toolbar.image': 'image',
  'toolbar.polygon': 'polygon',
  'toolbar.zoom': 'zoom',
  'toolbar.viewAndComponents': 'view and components',

  // The studio toolbar's other controls and the zoom menu.
  'toolbar.union': 'Union selection',
  'toolbar.subtract': 'Subtract selection',
  'toolbar.intersect': 'Intersect selection',
  'toolbar.exclude': 'Exclude overlap',
  'toolbar.placeImage': 'Place image',
  'toolbar.sides': 'Sides',
  'zoom.title': 'Zoom',
  'zoom.outlines': 'Outlines',
  'zoom.pixelGrid': 'Pixel grid',

  // The studio toolbar's notices.
  'notice.colourCopied': 'Copied {colour}',
  'notice.filesSkipped': 'Skipped: {files}',
  'notice.filesNotPlaced': 'Not placed ({reason}): {files}',
  'notice.copied': 'Copied as {format}',
  'notice.copiedWithNote': 'Copied as {format}. {note}',
  'notice.copiedCssNotes.one': 'Copied as CSS. 1 note in the text says what CSS cannot show',
  'notice.copiedCssNotes.other':
    'Copied as CSS. {count} notes in the text say what CSS cannot show',
  'notice.copyCssEmpty': 'Nothing to copy as CSS',
  'notice.copyEmpty': 'Nothing to copy as {format}: the selection draws nothing',
  'notice.copyFailed': 'Not copied as {format}: {reason}',
  'notice.unknownError': 'unknown error',

  // Sentences for refused commands.
  'refusal.booleanUnsupported':
    'Boolean needs two or more visible shapes (rectangle, ellipse, path, star, boolean) with the same parent, none of them a mask',
  'refusal.booleanEmpty': 'The boolean result is empty, so nothing changed',
  'refusal.booleanTooLarge':
    'Too complex for a boolean (over 4,096 segments or 16,384 intersections)',
  'refusal.booleanFailed': 'The boolean operation failed, so nothing changed',
  'refusal.componentInItself': 'A component cannot contain itself.',
  'refusal.componentNested':
    'A component cannot be inside another component. Use an instance of it.',
  'refusal.componentNeeded': 'This needs a component.',
  'refusal.componentInvalid': 'A component in this content is not valid.',
  'refusal.effectLimit':
    'A layer takes at most 8 effects, at most one layer blur and one background blur',
  'refusal.outlineNoStroke': 'This layer has no stroke to outline',
  'refusal.outlineTooLarge': 'This stroke is too complex to outline',
  'refusal.outlineFailed': 'This stroke could not be outlined, so nothing changed',

  // The panels' shared fields.
  'field.mixed': 'mixed',
  'spacing.letterSpacing': 'Letter spacing',
  'spacing.lineHeight': 'Line height',
  'spacing.percent': 'percent',
  'spacing.unitButton': '{field} unit: {unit}',
  'spacing.showIn': 'Show in {unit}',
  'spacing.changeTo': 'Change to {unit}',
  'spacing.severalSizes': 'The text has several font sizes',

  // Import and export.
  'import.noFile': 'No SVG file',
  'import.done.one': 'Imported {name}',
  'import.done.other': 'Imported {count} files',
  'import.skipped': 'Skipped: {names}',
  'import.fileFailed': 'Failed: {name} ({reason})',
  'import.failed': 'Import failed: {reason}',
  'export.svgWithoutBlur.one': 'Background blur is left out of SVG (1 layer). Use PNG to keep it.',
  'export.svgWithoutBlur.other':
    'Background blur is left out of SVG ({count} layers). Use PNG to keep it.',
} as const;
