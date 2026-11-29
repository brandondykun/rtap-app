/** Geometry shared by scripts/build-map-images.ts and the runtime image registry. */

/** Self icon canvas at @1x, in px (generated at @1x/@2x/@3x). The icon points north; the layer rotates it. */
export const SELF_ICON_SIZE = 64;

/**
 * A teammate (live locations): the friendly dismounted infantry symbol (MIL-STD-2525D, symbol set 27, infantry), drawn
 * smaller than unit symbols. Its direction marker is a separate image on a canvas of the same size, so both center on
 * the position and only the marker turns.
 */
export const TEAMMATE_SIDC = '10032700001101010000';
/** Teammate canvas at @1x, in px (generated at @1x/@2x/@3x): room for the marker circling the symbol. */
export const TEAMMATE_ICON_SIZE = 40;
/** milsymbol size for the teammate symbol (unit symbols are 30, shown at 0.8): about 19 pt tall, frame included. */
export const TEAMMATE_SYMBOL_SIZE = 16;
/** Frame and infantry-cross width in milsymbol units (100 = symbol size), so the lines come out about 1.4 pt like units'. */
export const TEAMMATE_STROKE_WIDTH = 9;
/** The direction marker: a small triangle whose base clears the symbol's farthest corner. */
export const TEAMMATE_MARKER = { baseRadius: 12, tipRadius: 17, halfWidth: 3.75 } as const;

/** Draft selection ring canvas at @1x, in px (generated at @1x/@2x/@3x). */
export const DRAFT_RING_SIZE = 72;
export const DRAFT_RING_RADIUS = 24;

/**
 * Label chip: one image drawn at 3× pixel density and shipped as a single `@3x` file, so iOS gives it scale 3 whether it
 * comes from Metro (dev builds) or from the app bundle (release builds). Not a `scale` option: release builds load bundled
 * images with UIImage imageNamed, which takes the scale from the file name and ignores the one asked for, so the chip came
 * out 3× too big there. Without `scale`, rnmapbox hands the options below to Mapbox as they are, so they are in image pixels.
 */
export const LABEL_CHIP_SPEC = { sizePx: 72, radiusPx: 9, insetPx: 9, scale: 3 } as const;

const { sizePx, insetPx, scale } = LABEL_CHIP_SPEC;
const inner: [number, number] = [insetPx, sizePx - insetPx];

export const LABEL_CHIP_IMAGE_OPTIONS: {
  stretchX: [number, number][];
  stretchY: [number, number][];
  content: [number, number, number, number];
} = {
  stretchX: [inner],
  stretchY: [inner],
  content: [insetPx, insetPx, sizePx - insetPx, sizePx - insetPx],
};

/** The chip's content inset on screen, in points: the room it keeps around the text before any fit padding. */
export const LABEL_CHIP_CONTENT_INSET_PT = insetPx / scale;
