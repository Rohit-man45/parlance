/**
 * The home page is drawn on a canvas 1920 units wide that scales with the
 * window. Narrow windows use a canvas 390 units wide instead, which stops
 * growing at one pixel per unit so a small tablet does not get a blown-up
 * phone layout.
 *
 * styles/base.css states the same rule as --u and --R. Both must agree, so
 * that the WebGL sphere (placed from here) sits exactly inside the circles
 * drawn in CSS.
 */

/** The widest window that gets the narrow layout. The media queries in styles/ use the same number. */
export const NARROW = 640;

/** One canvas unit, in pixels. */
export const unit = (width) => (width <= NARROW ? Math.min(width / 390, 1) : width / 1920);

/** The radius of the sphere at rest in the hero (--R in base.css). */
export const restRadius = (width) => unit(width) * (width <= NARROW ? 195 : 412);
