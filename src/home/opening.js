/**
 * Whether the home page starts with its opening sequence (the counter, the planet waking up).
 *
 * It plays once per visit, and never for a visitor who has asked their system for less motion:
 * for them the page starts as it does on coming back to it, revealed and at rest.
 *
 * It lives in its own module because two places have to agree on the answer before anything
 * is painted: the page (does it mount the loader?) and the frame around it (does it start hidden?).
 */

let played = false;

const prefersStill = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export const opensWithLoader = () => !played && !prefersStill();

/** The opening has run (or was skipped with Escape): do not replay it on coming back to the page. */
export const markOpeningPlayed = () => {
  played = true;
};
