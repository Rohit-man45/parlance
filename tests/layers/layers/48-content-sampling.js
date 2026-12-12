import { FOUNDATIONS, forLearner, foundationFor, LANGUAGES, LEVELS, lineIn, SCENARIOS, SPOKEN } from '../../../shared/index.js';

const DEVANAGARI = /[\u0900-\u097f]/;

/**
 * Random sampling of course content assembly (forLearner, foundationFor, lineIn) across all
 * language pairs, Hinglish speakers, levels, and random custom AI-written scenarios: non-empty
 * texts and meanings, unique line ids, Latin meanings for hi-Latn, and zero undefined fields.
 */
export default {
  id: 48,
  kind: 'logic',
  name: 'forLearner and foundationFor produce complete unique items for random pairs, Hinglish and custom scenes',
  async run({ rng, check, equal, note }) {
    let checked = 0;
    for (let i = 0; i < 120; i += 1) {
      const speaks = rng.pick(SPOKEN).code;
      const learns = rng.pick(LANGUAGES.filter((l) => l.code !== speaks.split('-')[0])).code;
      const level = rng.pick(LEVELS).id;

      const sc = forLearner(rng.pick(SCENARIOS), { speaks, learns, level });
      const ids = new Set();
      for (const line of sc.lines) {
        check(typeof line.text === 'string' && line.text.trim().length > 0, 'empty scenario line text');
        check(typeof line.meaning === 'string' && line.meaning.trim().length > 0, 'empty scenario line meaning');
        check(typeof line.roman === 'string', 'non-string roman');
        check(!ids.has(line.id), `duplicate line id ${line.id}`);
        ids.add(line.id);
        if (speaks === 'hi-Latn') check(!DEVANAGARI.test(line.meaning), `hi-Latn meaning contained Devanagari: ${line.meaning}`);
        if (learns === 'hi' || learns === 'ja') check(line.roman.length > 0, `${learns} scenario line missing romanization`);
      }

      // Foundation sampling
      const f = rng.pick(FOUNDATIONS);
      const pack = foundationFor(f.id, { speaks, learns, level });
      check(pack && Array.isArray(pack.items) && pack.items.length > 0, `foundation ${f.id} empty`);
      for (const item of pack.items) {
        check(item.id !== undefined, `foundation ${f.id} item missing id`);
        if (item.meaning && speaks === 'hi-Latn') check(!DEVANAGARI.test(item.meaning), `hi-Latn foundation meaning had Devanagari`);
      }

      // Custom scenario path of forLearner
      const customLines = Array.from({ length: rng.int(4, 10) }, (_, idx) => ({
        who: idx % 2 === 0 ? 'them' : 'you',
        text: `Line ${idx} ${rng.word()}`,
        meaning: `Meaning ${idx}`,
      }));
      const custom = forLearner({ id: 'custom', custom: true, title: 'Custom', role: 'R', goal: 'G', lines: customLines }, { speaks, learns, level });
      equal(custom.lines.length, customLines.length, 'custom lines count mismatch');
      custom.lines.forEach((l, idx) => {
        equal(l.id, `custom:${idx}`, 'custom line id mismatch');
        equal(l.roman, '', 'custom line default roman missing');
        equal(l.tip, null, 'custom line default tip missing');
      });

      // lineIn direct check
      const rawLine = rng.pick(rng.pick(SCENARIOS).lines);
      const li = lineIn(rawLine, learns);
      check(typeof li.text === 'string' && li.text.length > 0, 'lineIn empty');
      checked += 1;
    }
    note(`${checked} random learner x scenario x foundation x custom packs verified`);
  },
};
