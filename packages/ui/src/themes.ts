// V-162 contract (docs/plans/viz-v162-korean-ui-dark-theme-contract.md), section 4: the custom
// properties that name the colours of an editor's interface, with a light and a dark set of values.
// The package sets none of them and ships no stylesheet: a component that has a colour reads
// `var(--vs-<name>, <light colour>)`, so a host that sets nothing sees the light look, and the
// other names are for the host's own rules.

/** The custom properties of a theme (V162-T1). A host sets them on any ancestor. */
export const VS_THEME_TOKENS = Object.freeze([
  '--vs-bg',
  '--vs-canvas-bg',
  '--vs-border',
  '--vs-text',
  '--vs-muted',
  '--vs-hover',
  '--vs-accent',
  '--vs-accent-soft',
  '--vs-danger',
  '--vs-disabled',
  '--vs-border-strong',
  '--vs-edge',
  '--vs-selected',
  '--vs-menu-bg',
  '--vs-menu-text',
  '--vs-menu-muted',
  '--vs-menu-border',
  '--vs-on-accent',
  '--vs-on-danger',
  '--vs-danger-hover',
  '--vs-inverse-bg',
  '--vs-inverse-text',
  '--vs-inverse-hover',
  '--vs-backdrop',
  '--vs-shadow',
  '--vs-ruler-bg',
  '--vs-ruler-shade',
] as const);

/** The name of one custom property of a theme, such as `--vs-bg`. */
export type ThemeToken = (typeof VS_THEME_TOKENS)[number];
/** The names of the themes that `VS_THEMES` holds. */
export type ThemeName = 'light' | 'dark';
/** A CSS colour for every property of a theme. */
export type ThemeValues = Readonly<Record<ThemeToken, string>>;

/**
 * The values of the light and the dark theme. A host applies one by setting the properties on an
 * ancestor of the components, and `color-scheme` there for the browser's own controls.
 */
export const VS_THEMES: Readonly<Record<ThemeName, ThemeValues>> = Object.freeze({
  light: Object.freeze({
    '--vs-bg': '#ffffff',
    '--vs-canvas-bg': '#e8e8e8',
    '--vs-border': '#e2e2e2',
    '--vs-text': '#1e1e1e',
    '--vs-muted': '#737373',
    '--vs-hover': '#f0f0f0',
    '--vs-accent': '#0d99ff',
    '--vs-accent-soft': '#e5f4ff',
    '--vs-danger': '#c4302b',
    '--vs-disabled': '#c4c4c4',
    '--vs-border-strong': '#c4c4c4',
    '--vs-edge': 'rgba(128, 128, 128, 0.6)',
    '--vs-selected': 'rgba(13, 153, 255, 0.12)',
    '--vs-menu-bg': '#1e1e1e',
    '--vs-menu-text': '#ffffff',
    '--vs-menu-muted': '#6b6b6b',
    '--vs-menu-border': '#3a3a3a',
    '--vs-on-accent': '#ffffff',
    '--vs-on-danger': '#ffffff',
    '--vs-danger-hover': '#a32420',
    '--vs-inverse-bg': '#1e1e1e',
    '--vs-inverse-text': '#ffffff',
    '--vs-inverse-hover': '#444444',
    '--vs-backdrop': 'rgba(0, 0, 0, 0.32)',
    '--vs-shadow': 'rgba(0, 0, 0, 0.2)',
    '--vs-ruler-bg': '#f5f5f5',
    '--vs-ruler-shade': 'rgba(13, 153, 255, 0.18)',
  }),
  // Every pair of V162-T4 has its contrast in tests/unit/v162-theme.test.ts. The accent and the
  // danger colour are light, so the text on them is dark.
  dark: Object.freeze({
    '--vs-bg': '#1f1f1f',
    '--vs-canvas-bg': '#121212',
    '--vs-border': '#3d3d3d',
    '--vs-text': '#ececec',
    '--vs-muted': '#a8a8a8',
    '--vs-hover': '#2e2e2e',
    '--vs-accent': '#78c5ff',
    '--vs-accent-soft': '#12344d',
    '--vs-danger': '#ff8f85',
    '--vs-disabled': '#6e6e6e',
    '--vs-border-strong': '#5e5e5e',
    '--vs-edge': 'rgba(160, 160, 160, 0.6)',
    '--vs-selected': 'rgba(120, 197, 255, 0.18)',
    '--vs-menu-bg': '#2b2b2b',
    '--vs-menu-text': '#ffffff',
    '--vs-menu-muted': '#7d7d7d',
    '--vs-menu-border': '#4a4a4a',
    '--vs-on-accent': '#000000',
    '--vs-on-danger': '#1f1f1f',
    '--vs-danger-hover': '#ffada6',
    '--vs-inverse-bg': '#ececec',
    '--vs-inverse-text': '#1e1e1e',
    '--vs-inverse-hover': '#cfcfcf',
    '--vs-backdrop': 'rgba(0, 0, 0, 0.6)',
    '--vs-shadow': 'rgba(0, 0, 0, 0.6)',
    '--vs-ruler-bg': '#262626',
    '--vs-ruler-shade': 'rgba(120, 197, 255, 0.14)',
  }),
});
