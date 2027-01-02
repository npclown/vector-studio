import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { posixPath } from '../support/m8-type-reach.js';

// MVP M8 contract, unit M8-U6, M8-A13 (section 9): the host API guide `docs/host-api.md` with the
// section 9 topics and local links that resolve, its AGENTS.md ownership row, and one
// compiler-API check that every export M8 added to `editor-core`, `react` and `ui` carries a
// TSDoc comment. "Added" is measured against the own exports of each built entry at 17a2b0a,
// listed below; an export re-exported from another package (M8-T1, M8-T2) keeps its owner's
// declaration and is covered by the reach tests, except `react`'s one value re-export,
// `extensionCommand`, whose re-export carries its own comment. The built declarations are read,
// so `pnpm typecheck` (or a build) runs first, as in `pnpm check`.

const root = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

/** The own exports (declared in the package's `dist`) of each built entry at 17a2b0a. */
const AT_17A2B0A: Readonly<Record<'editor-core' | 'react' | 'ui', readonly string[]>> = {
  'editor-core': [
    'AlignEdge',
    'Command',
    'CommandResult',
    'CustomNodeType',
    'DEFAULT_FRAME_FILL',
    'DEFAULT_KEYMAP',
    'DEFAULT_PATH_STROKE',
    'DEFAULT_RECTANGLE_FILL',
    'DEFAULT_SHAPE_STROKE',
    'DiagnosticEvent',
    'DistributeAxis',
    'DocumentChangeCause',
    'DocumentCommand',
    'Editor',
    'EditorErrorCode',
    'EditorEvent',
    'EditorGesture',
    'EditorOptions',
    'EditorSnapshot',
    'Extension',
    'ExtensionApi',
    'ExtensionCommand',
    'ExtensionTool',
    'HistoryState',
    'IdSource',
    'InputEvent',
    'KeyBinding',
    'Modifiers',
    'NodeProps',
    'PagePoint',
    'PathAnchor',
    'PathAnchorRef',
    'PathEditAnchor',
    'PathEditOverlay',
    'PathEditState',
    'Placement',
    'Platform',
    'Quad',
    'Query',
    'QueryResult',
    'ReorderOp',
    'Segment',
    'SelectionHandles',
    'SessionCommand',
    'SnapOverlay',
    'StrokePatch',
    'StyleProps',
    'TextAffinity',
    'TextCaret',
    'TextEditOverlay',
    'TextEditPending',
    'TextEditState',
    'TextStyle',
    'ToolApi',
    'ToolGesture',
    'ToolId',
    'ToolName',
    'ToolOverlay',
    'ViewportSize',
    'ZOOM_MAX',
    'ZOOM_MIN',
    'createCounterIdSource',
    'createEditor',
    'eventChord',
    'starExtension',
  ],
  react: [
    'CanvasSize',
    'EditorCanvas',
    'EditorCanvasProps',
    'EditorProvider',
    'EditorProviderProps',
    'RendererFactory',
    'RendererHandle',
    'useEditor',
    'useEditorCommands',
    'useEditorSelector',
  ],
  // The package is new in M8 (M8-U3).
  ui: [],
};

/** The re-exports M8 added that carry a comment of their own at the re-export. */
const REEXPORTS: Readonly<Record<keyof typeof AT_17A2B0A, readonly string[]>> = {
  // V-122 (V122-U6): the keys of the override commands, from the model; V-138 (A-S2): the value of
  // a variable; V-161 (K1): the check of a link; V-167 (S3): the sides of a stroke;
  // V-168 (S1): the kinds of line end.
  'editor-core': [
    'ARROWS',
    'isTextLink',
    'layerTypography',
    'overridePath',
    'plainStroke',
    'resolvedVariableValue',
    'sidedStroke',
    'splitOverridePath',
    'strokeSideWidths',
  ],
  // V-134: the coefficients of the image adjustments, from the contracts.
  react: [
    'ARROWS',
    'canCombine',
    'canLieInBoolean',
    'extensionCommand',
    'imageAdjustCoefficients',
    'isTextLink',
    'overridePath',
    'paintOrder',
    'pathEnds',
    'plainStroke',
    'resolvedVariableValue',
    'shownArc',
    'sidedStroke',
    'splitOverridePath',
    'strokeSideWidths',
    'withShownArc',
  ],
  ui: [],
};

/** The exports M8 added that the check covers, per package. */
const ADDED: Readonly<Record<keyof typeof AT_17A2B0A, readonly string[]>> = {
  'editor-core': [
    // V-168 (arrowheads on open paths) adds the kinds and which ends of a path take one.
    'ARROWS',
    'pathEnds',
    // V-175 (lines and groups in booleans, L1).
    'canCombine',
    'canLieInBoolean',
    // V-172 (text styles in instances) adds the look of a text layer.
    'LayerTypography',
    'layerTypography',
    // and the input of `setInstanceTypography`.
    'OverrideTypographyInput',
    // V-170 (corner smoothing) adds the outline of a smoothed box.
    'boxOutline',
    // V-78 adds the auto layout patch of `setLayout`.
    'AutoLayoutPatch',
    // V-131 (polygons and arcs) adds the values that an arc shows.
    'ArcRecipe',
    'ArcValues',
    'shownArc',
    'withShownArc',
    'LayoutLimitsPatch',
    // V-129 adds the answer of `booleanState`.
    'BooleanState',
    // V-131 (arc handles) adds the result of the `arcHandles` query.
    'ArcHandles',
    // V-177 (bend, cut and join) adds the result of the `pathCommands` query.
    'PathCommands',
    // V-107 (corner radius handles) adds the result of the `cornerHandles` query.
    'CornerHandles',
    // V-148 (gap and padding handles) adds the result of the `spacingHandles` query and its parts.
    'SpacingDrag',
    'SpacingHandle',
    'SpacingHandles',
    // V-151 adds the result of the `selectionSpacing` query.
    'SelectionSpacing',
    // V-153 adds the result of the `selectionColors` query and the name of one colour of a layer.
    'ColorPlace',
    'SelectionColors',
    // V-154 adds the matches of the `findText` query.
    'TextMatch',
    // V-161 (text links) adds the style of `setText` and `setTextStyle` and the check of a link.
    'TextStylePatch',
    'isTextLink',
    // V-155 adds the result of the `outlineScene` query.
    'OutlineItem',
    'OutlineScene',
    // V-30 (export) adds the export scene types of the `exportScene` query.
    'ExportNode',
    // V-100 (distances with Alt) adds the result of the `distances` query.
    'DistanceLine',
    'DistanceOverlay',
    // V-160 adds the result of the `exportCss` query.
    'CssExport',
    // V-45 adds the omissions of the `exportSvgOmissions` query.
    'ExportOmission',
    'ExportScene',
    'ExtensionCommandBuilder',
    'ExtensionSummary',
    // V-91 (gradient handles) adds the mode's state, overlay and the name of a gradient.
    'GradientEditState',
    'GradientOverlay',
    'GradientSlot',
    // V-32 (images) adds the command input of an image asset.
    'ImageAssetInput',
    // V-83 (image crop) adds crop mode's state, overlay and patch.
    // V-134 adds the values of `setImagePaint`'s `adjust`.
    'ImageAdjustPatch',
    'ImageCropOverlay',
    'ImageCropPatch',
    'ImageCropState',
    // V-38 (rulers, guides and layout grids) adds the layout-grid geometry.
    'LayoutGridBand',
    'LayoutGridGeometry',
    'LayoutGridLine',
    'MAX_GRID_LINES',
    'PageCorners',
    // V-94 adds the events that ask the host's interface for something.
    'RequestEvent',
    'StarCreateArgs',
    // V-33 (SVG import) adds the converter and its types.
    'SvgImport',
    'SvgImportOptions',
    'SvgTextMeasure',
    'SvgTextRun',
    // V-81 (text styles) adds the command input of a typography.
    'TypographyInput',
    'extensionCommand',
    'isSvgText',
    // V-89 adds the dashes of a stroke as subpaths, for a host's own exporter.
    'joinedDashes',
    'layoutGridLines',
    'overridePath',
    // V-169 (first on top, Z1): the order in which children are drawn.
    'paintOrder',
    'plainStroke',
    'resolvedVariableValue',
    'sidedStroke',
    'splitOverridePath',
    // V-167 (strokes for each side) adds the drawn shape of a sided stroke.
    'strokeBand',
    // V-169 (strokes in layout, K1): the room of a holder's strokes.
    'strokeRoom',
    'strokeSideWidths',
    'svgToFragment',
  ],
  react: [
    // V-168 (arrowheads on open paths).
    'ARROWS',
    'pathEnds',
    // V-175 (lines and groups in booleans, L1).
    'canCombine',
    'canLieInBoolean',
    // V-104 adds the copy of an export to the system clipboard.
    'CopyAsFormat',
    'CopyAsNotice',
    'CopyAsOptions',
    // V-30 (export) adds the PNG export.
    'ExportPngOptions',
    // V-72 adds the JPEG and PDF exports.
    'ExportJpegOptions',
    'ExportPdfOptions',
    // V-32 (images) adds the image source, the header parser and the file input.
    'ImageBlobLike',
    'ImageDocumentLike',
    'ImageFileLike',
    'ImageHeader',
    'ImageNotice',
    'ImagePickerInput',
    'ImageSource',
    'ImageSourceHost',
    'ImageSourceOptions',
    'ImageSourceReply',
    // V-33 (SVG import) adds the file import.
    'ImportSvgFilesOptions',
    'PlaceImagesOptions',
    'PlaceImagesOutcome',
    'SVG_FILE_OFFSET',
    'SvgFileImport',
    'SvgFileLike',
    'copyAs',
    'createImageSource',
    'exportJpeg',
    'exportPdf',
    'exportPng',
    'extensionCommand',
    'imageAdjustCoefficients',
    'imageAssetFromBlob',
    'importSvgFiles',
    'isImageFile',
    'isSvgFile',
    'isTextLink',
    'overridePath',
    // V-169 (first on top, Z1): the order in which children are drawn.
    'paintOrder',
    // V-167 (strokes for each side), from the model.
    'plainStroke',
    'sidedStroke',
    'strokeSideWidths',
    'resolvedVariableValue',
    'shownArc',
    'withShownArc',
    'pickImageFiles',
    'placeImageFiles',
    'placeImagesFromPicker',
    'raiseImageNotice',
    'readImageHeader',
    'splitOverridePath',
    'subscribeCopyAsNotices',
    'subscribeImageNotices',
    'useActivePage',
    'useEditorQuery',
    'useHistory',
    'useNode',
    'usePages',
    'useScope',
    'useSelection',
    'useSnapping',
    'useTool',
    'useViewport',
  ],
  ui: [
    'AppearancePanel',
    'AppearancePanelProps',
    // V-25 slice 10 adds the canvas context menu.
    'CanvasContextMenu',
    'CanvasContextMenuAt',
    'CanvasContextMenuProps',
    // V-41 (canvas background and grid).
    'CanvasSection',
    // V-149 (the colour picker).
    'ColourChange',
    'ColourPicker',
    'ColourPickerProps',
    // V-98 (the command search).
    'CommandSearch',
    'CommandSearchProps',
    // V-101 (component list).
    'ComponentList',
    'EditorPanels',
    // V-25 (editor UI usability) adds the icon toolbar, the zoom menu and the tree's props.
    'EditorToolbar',
    'EditorToolbarProps',
    // V-30 (export).
    'ExportPanel',
    // V-154 (find and replace text).
    'FindReplace',
    'FindReplaceProps',
    // V-134 (image adjustments).
    'ImageAdjustFilter',
    // V-106 (the host's commands in the command search).
    'HostCommand',
    // V-33 (SVG import).
    'ImportPanel',
    // V-37 (the focused layer of an instance).
    'InstanceFocus',
    'LayerTree',
    'LayerTreeProps',
    // V-114 (a host's own number fields).
    'NumberRule',
    'PageList',
    'PanelBoundary',
    'PanelBoundaryProps',
    'PanelBoundaryState',
    'PanelContribution',
    'PanelError',
    'PanelErrorCode',
    'PanelProvider',
    'PanelProviderProps',
    'PanelResolution',
    'PercentKind',
    'PropertyPanel',
    'PropertySections',
    'ResolvedPanel',
    // V-94 (the shortcut list).
    'ShortcutList',
    'ShortcutListProps',
    // V-162 (themes).
    'ThemeName',
    'ThemeToken',
    'ThemeValues',
    'VS_THEMES',
    'VS_THEME_TOKENS',
    // V-162 (Korean screens).
    'EN_MESSAGES',
    'KO_MESSAGES',
    'LOCALES',
    'Locale',
    'MessageKey',
    'Messages',
    'Translate',
    'UiLocaleProvider',
    'UiLocaleProviderProps',
    'formatMessage',
    'useMessages',
    'StylesPanel',
    'ToolbarPrimaryRow',
    'ToolbarRowProps',
    'ToolbarSecondaryRow',
    'UiExtension',
    'ZoomMenu',
    'importMessages',
    'clearInstanceFocus',
    'focusInstanceAt',
    'getInstanceFocus',
    'readNumberText',
    'resolvePanels',
    'selectForContextMenu',
    'setInstanceFocus',
    // V-155 (a host's own buttons with a shortcut in the tooltip).
    'shortcutFor',
    'stepNumber',
    // V-173 (the undo keys in a host's own fields).
    'FieldKeysText',
    'useFieldKeys',
    'useInstanceFocus',
    // V-178 (folders of styles and variables).
    'FolderItem',
    'NamedEntry',
    'folderTree',
    'nameFolders',
    'shownEntries',
    'usePanelErrors',
    'withShortcut',
  ],
};

/** The added exports of a package's built entry and the TSDoc text of each. */
function addedExports(name: keyof typeof AT_17A2B0A): Map<string, string> {
  const dist = path.join(root, 'packages', name, 'dist');
  const entry = path.join(dist, 'index.d.ts');
  const program = ts.createProgram([entry], {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
    noEmit: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const module = checker.getSymbolAtLocation(program.getSourceFile(entry)!)!;
  const docs = new Map<string, string>();
  const doc = (symbol: ts.Symbol) =>
    ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim();
  for (const symbol of checker.getExportsOfModule(module)) {
    const alias = (symbol.flags & ts.SymbolFlags.Alias) !== 0;
    const target = alias ? checker.getAliasedSymbol(symbol) : symbol;
    const file = target.declarations?.[0]?.getSourceFile().fileName ?? '';
    const own = posixPath(file).startsWith(`${posixPath(dist)}/`);
    // An own declaration M8 added, or react's one value re-export (M8-T2); other re-exports keep
    // their owner's declaration and comment.
    if (own ? AT_17A2B0A[name].includes(symbol.name) : !REEXPORTS[name].includes(symbol.name)) {
      continue;
    }
    // A re-export's own comment, else its declaration's.
    docs.set(symbol.name, (alias ? doc(symbol) : '') || doc(target));
  }
  return docs;
}

describe('M8-A13: every export M8 added carries TSDoc (section 9)', () => {
  for (const name of ['editor-core', 'react', 'ui'] as const) {
    it(`checks ${name}'s built entry`, () => {
      const docs = addedExports(name);
      expect([...docs.keys()].sort()).toEqual([...ADDED[name]].sort());
      const undocumented = [...docs].filter(([, text]) => text === '').map(([symbol]) => symbol);
      expect(undocumented).toEqual([]);
    });
  }
});

describe('M8-A13: the host API guide (docs/host-api.md, M8-Q14 (a))', () => {
  const guide = read('docs/host-api.md');

  it('covers the section 9 topics', () => {
    const headings = [...guide.matchAll(/^#{1,3} (.+)$/gmu)].map((match) => match[1]);
    expect(headings).toEqual([
      'Host API guide',
      'Creating an editor',
      'The provider and the canvas',
      'Hooks',
      'Commands and queries',
      'Export',
      'Rulers, guides and layout grids',
      'Events',
      'Extensions',
      'Panels',
      'The UI package',
    ]);
    const extensions = guide.slice(guide.indexOf('## Extensions'), guide.indexOf('## The UI'));
    for (const topic of [
      '**Node types**',
      '**Commands**',
      '**Tools**',
      '**Bindings**',
      '### Panels',
    ]) {
      expect(extensions, topic).toContain(topic);
    }
    for (const name of [
      'createEditor',
      'EditorProvider',
      'useEditorQuery',
      'subscribe',
      'PanelProvider',
    ]) {
      expect(guide, name).toContain(`\`${name}`);
    }
  });

  it('links the type declarations instead of copying them, and every local link resolves', () => {
    // No code block: the declarations are linked, not copied.
    expect(guide).not.toContain('```');
    const links = [...guide.matchAll(/\]\(([^)]+)\)/gu)].map((match) => match[1]!);
    const local = links.filter((link) => !/^[a-z]+:/u.test(link));
    expect(local.length).toBeGreaterThan(15);
    for (const link of local) {
      const file = link.split('#')[0]!;
      expect(existsSync(path.join(root, 'docs', file)), link).toBe(true);
    }
    for (const declarations of [
      '../packages/editor-core/src/types.ts',
      '../packages/editor-core/src/editor.ts',
      '../packages/react/src/context.tsx',
      '../packages/react/src/hooks.ts',
      '../packages/ui/src/index.ts',
      '../packages/ui/src/panel-resolve.ts',
    ]) {
      expect(local, declarations).toContain(declarations);
    }
  });

  it('has its row in the AGENTS.md documentation ownership table', () => {
    const agents = read('AGENTS.md');
    const table = agents.slice(
      agents.indexOf('## Documentation ownership'),
      agents.indexOf('## Working rules'),
    );
    expect(table).toMatch(
      /^\| `docs\/host-api\.md` +\| Host embedding: editor, provider, hooks, commands, events, extensions, UI +\| Type declarations; product behavior +\|$/mu,
    );
  });
});
