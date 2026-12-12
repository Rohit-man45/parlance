import { WORLD_LANGUAGES } from '../../shared/world.js';
import { figure } from '../i18n/index.js';

/**
 * Where a language is spoken, in a few words of the interface language: "21 countries" for most,
 * and a phrase of its own for the two that are not counted in countries (Hindi, Japanese).
 * `t` is the translator from useT(), `speaks` the language the number is written in.
 */
export function reachOf(t, code, speaks = 'en') {
  const count = WORLD_LANGUAGES[code]?.countries;
  return count ? t('world.countries', { n: figure(speaks, count) }) : t(`world.reach.${code}`);
}
