# Vector Studio requirements v0.1

Status: Accepted product baseline for prototype planning

This document is the source of truth for product goals, behavior, scope, and deferrals. System boundaries belong in `ARCHITECTURE.md`; execution and validation details belong in the active plan and validation documents.

## Product goal

Vector Studio is an embeddable vector-editor SDK for React and Next.js applications. Its core must remain framework-independent so Vue, Svelte, and vanilla bindings can be added later.

The long-term direction is a precise and extensible editor comparable to Figma. The initial experience and UI should stay small and approachable, closer to Excalidraw. The first deliverable is an in-repository prototype, not a production application or public package.

The MVP requirements below describe the intended editor, not a claim that the graphics prototype implements them. The narrower P0-P5 validation slice and remaining coverage are tracked in [the prototype roadmap](prototype-plan.md#requirement-coverage). Deferral from that slice does not remove an MVP requirement.

## SDK model

- The editor engine owns live editing state.
- Host applications execute commands, subscribe to changes, and read stable snapshots.
- React provides a provider, hooks, and headless primitives.
- A minimal UI exists only to validate the public headless API.
- The core does not depend on React or browser DOM types.
- Next.js support requires reliable client-component usage; SSR rendering is not required.

## Document

- A document contains multiple pages.
- Each page owns an infinite canvas and a scene-graph root.
- The canonical format is versioned, JSON-serializable application data.
- SVG is a future interchange format, not the internal source of truth.
- Stable opaque string identifiers are used for all persistent entities.
- Animation and collaboration are excluded initially, but the format must be migratable to support them later.

## MVP node types

- Rectangle and rounded rectangle
- Ellipse, whole or as an arc, a pie slice or a ring: its start and sweep (in degrees) and its ratio (the hole, in percent) are fields of the property panel and, since 2026-12-27, handles on the canvas, and stay editable (since 2026-12-26, picked from the comparison with Figma under the user's request for new work; [V-131 contract](plans/viz-v131-editable-polygons-arcs-contract.md)); editing its points makes it a plain path
- Line and arrow
- Open and closed cubic Bezier path, drawn with the pen, the freehand pencil or the polygon tool (V-40)
- Polygon, drawn with the polygon tool: a path that keeps its number of sides (3 to 60), a field of the property panel, until its points are edited (since 2026-12-26; [V-131 contract](plans/viz-v131-editable-polygons-arcs-contract.md)); polygons drawn before are plain paths. It can have one corner radius, in page units, for all its corners, which stay circular at any size of the layer: "Corner radius" beside "Sides" in the property panel, or a host's command (since 2026-12-31, [V-170 contract](plans/viz-v170-corner-smoothing-rounded-polygons-contract.md))
- Star, drawn with the star tool, with its number of points and inner ratio (in percent, V-114) editable afterwards (V-110); it is stored as the `ext.star` custom node. It can have a corner radius as a polygon's, for the inner corners too: "Corner radius" in the star panel, or a host's command (since 2026-12-31, [V-170 contract](plans/viz-v170-corner-smoothing-rounded-polygons-contract.md))
- Rich text
- Group
- Frame
- Mask group
- Simplified component (stored as `symbol`) and component instance

Images are supported as an image fill paint since 2026-11-12 (requested by the user; [V-32 contract](plans/viz-v32-image-contract.md)): pasting, dropping or placing a PNG, JPEG, WebP or GIF image creates a rectangle filled with it, and any fillable shape can take an image fill (fill, fit, stretch or tile), as can a layer of a component instance as its override (since 2026-12-24, requested by the user; [V-68 contract](plans/viz-v68-instance-image-fill-contract.md)). The user can choose which part of a Fill image shows, by moving and scaling the image inside its shape (approved 2026-12-24 under the user's request to go on with recommended work; [V-83 contract](plans/viz-v83-image-crop-contract.md)). Since 2026-12-27 an image fill can also hold adjustments (exposure, contrast, saturation, temperature, tint, highlights and shadows), which the canvas and every export draw and which leave the image itself as it is; the user sets them in the property panel, for a layer or for a layer of a component instance ([V-134 contract](plans/viz-v134-image-adjustments-contract.md)). Image strokes and animated images are deferred.

## Path editing

- Straight and cubic Bezier segments
- Anchor and control-handle editing, with pen and handle lines that show on any colour (since 2026-12-24; [V-74 contract](plans/viz-v74-pen-path-lines-contract.md)) and an outline of the edited path ([V-79 contract](plans/viz-v79-path-edit-outline-contract.md))
- Open and closed subpaths
- Node insertion and removal
- Butt, round, and square caps
- Miter, round, and bevel joins

- Boolean operations (union, subtract, intersect, exclude) on filled shapes, which keep the shapes as layers inside the result: the result follows every edit of a shape and its operation can be changed, it can be flattened into one path, and ungrouping gives the shapes back (since 2026-12-26; [V-129 contract](plans/viz-v129-editable-booleans-contract.md); before that they replaced the shapes with one path, [E41](plans/d9-e41-boolean-effects-contract.md))

Booleans of text, lines, groups and component instances are deferred.

## Text

- Multiple styled runs in a text node
- Font family, size, and color per run; the color is solid or, since 2026-12-24, a linear or radial gradient over the text's box ([V-85](plans/viz-v85-text-gradient-contract.md)), since 2026-12-27 also an angular or diamond one ([V-133](plans/viz-v133-angular-diamond-gradients-contract.md))
- Nine font weights, italic, underline, and strikethrough per run ([V-49](plans/viz-v49-text-styles-contract.md), [V-70](plans/viz-v70-text-formatting-contract.md))
- Wrapping and auto width/height
- Letter spacing, line height, and paragraph alignment, among them justified text, whose wrapped lines fill the box by wider spaces ([V-161](plans/viz-v161-text-justify-links-spacing-contract.md)); the panels show and take the first two in percent of the font size or in px, with the unit shown (since 2026-12-29, [V-152](plans/viz-v152-text-spacing-units-contract.md)). The document stores letter spacing relative to the size, and a line height in the unit it was given in: one in px gives every line of the text that height, whatever the sizes in it (since 2026-12-30, V-161)
- Letter spacing for a part of a text: with characters selected the Text section's field sets theirs alone, at a caret or on the layer the whole text's (since 2026-12-30, [V-161](plans/viz-v161-text-justify-links-spacing-contract.md))
- Links on a part of a text or the whole of it: a web or email address (`http`, `https` or `mailto`, nothing else) typed in the Link field of the Text section, which a link button shows, opened from there and written to an exported SVG; PNG, JPEG and PDF have none (since 2026-12-30, [V-161](plans/viz-v161-text-justify-links-spacing-contract.md))
- Vertical alignment of the text in a fixed-size box, and bullet lists ([V-70](plans/viz-v70-text-formatting-contract.md))
- Numbered lists, and up to five levels for both kinds of list, moved with Tab and Shift+Tab while editing ([V-112](plans/viz-v112-list-levels-contract.md))
- Letter case per run (as typed, upper case, lower case, title case), shown without changing the typed characters, and a space between the paragraphs of a text ([V-115](plans/viz-v115-text-case-spacing-contract.md)), and truncation: a text cut with an ellipsis at the last line that fits its box or at a maximum number of lines, the typed text kept whole
- Normal caret and selection behavior
- Korean IME composition
- System fonts and host-provided web fonts, chosen from a searchable list or typed by name ([V-69](plans/viz-v69-font-list-contract.md))
- External rich-text paste is normalized to plain text initially

## Containers

Frames can contain nested children, have background and border, clip their content, act as future export or animation-scene boundaries, and support basic resize constraints. Auto layout (direction, gap, padding, alignment, hug and fill sizing) is supported since the user's request of 2026-11-12, which lifted its deferral ([V-34](plans/viz-v34-auto-layout-contract.md)). Since V-78 ([contract](plans/viz-v78-auto-layout-options-contract.md)) a row can wrap its children into lines with their own gap, and a child can leave the flow, stay where it is put and follow its constraints. An auto-layout frame and the layers it places can have minimum and maximum widths and heights. Since 2026-12-29 the gap and the paddings of a selected frame or component can be dragged by handles on the canvas ([V-148](plans/viz-v148-spacing-handles-contract.md)). Since 2026-12-30 ([V-169 contract](plans/viz-v169-layout-baseline-strokes-stacking-contract.md)) a row can stand its texts, nested auto-layout frames and instances of auto-layout components on one line of writing, a frame's own strokes can take room in its layout, and the first layer of the flow can be drawn on top; the panel's "Auto layout" section has an option and two buttons for them. A component can have auto layout as a frame does, and a frame that has it keeps it when it becomes a component (since 2026-12-26; [V-125 contract](plans/viz-v125-layout-components-contract.md)). A copy of an auto-layout frame keeps the order of its layers, hidden ones included ([V-126 contract](plans/viz-v126-copied-layer-order-contract.md)), and moving or grouping layers in one without passing a visible layer leaves its hidden layers in their places ([V-127 contract](plans/viz-v127-drop-keeps-hidden-contract.md)). Since V-84 ([contract](plans/viz-v84-clip-content-contract.md)) a frame or component can show its content outside its edges; clipping stays the default. Since V-87 ([contract](plans/viz-v87-frame-corners-contract.md)) a frame or component can have rounded corners, along which it also cuts its content.

Groups scale their children proportionally when resized.

A mask group uses its first path as the mask for its remaining children.

## Colour styles and variables

Since 2026-11-12 (Figma gap item 9; [V-39 contract](plans/viz-v39-styles-variables-contract.md)) a document can hold shared colour styles (a named solid or gradient paint) and variables (named colours or numbers with one value per mode, one mode active). A node's fill, stroke colour, text colour, opacity, stroke width and corner radius can be bound to a style or variable: changing the style, a variable's value or the active mode updates every bound node, and editing a bound value by hand detaches it. The Local styles panel edits the tables when nothing is selected. Since 2026-12-24 ([V-81 contract](plans/viz-v81-text-styles-contract.md)) a document can also hold text styles, a named font, size, weight, italic, letter spacing and line height: a text bound to one changes with it, instance texts that look like their source follow, and editing one of these properties by hand detaches the text. The Text section applies, creates and detaches them, and the Local styles panel edits them. Also since 2026-12-24 ([V-88 contract](plans/viz-v88-effect-styles-contract.md)) it can hold effect styles, a named list of shadows and blurs: a layer bound to one takes its whole list and changes with it, and editing the layer's effects detaches it. A text or effect style can also be updated from a selected text or layer. Since 2026-12-28 ([V-138 contract](plans/viz-v138-variable-aliases-frame-modes-grid-styles-contract.md), part A) a variable's value in a mode can be another variable of the same type: it follows that variable's value, loops are refused, and removing the other variable leaves its value in place. Since the same day (part B) a frame, component or instance can have a variable mode of its own, chosen under "Variable mode" in the property panel ("Auto" follows the place): its bound layers show that mode, and a bound layer moved, pasted or duplicated into it follows. An instance shows its component in the mode of the place where it sits, or in a mode of its own; colours overridden for that instance stay, and a text whose words were changed for it follows while its colour is the variable's, also when the document's mode or the variable's value changes. Also since 2026-12-28 (part C) a document can hold grid styles, a named list of layout grids: a frame or component bound to one takes its whole list and changes with it, and editing its grids or scaling it detaches it. The Layout grid section applies, creates and detaches them, and the Local styles panel edits them. The same day ([V-147 contract](plans/viz-v147-variables-sizes-text-contract.md), unit U1) a number variable can also give the gap and padding of an auto-layout frame or component, the width and height of a rectangle, ellipse or frame, and the font size of a text: a change of the variable or of the mode lays the design out again in the same step, and a resize of the frame around it leaves such a size as it is. In unit U2 a variable can also be a text or a yes-or-no value: a text one gives a text layer its words, in the style of the text's first part, and a yes-or-no one shows or hides a layer of any type; auto layout closes and opens the gap, and typing or hiding by hand detaches the layer. Since 2026-12-29 (unit U4) the property panel has a variable button at each of these fields, and the Local styles panel creates and edits text and yes-or-no variables. Since the same day (unit U3) an instance shows its component laid out with the spacing, sizes, font size, words and visibility of the mode of its place, an instance that hugs its content grows and shrinks with them and moves its neighbours, and a text whose words were changed for that instance keeps following the font size while its size is the variable's. Also since 2026-12-29 ([V-157 contract](plans/viz-v157-paste-styles-across-files-contract.md), units U1 and U2) layers pasted into another file bring the colour, text, effect and grid styles and the variables they use and stay connected to them: a style or variable of the same name and value in that file is used, otherwise it is added there, a variable with the modes that the file lacks. Libraries shared between files and variable scoping stay deferred.

## Components

The studio calls them components everywhere (since 2026-12-28; [V-145 contract](plans/viz-v145-component-words-keys-contract.md)); the document format and the commands keep the word `symbol`.

- Source changes propagate to instances.
- Instances have independent placement and size.
- Instance text content may differ from the source.
- Instances can be detached.
- Components can be combined into a component set of variants named by property values; an instance can switch its variant (V-37, 2026-11-12).
- Instances can override the fill, stroke, opacity, visibility and effects of any layer of their content (V-37, 2026-11-12).
- The studio lists the document's components, each placing an instance in the view, and an instance can be swapped for another component, keeping its place and the overrides of layers with matching names (since 2026-12-25; [V-101 contract](plans/viz-v101-component-list-swap-contract.md)).
- A component can hold instances of other components, to any level, so a change of a button reaches every card that holds one; one card can change the text, look or component of a layer inside its button; a component cannot contain itself, and a component inside a component stays unsupported (since 2026-12-25; [V-122 contract](plans/viz-v122-nested-instances-component-properties-contract.md)).
- A component can define named text, boolean and instance swap properties that its layers follow: the content of a text, whether a layer shows, the component of a nested instance. An instance sets their values in the property panel, and a set's properties hold for all its variants (since 2026-12-25; same contract).
- A nested instance inside a component can be marked "Expose properties": every instance of that component then shows the nested one's component menu, variants and properties in a section of its own in the property panel, without opening its layers (since 2026-12-31; [V-171 contract](plans/viz-v171-exposed-properties-preferred-values-contract.md)).
- An instance swap property can have a list of preferred components, chosen in the property panel of its component: the property's menu on an instance shows them first, in their own group, and every other component below (since 2026-12-31; [V-171 contract](plans/viz-v171-exposed-properties-preferred-values-contract.md)).
- The properties of a component can be put in another order by dragging, or with Alt and an arrow key, and its instances show them in that order (since 2026-12-29; [V-159 contract](plans/viz-v159-reorder-component-properties-contract.md)).
- Hiding, showing or swapping a layer inside an instance, or changing a text that sizes itself, lays out the auto-layout frame around it again, as the same change in the component would: the gap of a hidden icon closes, a longer label pushes its neighbours, and a row makes room for a wider nested component (since 2026-12-25; [V-124 contract](plans/viz-v124-instance-auto-layout-contract.md)).
- An instance of a component with auto layout lays its content out in its own box instead of scaling it: a stretched button keeps its padding, its gap and its text size, and a layer that fills takes the room. Detached, it becomes a frame with the same auto layout, except a flipped one, which keeps its picture only (since 2026-12-26; [V-125 contract](plans/viz-v125-layout-components-contract.md)). Where such a component hugs its content, an instance of it can hug too: a button grows with its label, on every page and inside other components, and the row around it makes room, in the same undo step. A new instance hugs; one resized by hand or by the scale tool keeps that size until Hug is chosen again; a component that gains auto layout makes its unresized instances hug, and other instances that were fixed stay so. Other instances keep the size of their box.
- A text inside an instance can have its own font, weight, size, italic, letter spacing and line height, or a reusable text style, set in the property panel after the text is chosen in the instance's layer list. Each setting stands apart from the words and from the others, whatever is not set keeps following the component, and one button returns the text to the component's look (since 2026-12-31; [V-172 contract](plans/viz-v172-instance-text-style-overrides-contract.md)).
- Overrides of layer geometry are deferred, as are other text settings than these in an instance, such as alignment.

## Initial appearance model

- Solid fill
- Since 2026-12-29 ([V-149 contract](plans/viz-v149-colour-picker-contract.md)) every colour of the property and style panels opens the editor's own colour picker beside the panel: an area of saturation and brightness, a hue bar, the colour as Hex, RGB, HSL or HSB, the browser's screen eyedropper where it has one, the colours used on the page, the palette and, for fills, strokes and text, the document's colour styles and colour variables, which one click binds. It works with the keyboard alone. A drag in it is one undo step, and the canvas follows it before the release, except for the values of styles and variables. Fills, strokes, gradient stops, colour styles and colour variables have an alpha bar and field in it too; every gradient stop has a well of its own; and the alpha fields of the property panel are in percent. A solid fill, stroke or text colour has the palette and the screen eyedropper in its picker only; where there is no such colour (no fill, an image, or layers of different kinds without a gradient) the palette stays in the panel.
- One linear or radial gradient; since 2026-12-24 its start, end and stops can be dragged on the canvas ([V-91 contract](plans/viz-v91-gradient-handles-contract.md)). Since 2026-12-27 the gradient can also be angular (its colours run once clockwise around a centre) or a diamond, chosen in the panel and placed on the canvas, where the stops of an angular one are dragged around a ring; the exports draw both and an exported SVG brings them back when it is imported ([V-133 contract](plans/viz-v133-angular-diamond-gradients-contract.md))
- Stroke color and width
- Dash pattern
- Stroke join and cap
- Stroke position on a closed outline: centred on the edge, inside it or outside it (since 2026-12-24, requested by the user; [V-71 contract](plans/viz-v71-stroke-position-contract.md)). An open path or a line keeps the value and draws centred
- Several strokes per layer, up to 16, each with its own paint, width, position, join, cap and dash (since 2026-12-24, requested by the user; [V-86 contract](plans/viz-v86-multiple-strokes-contract.md))
- A stroke width for each side of a rectangle, frame or component: such a stroke is solid, follows the layer's corners as a CSS border does, and stays in exports and copied CSS (since 2026-12-30, [V-167 contract](plans/viz-v167-stroke-sides-contract.md)). "Sides" in the Stroke section of the property panel chooses all sides, one of them, or "Custom" with a width for each; a host sets them through the commands
- Arrowheads at the ends of an open path, and three more kinds for lines and paths: a reversed triangle, a circle and a diamond; a head follows the path's last stretch and the stroke width, and stays in exports and in "Outline stroke" (since 2026-12-30, [V-168 contract](plans/viz-v168-arrowheads-contract.md)). The property panel chooses the kind at the start and at the end of one selected line or open path and swaps the two; a host sets them through the commands
- Opacity, shown and typed in percent in the property panel (since 2026-12-25, picked from the feature inventory under the user's request for new work; [V-99 contract](plans/viz-v99-opacity-percent-contract.md))
- Independent corner radii of rectangles, and of frames and components since V-87; since 2026-12-25 they can be dragged by handles inside the corners on the canvas ([V-107 contract](plans/viz-v107-corner-handles-contract.md))
- Corner smoothing for rectangles, frames and components, from 0 to 1: each round corner leaves its sides earlier and bends more gently, in the fill, the strokes, hit testing, shape operations and PNG, JPEG, SVG and PDF exports; a frame's content is still cut at the plain round corner, which a stroke with its own side widths and a shadow with spread keep too (since 2026-12-31, [V-170 contract](plans/viz-v170-corner-smoothing-rounded-polygons-contract.md)). A button on the heading line of "Corner radii" in the property panel opens the field "Smoothing", in percent; a host sets it through the commands

- Drop shadows and layer blur ([E41](plans/d9-e41-boolean-effects-contract.md))
- Inner shadows and background blur ([V-36](plans/viz-v36-inner-shadow-background-blur-contract.md)); background blur shows only on layers outside groups with opacity or effects
- Shadow spread ([V-109](plans/viz-v109-shadow-spread-contract.md)): a drop or inner shadow can grow or shrink before it is blurred; it shows on rectangles, ellipses and frames, components and instances that clip their content
- Multiple fills per node, each with its own opacity, visibility and blend mode, and the 16 W3C blend modes on nodes ([V-35](plans/viz-v35-fills-blend-contract.md), requested by the user 2026-11-12)

## Editing behavior

- Click, additive, and marquee selection, with an outline that shows on any colour (since 2026-12-24; [V-65 contract](plans/viz-v65-selection-outline-contract.md))
- Selecting an inner layer directly with Ctrl+click (Cmd on a Mac), its container with Shift+Enter and its siblings with Tab and Shift+Tab (since 2026-12-24, picked from the feature inventory under the user's request for new work; [V-93 contract](plans/viz-v93-select-inner-contract.md)); `Ctrl+M` lets Tab leave the canvas with the selection kept
- Selecting, from one selected layer, the other layers of the page with the same fill, stroke, effects, font, text properties or component, from the right click menus (since 2026-12-25, picked from the feature inventory under the user's request for new work; [V-102 contract](plans/viz-v102-select-same-contract.md))
- Move, resize, and rotate
- A selected frame or component moves by a drag from anywhere inside it, also from one of its layers; a click there still selects the layer (since 2026-12-24, picked from the feature inventory under the user's request for new work; [V-95 contract](plans/viz-v95-drag-inside-selected-contract.md))
- Shift draws square boxes and keeps proportions while resizing; Alt draws and resizes from the centre (since 2026-12-23, requested by the user; [V-47 contract](plans/viz-v47-drag-modifiers-contract.md))
- A layer can be locked in its ratio of width to height, stored with the layer; the resize handles then keep its proportions without Shift, while layouts, size limits, variables and commands that set a size are not held to it (since 2026-12-30, [V-166 contract](plans/viz-v166-aspect-lock-contract.md)). The button "Lock aspect ratio" beside the rotation in the property panel locks and frees the selected layers, and with the lock a width typed there changes the height by the same factor, and the other way round; several selected layers keep their proportions when one of them is locked. A host sets the lock with a command
- Grouping and layer reordering, also by dragging rows in the layer tree, within a container or into another ([V-48 contract](plans/viz-v48-layer-drag-contract.md))
- Finding layers of the page by name in the layer list, and a right click menu on its rows with the canvas menu's actions and Rename (since 2026-12-24, picked from the comparison with Figma under the user's request to go on with recommended work; [V-96 contract](plans/viz-v96-layer-search-menu-contract.md)). Since 2026-12-25 this menu and the canvas menu group items in submenus that also work by keyboard, so that they fit a window 720 px high ([V-117 contract](plans/viz-v117-menu-submenus-contract.md))
- Copying the style of one layer (fills, stroke, effects, opacity, blend mode, corner radii and their smoothing, text style) and pasting it onto others (since 2026-12-23, approved by the user; [V-54 contract](plans/viz-v54-copy-style-contract.md))
- Duplicating a page with its layers, guides, background and grid (since 2026-12-23, approved by the user; [V-55 contract](plans/viz-v55-duplicate-page-contract.md))
- Reordering pages by dragging a page in the page list, or with Alt and an arrow key on a focused page (since 2026-12-24, picked from the feature inventory under the user's request for new work; [V-97 contract](plans/viz-v97-page-reorder-contract.md))
- Showing the distances from the selection to another layer, or to the sides of the frame round it, while Alt is held and the pointer is on that layer, or on the selection for its frame (since 2026-12-25, picked from the comparison with Figma under the user's request for new work; [V-100 contract](plans/viz-v100-distances-contract.md))
- Selection colours (since 2026-12-29, picked from the comparison with Figma under the user's request for new work; [V-153 contract](plans/viz-v153-selection-colours-contract.md)): with several layers selected, or a frame, group or component with layers in it, the property panel lists every colour of their fills, strokes, text and gradient stops at any depth, and a change of one, by the colour picker, its hex text or its alpha, changes it in all its places in one undo step, with the canvas following a drag. A colour from a style or variable is listed by its name; changing it detaches the places whose value changed. The content of component instances is not listed
- Align and distribute, with buttons and with shortcuts (distributing since 2026-12-28; [V-145 contract](plans/viz-v145-component-words-keys-contract.md)). Since 2026-12-29 (picked from the comparison with Figma under the user's request for new work; [V-151 contract](plans/viz-v151-tidy-up-spacing-contract.md)) Tidy up, by its button in the property panel, `Ctrl+Alt+Shift+T` or the command search, puts several layers into even columns and rows in one step, and two fields beside the button show and set the space between the columns and between the rows
- Flip horizontal and vertical, in place (since 2026-12-23, approved by the user; [V-53 contract](plans/viz-v53-flip-contract.md)); images, text and instance content mirror too since 2026-12-24 ([V-67](plans/viz-v67-flip-content-contract.md)), and only custom shapes keep their direction
- Replacing layers by a copy of what was copied ("Paste to replace"), turning layers by 90° to the right or left, resizing a frame to fit its content (`Ctrl+Alt+Shift+F`), and going from a component instance to its main component, from the right click menus and the command search (since 2026-12-29, picked from the comparison with Figma under the user's request for new work; [V-156 contract](plans/viz-v156-layer-commands-contract.md))
- Scale the selection as a picture with the scale tool (K): its strokes, corner radii (not a star's), effects, text sizes and auto-layout spacing grow or shrink with it, while ordinary resizing changes the box only; the content of a component instance keeps its source's sizes (since 2026-12-25, [V-108 contract](plans/viz-v108-scale-tool-contract.md))
- Outline stroke, which turns a stroke into an editable filled shape, and Simplify, which removes points of a path that its shape does not need (since 2026-12-24, picked from the feature inventory under the user's request for new work; [V-75 contract](plans/viz-v75-outline-simplify-contract.md))
- Number keys set the opacity of the selected layers: `5` is 50%, `0` is 100%, and two quick digits such as `4` `5` are 45% (since 2026-12-24, requested by the user; [V-73 contract](plans/viz-v73-opacity-keys-contract.md))
- Snapping to object/frame edges and centers, equal spacing, and rotation angles
- Rulers, page guides and frame layout grids (grid, columns, rows), with snapping to guides and grid lines (since 2026-11-12, requested by the user; [V-38 contract](plans/viz-v38-rulers-guides-grids-contract.md))
- A per-page canvas background colour and a canvas-wide grid with its colour and size, shown with the Grids toggle (since 2026-11-13, requested by the user; [V-41 contract](plans/viz-v41-canvas-background-grid-contract.md))
- An outline view that shows every layer of the page as a thin line without fills, strokes and effects and without cutting any off, and a pixel grid at whole page units from 800 % zoom on, both in the zoom menu and by a key (since 2026-12-29, picked from the comparison with Figma under the user's request for new work; [V-155 contract](plans/viz-v155-outline-view-pixel-grid-contract.md))
- A studio button that turns all snapping off and on (since 2026-12-23, approved by the user; [V-52 contract](plans/viz-v52-snapping-toggle-contract.md))
- Zoom and pan; a pinch zooms, on a trackpad (reported by Chrome and Edge as Ctrl+wheel) and with two fingers on a touch screen, where the two fingers also pan and one finger alone is the tool's press (since 2026-12-25, [V-103](plans/viz-v103-pinch-zoom-contract.md))
- Copy and paste
- Undo and redo
- Configurable shortcuts, which in the studio work right after a mouse press on a panel or after Enter or Escape closes a rename field (since 2026-12-23; [V-57](plans/viz-v57-canvas-focus-contract.md) and [V-58](plans/viz-v58-rename-page-double-click-contract.md) contracts), and as soon as it has opened, without a press first (since 2026-12-28; [V-144 contract](plans/viz-v144-focus-on-open-contract.md))
- Undo and redo keys in a field of a panel, which act on the document while the field holds no typed text, and on that text while it does; Escape there takes a typed text back, and pressed again returns to the canvas (since 2026-12-30; [V-164 contract](plans/viz-v164-field-keys-contract.md)). On a panel's menu, checkbox, slider or button the undo and redo keys act on the document too (since 2026-12-31; [V-173 contract](plans/viz-v173-panel-undo-keys-contract.md))
- Since 2026-12-24 ([V-94 contract](plans/viz-v94-shortcuts-contract.md), picked from the feature inventory under the user's request for new work): a list of all shortcuts, opened from the status bar or with `Ctrl+Shift+?` and made from the live keymap, and shortcuts for aligning, renaming (`F2`), framing the selection and swapping fill and stroke
- Command search (since 2026-12-25, picked from the feature inventory under the user's request for new work; [V-98 contract](plans/viz-v98-command-search-contract.md)): a search box, opened from the status bar or with `Ctrl+/`, that finds an editor command by name and runs it. Since 2026-12-25 it also finds the studio's own commands (New file, Save file, Open file, the stored files, the version history (since 2026-12-29), Import SVG, Export, and adding, duplicating and removing a page) and the "Select same …" items of the right-click menu ([V-106 contract](plans/viz-v106-command-search-studio-contract.md)).
- Find and replace (since 2026-12-29, picked from the comparison with Figma under the user's request for new work; [V-154 contract](plans/viz-v154-find-replace-text-contract.md)): `Ctrl+F` on the canvas, or the command search, opens a panel that finds words in the document's text layers and in the texts that component instances store, on the page or on all pages, shows them one after another, and replaces one or all, the latter as one undo step; hidden layers are included, and words of locked layers and of text variables are found but not replaced
- Alt-drag duplication and keyboard nudging
- Since 2026-12-28 (picked from the comparison with Figma under the user's request for new work; [V-145 contract](plans/viz-v145-component-words-keys-contract.md)): a hand tool (`H`) whose drag moves the view; shortcuts to make a component (`Ctrl+Alt+K`), to distribute spacing (`Alt+Shift+H`, `Alt+Shift+V`) and to change the text size by one (`Ctrl+Shift+>`, `Ctrl+Shift+<`); Duplicate, pressed again after a copy was moved, places the next copy at the same distance; a double-click or Enter on a rectangle or an ellipse edits its points, which makes it a path, unless nothing was changed when the editing ends
- Overlap-selection cycling and frame-entry editing
- Minimal layer and property panels; the property panel starts with a layer's position, size and layout (since 2026-12-28, [V-146](plans/viz-v146-panel-order-contract.md)); every property field shows its name (the four corner radii and the rotation a mark or symbol) and every menu shows words, and by default the studio shows no debugging panel, and its sample Star panel only for a selected star (since 2026-12-24, [V-62](plans/viz-v62-panel-names-contract.md)); a number field also takes a simple calculation or a percentage, and the up and down arrow keys step it (since 2026-12-24, [V-92](plans/viz-v92-number-fields-contract.md)), and dragging the field's visible name left or right changes it with the canvas following, one undo step a drag (since 2026-12-29, [V-150](plans/viz-v150-label-drag-contract.md))

All persistent changes occur through commands and transactions. Continuous pointer movement and text input are merged into useful history steps. Selection, hover, viewport, and panel state are not document history.

## Interface language and theme

- The UI package shows its words in English or Korean, or in words the host supplies, as the host chooses (approved 2026-12-29; [V-162 contract](plans/viz-v162-korean-ui-dark-theme-contract.md)).
- Its interface colours are custom properties with a light and a dark set of values.
- The document, the commands and every export are the same in every language and theme.

## Persistence

- JSON serialization and deserialization
- Host-controlled persistence
- Optional IndexedDB adapter with autosave
- Restore document content and the last open page
- The next-host studio autosaves by default, warns before leaving with unsaved work, and never lets one tab silently replace another tab's saved work (since 2026-12-23, [V-43](plans/viz-v43-default-autosave-contract.md))
- The studio can start a new, blank document (since 2026-12-23, approved by the user; [V-51](plans/viz-v51-new-document-contract.md))
- The studio keeps several named files in the browser: a new or opened document is added and replaces none, a list opens, renames and deletes them, a delete can be undone until the list closes, a saved file carries the document's name ([V-76](plans/viz-v76-file-names-contract.md)), and it asks before work that is not stored is left (since 2026-12-24, asked for by the user; [V-66](plans/viz-v66-stored-files-contract.md)). Where the browser stores nothing it asks before it replaces a document that is not blank
- The studio keeps named versions of a file in the browser: "Version history" adds the present state under a name, lists the versions and goes back to one, and what was on the canvas before is kept as a version first; a version also opens as a new file or is saved to disk (since 2026-12-29, picked from the comparison with Figma under the user's request for new work; [V-158 contract](plans/viz-v158-named-versions-contract.md))
- The studio reopens a file at its last canvas position and zoom (since 2026-12-24, [V-66](plans/viz-v66-stored-files-contract.md))
- Do not restore transient selection, hover, or panel state initially

## Path rendering failures

Decided 2026-10-24 for P3 ([E11-Q3 (a)](plans/d9-e11-p3-c03-c05-closure-contract.md#91-user-decisions-2026-10-24); classes and sources in the [E11-U4 addendum](plans/d9-e11-u4-failure-behavior-addendum.md)). The document is never rejected because a path cannot be meshed: every other node draws in paint order, and each failure is reported by one warning diagnostic, `render.path-mesh-failure` (at most 4,096 queued and 32 per frame; overflow is counted, not reported).

- **O1, not drawn.** If either drawable paint of a path fails, the whole path (fill and stroke) is not drawn. Codes: `invalid-path`, `invalid-tolerance`, `invalid-stroke`, `numeric-range`, `work-limit`, `unsupported-geometry` (path scope); `internal-error`, `resource-limit`, `invalid-request`, `disposed` (batch scope); `tolerance-range`, `fringe-range`, `fringe-unsupported`, `packing-range`, `invalid-response`, `invalid-mesh`, `port-version`, `mesh-pipeline-unavailable` (renderer scope). This is P3 product behavior; later kernel work may shrink the inputs that reach it (classes of input: see the addendum). E24 (2026-10-29) adds `dash-limit` (renderer scope): a dashed stroke of more than 4,096 dashes ([E24-K8](plans/d9-e24-dash-contract.md)).
- **O2, drawn without its coverage fringe.** Code `fringe-work-cap`: a paint mesh with more than 128 distinct boundary vertices draws its region triangles only. This outcome lasts only while the TypeScript fringe builder ships; its placement decision (E12, or E6) removes or re-decides it. E39 (2026-11-07) adds `path-coarsened` (renderer scope): the paint draws, but from a mesh the kernel built at a coarser tolerance than requested to stay within its size bound ([E39-K4](plans/d9-e39-gpu-stencil-path-contract.md)).
- **O3, hidden by the joint overlay.** Code `overlay-unsupported`: a path with both paints at an opacity between 0 and 1 whose joint overlay cannot be built is not drawn, fill included. This outcome lasts only while the TypeScript overlay builder ships, as O2.
- **O4, drawn without its positioned stroke.** Code `stroke-align-unsupported` (renderer scope, since 2026-12-24): the fill draws and the inside or outside stroke does not, because one of the path's two meshes is not one the stencil can count (for a fill, a winding bound of 120 or more) ([V71-K5](plans/viz-v71-stroke-position-contract.md#5-drawing-renderer-core-renderer-webgpu)).
- **Not failures.** A renderer without a fringe builder draws meshes without a fringe, and a path with a singular transform is not drawn. Neither is reported.
- **Rejected, not drawn less.** A renderer without a stroke port rejects a scene that holds a stroke of width > 0 as `unsupported-feature` (a stroke of width 0 is accepted and draws nothing), and the editor reports the diagnostic `editor.renderer-unsupported`, leaves that path (fill included) out until an edit touches it, and draws the rest of the page; a fill-only scene draws as usual. Decided 2026-11-04 by the user ([pre-alpha gate PA-U8](plans/pre-alpha-gate-plan.md#10-progress)): the wording follows the B2 stroke contract's amendment S4 (ST-A10) instead of the earlier "draws fills only".

## Platform and performance

- Current desktop Chrome and Edge are the prototype target.
- When WebGPU is unavailable, the next-host studio says why over the canvas. If the browser gives no graphics adapter, it names the browser's graphics acceleration setting and copies its address (since 2026-12-23, requested by the user; [V-50 contract](plans/viz-v50-webgpu-guide-contract.md))
- A document may contain 10,000 nodes.
- In a worst-case scene, all 10,000 nodes may be visible.
- Typical editing targets 60 frames per second.
- A 10,000-simple-node stress scene targets at least 30 frames per second.
- Pointer responsiveness has priority over background or nonessential work.

## Extension direction

Initially, trusted extensions are registered by the host at build time. They may contribute node definitions, tools, commands, shortcuts, and UI panels. Extensions use commands, queries, and events rather than mutating the store or renderer directly.

Untrusted plugins, sandbox execution, a marketplace, import of formats other than SVG, raster editing (the pixels of an image; an image fill can be cropped and adjusted), animation, and real-time collaboration are deferred. Export to PNG (at a scale) and SVG of the page, the selection or an artboard is supported since 2026-11-09 (requested by the user; [V-30 export contract](plans/viz-v30-export-contract.md)), with shadows and blurs since 2026-12-23 ([V-45 contract](plans/viz-v45-export-effects-contract.md)). JPEG, PDF (shapes as vectors, text as pictures), background blur in SVG, and exporting each artboard or selected layer by itself in one ZIP or PDF are supported since 2026-12-24 (requested by the user; [V-72 contract](plans/viz-v72-export-formats-contract.md)); the selection is copied to the system clipboard as a PNG image or as SVG text from the right click menus, and as a PNG with Ctrl or Cmd+Shift+C, since 2026-12-25 ([V-104 contract](plans/viz-v104-copy-as-contract.md)), and as CSS, one rule per layer with a comment for what CSS cannot say, from the same menus and the command search since 2026-12-29 ([V-160 contract](plans/viz-v160-copy-as-css-contract.md)); a layer can hold its own export settings in the document, up to 16 of a format, a scale and a file name suffix, since 2026-12-30 ([V-165 contract](plans/viz-v165-export-settings-contract.md)): the studio's Export section shows and edits those of the selected layers, and one button writes a file for each, several in one ZIP file; with nothing selected, another button does so for every layer of the page that has settings. SVG import is supported since 2026-11-12 (requested by the user): SVG markup pasted on the canvas, SVG files pasted, dropped on the canvas or chosen in an Import section become editable paths, rectangles, ellipses, groups, mask groups and text ([V-33 SVG import contract](plans/viz-v33-svg-import-contract.md)); raster content, patterns, masks, filters and markers in an SVG are dropped and reported.

Future considerations (recorded 2026-11-04 at the user's request; no work is scheduled). Today's extension surface ([host API guide](host-api.md#extensions)) covers path-shaped custom node types that use the node's own fill and stroke, commands, tools, key bindings and UI panels; import or export (deferred above) could later be built as extension commands on the public commands and queries. These need engine or core changes first, because the scene contract or the extension boundary has no place for them:

- New paint types beyond solid colours, the linear, radial, angular and diamond gradients and images (for example patterns or mesh gradients).
- Effects and filters beyond E41's drop shadow and layer blur and V-35's blend modes.
- Non-path content other than image fills, and any renderer-side extension (custom shaders, direct renderer access).

A plugin contract is planned when the first concrete need for one of these appears. It would cover a renderer-side extension port for registering paints and effects, extension versioning and compatibility rules, and, only if untrusted plugins are wanted, runtime installation and a sandbox, which stay deferred until then.
