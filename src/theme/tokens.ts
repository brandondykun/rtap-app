/**
 * Single source of truth for color. Palette entries are Tailwind CSS v3 colors, copied by
 * hand; only this folder may reference them. Everything else uses semantic tokens.
 */
export const palette = {
  'stone-50': '#fafaf9',
  'stone-300': '#d6d3d1',
  'stone-400': '#a8a29e',
  'stone-500': '#78716c',
  'stone-700': '#44403c',
  'stone-800': '#292524',
  'stone-900': '#1c1917',
  'stone-950': '#0c0a09',
  'neutral-950': '#0a0a0a',
  'amber-500': '#f59e0b',
  'amber-800': '#92400e',
  'amber-950': '#451a03',
  'orange-600': '#ea580c',
  'orange-950': '#431407',
  'green-300': '#86efac',
  'green-400': '#4ade80',
  'green-950': '#052e16',
  'red-50': '#fef2f2',
  'red-200': '#fecaca',
  'red-300': '#fca5a5',
  'red-400': '#f87171',
  'red-500': '#ef4444',
  'red-900': '#7f1d1d',
  'red-950': '#450a0a',
  'yellow-400': '#facc15',
  'fuchsia-500': '#d946ef',
  'sky-50': '#f0f9ff',
  'sky-300': '#7dd3fc',
  'sky-400': '#38bdf8',
  'sky-500': '#0ea5e9',
  'sky-950': '#082f49',
  'yellow-300': '#fde047',
} as const;

export type PaletteName = keyof typeof palette;
/**
 * A palette color; or one at an alpha, see-through (whatever is behind shows); or one at an alpha laid `over` another,
 * worked out to the solid color that gives, so it looks the same on any background.
 */
type TokenValue = PaletteName | { color: PaletteName; alpha: number } | { color: PaletteName; alpha: number; over: PaletteName };

const dark = {
  surface: 'stone-900',
  'surface-chrome': { color: 'neutral-950', alpha: 0.9 },
  /** See-through backing for everything floating over the map, so it shows through. Its alpha follows the Panel background setting (themeColors). */
  'surface-glass': { color: 'neutral-950', alpha: 0.35 },
  'surface-input': 'neutral-950',
  'surface-raised': 'stone-800',
  /** Cards set into a panel (the main menu's mission card and links): a step darker than the panel. */
  'surface-sunken': 'stone-950',
  border: 'stone-700',
  /** Faint lines inside a panel (the drawer's notch edge, the header's scroll divider): a step off the surface. */
  'border-subtle': 'stone-800',
  /** Separator lines on the see-through panels (the CTR/ME dock, the toolbar): faint white. Its alpha follows the Panel background setting (themeColors). */
  divider: { color: 'stone-50', alpha: 0.35 },
  /** The toolbar separator while tools are scrolled out of sight behind it. */
  'divider-lit': { color: 'stone-50', alpha: 0.7 },
  text: 'stone-50',
  /** Running text under a title (the About page's explanations): a step softer than `text`, so the titles above it lead. */
  'text-body': 'stone-300',
  'text-muted': 'stone-400',
  accent: 'amber-500',
  'accent-subtle': 'amber-950',
  /** A faint amber tint over a dark card (the last-opened mission). */
  'accent-wash': { color: 'amber-500', alpha: 0.1 },
  /**
   * What is picked or on (a switch's highlight, a selected pill or Plans card, a toggled button), with an accent border:
   * accent-wash as it looks over `surface`, made solid, so it reads the same over the backdrop, a panel or the map.
   */
  'accent-selected': { color: 'amber-500', alpha: 0.1, over: 'stone-900' },
  /**
   * A tag on accent-selected (LAST OPENED, the picked account's avatar): accent-tag laid over it, made solid. 18% amber
   * over 10% comes to 26% over the surface.
   */
  'accent-selected-tag': { color: 'amber-500', alpha: 0.26, over: 'stone-900' },
  /** See-through amber a step stronger than accent-wash: Team's amber tags, the scan line, the account picker's open ring. */
  'accent-tag': { color: 'amber-500', alpha: 0.18 },
  /** The quick-plot card's header strip: accent-subtle a shade darker, laid over surface-input (no darker amber in the palette). */
  'accent-header': { color: 'amber-950', alpha: 0.7 },
  /** The line under accent-header: a darker amber than accent, so it divides without glaring. */
  'accent-header-line': 'amber-800',
  'on-accent': 'neutral-950',
  success: 'green-400',
  /** Fill behind a success state (Activity's Synced badge), as accent-subtle is to accent. */
  'success-subtle': 'green-950',
  danger: 'red-500',
  /** Fill behind a destructive action (Delete), as accent-subtle is to accent. */
  'danger-subtle': 'red-950',
  /** Text on danger-subtle (an error toast): very light red. */
  'on-danger-subtle': 'red-50',
  /** A card that warns (Delete account's timeline): a faint red wash and a dim red edge over the dark screen. */
  'danger-card': { color: 'red-950', alpha: 0.35 },
  'danger-card-border': { color: 'red-500', alpha: 0.35 },
  /** A row to fix (Activity's Needs fixing): danger-card, dulled, as it sits in a list of them. */
  'fixing-card': { color: 'red-950', alpha: 0.2 },
  'fixing-card-border': { color: 'red-500', alpha: 0.25 },
  /** A small red count or mark (Needs fixing's count, a row to fix's "!"): dark red, softer than danger, with light red on it. */
  'danger-badge': 'red-900',
  'on-danger-badge': 'red-200',
  /**
   * The info toast: deep sky blue edged in bright sky, its icon on a faint sky tile, its countdown sky over a dim track.
   * The error toast is danger-subtle edged in danger, its title on-danger-subtle, with the red counterparts below.
   */
  'toast-info': 'sky-950',
  'toast-info-border': 'sky-500',
  'toast-info-text': 'sky-50',
  'toast-info-icon': 'sky-300',
  'toast-info-tile': { color: 'sky-300', alpha: 0.2 },
  'toast-info-track': { color: 'sky-300', alpha: 0.25 },
  'toast-error-detail': 'red-200',
  'toast-error-icon': 'red-300',
  'toast-error-bar': 'red-400',
  'toast-error-tile': { color: 'red-400', alpha: 0.2 },
  'toast-error-track': { color: 'red-400', alpha: 0.25 },
  /**
   * Value colors: each kind of value has one color everywhere it shows (readouts, cards, forms, the map), so it can be
   * told apart at a glance. Grids are `friendly` for you and friendly units, `text` otherwise. See AGENTS.md, Value colors.
   */
  'value-distance': 'amber-500',
  /** Directions and altitudes read plain white (altitudes are always prefaced ALT), like the grids that are not friendly. */
  'value-bearing': 'stone-50',
  'value-altitude': 'stone-50',
  /** How good a fix is (GPS ±): quieter than the values themselves. */
  'value-accuracy': 'stone-400',
  /** Average mode's state color on the ME row (triangle, ME tag, AVG). Reserved for it: a state, never a value. */
  averaged: 'orange-600',
  /** Behind Average mode's status line on the grid display, as accent-subtle is to accent. */
  'averaged-subtle': 'orange-950',
  friendly: 'sky-300',
  hostile: 'red-400',
  neutral: 'green-300',
  unknown: 'yellow-300',
  self: 'sky-400',
  /** New in Activity (someone else's change not seen yet): its rows' dots and the toolbar's. Not a value color. */
  unseen: 'sky-400',
  'map-label-bg': { color: 'neutral-950', alpha: 0.85 },
  'map-label-text': 'stone-50',
  /** Halo around control-measure point symbols (build-time only); their lines use `friendly`. */
  'point-symbol-halo': 'neutral-950',
  /** QR codes (My code, a mission's code): dark modules on a light ground with its quiet zone, as cameras read best. */
  'qr-module': 'neutral-950',
  'qr-background': 'stone-50',
} as const satisfies Record<string, TokenValue>;

export type SemanticToken = keyof typeof dark;
export const themes = { dark } as const satisfies Record<string, Record<SemanticToken, TokenValue>>;
export type ThemeName = keyof typeof themes;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function resolve(value: TokenValue): string {
  if (typeof value === 'string') return palette[value];
  const [r, g, b] = channels(palette[value.color]);
  if (!('over' in value)) return `rgba(${r}, ${g}, ${b}, ${value.alpha})`;
  const under = channels(palette[value.over]);
  const mixed = [r, g, b].map((c, i) => Math.round(c * value.alpha + under[i] * (1 - value.alpha)));
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** `glassAlpha` and `dividerAlpha` replace the theme's alphas for `surface-glass` and `divider` (the Panel background setting). */
export function themeColors(name: ThemeName, glassAlpha?: number, dividerAlpha?: number): Record<SemanticToken, string> {
  const theme: Record<SemanticToken, TokenValue> = { ...themes[name] };
  const glass = themes[name]['surface-glass'];
  if (glassAlpha !== undefined) theme['surface-glass'] = { color: glass.color, alpha: glassAlpha };
  if (dividerAlpha !== undefined) theme.divider = { color: themes[name].divider.color, alpha: dividerAlpha };
  return Object.fromEntries(
    Object.entries(theme).map(([token, value]) => [token, resolve(value)]),
  ) as Record<SemanticToken, string>;
}

export function cssVars(name: ThemeName, glassAlpha?: number, dividerAlpha?: number): Record<string, string> {
  return Object.fromEntries(Object.entries(themeColors(name, glassAlpha, dividerAlpha)).map(([token, color]) => [`--${token}`, color]));
}

/** Shades for the MGRS grid (the Grid color setting), lightest first. */
/** The grays, then bright colors for ground where no gray stands out (sand, concrete, snow). */
export type GridShade = 'white' | 'light-gray' | 'gray' | 'dark-gray' | 'black' | 'yellow' | 'magenta';
export const GRID_SHADES: readonly GridShade[] = ['white', 'light-gray', 'gray', 'dark-gray', 'black', 'yellow', 'magenta'];

/** Each shade's line and label color, and the outline around both: dark under light shades, light under dark ones. */
const gridShades: Record<GridShade, { line: PaletteName; halo: PaletteName }> = {
  white: { line: 'stone-50', halo: 'neutral-950' },
  'light-gray': { line: 'stone-300', halo: 'neutral-950' },
  gray: { line: 'stone-500', halo: 'neutral-950' },
  'dark-gray': { line: 'stone-700', halo: 'stone-50' },
  black: { line: 'neutral-950', halo: 'stone-50' },
  yellow: { line: 'yellow-400', halo: 'neutral-950' },
  magenta: { line: 'fuchsia-500', halo: 'neutral-950' },
};

export function gridShadeColors(shade: GridShade): { line: string; halo: string } {
  const { line, halo } = gridShades[shade];
  return { line: palette[line], halo: palette[halo] };
}

/** Raw colors for Mapbox layer styles and build scripts; identical to the UI colors. */
export function mapColors(name: ThemeName): Record<SemanticToken, string> {
  return themeColors(name);
}
