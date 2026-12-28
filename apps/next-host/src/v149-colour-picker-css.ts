// V-149 (docs/plans/viz-v149-colour-picker-contract.md), P7: the look of the UI package's colour
// picker, in the studio and in the M8 layout, which has none of the studio's variables.

export const COLOUR_PICKER_CSS = `
.vs-colour-dialog {
  padding: 10px;
  background: var(--vs-bg, #ffffff);
  color: var(--vs-text, #1e1e1e);
  border: 1px solid var(--vs-border, #e2e2e2);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  font-size: 12px;
}
.vs-colour-dialog:focus-visible { outline: none; }
.vs-colour-area { border-radius: 4px; cursor: crosshair; }
.vs-colour-hue, .vs-colour-alpha { margin-top: 12px; border-radius: 6px; }
.vs-colour-area:focus-visible, .vs-colour-hue:focus-visible, .vs-colour-alpha:focus-visible {
  outline: 2px solid var(--vs-accent, #0d99ff);
  outline-offset: 2px;
}
.vs-colour-thumb { border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5); }
.vs-colour-fields { gap: 6px; margin-top: 12px; }
.vs-colour-fields > div { gap: 6px; }
.vs-colour-fields button { width: 24px; height: 24px; padding: 0; display: grid; place-items: center; }
.vs-colour-fields label > span { font-size: 11px; opacity: 0.7; }
.vs-colour-list { gap: 4px; margin-top: 12px; padding: 2px; }
.vs-colour-list .vs-colour-swatch { border: 1px solid rgba(128, 128, 128, 0.6); border-radius: 3px; }
.vs-colour-list .vs-colour-swatch[aria-pressed='true'] { outline: 2px solid var(--vs-accent, #0d99ff); }
.vs-colour-list .vs-colour-swatch:focus-visible { outline: 2px solid var(--vs-text, #1e1e1e); outline-offset: 1px; }
`;
