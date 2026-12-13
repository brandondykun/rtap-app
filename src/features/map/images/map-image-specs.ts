/** Geometry shared by scripts/build-map-images.ts and the runtime image registry. */

/** Self icon canvas at @1x, in px (generated at @1x/@2x/@3x). The icon points north; the layer rotates it. */
export const SELF_ICON_SIZE = 64;

/** Your own position disc (the self icons): its radius and white ring width, in px at @1x. */
export const SELF_DISC = { radius: 11, ring: 2 } as const;
/** Your own view cone's length, in px at @1x. */
export const SELF_CONE_RADIUS = 30;

/**
 * A teammate (live locations) is your own icon at this size, without the arrow in the disc: the plain disc, and the
 * view cone as a separate image on a canvas of the same size, so both center on the position and only the cone turns.
 */
export const TEAMMATE_ICON_SCALE = 0.8;
/** Teammate canvas at @1x, in px (generated at @1x/@2x/@3x): room for the cone turning around the disc. */
export const TEAMMATE_ICON_SIZE = 52;

/**
 * A teammate drawn as their role symbol (a dismounted individual frame, about 26 pt tall at symbol scale 1) gets a longer
 * cone than the disc's, so it shows past the frame: its length in px at @1x. Tune on a device.
 */
export const TEAMMATE_ROLE_CONE_RADIUS = 36;
/** Its canvas at @1x, in px: room for the cone turning all the way round its centre. */
export const TEAMMATE_ROLE_CONE_SIZE = 2 * TEAMMATE_ROLE_CONE_RADIUS + 4;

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
