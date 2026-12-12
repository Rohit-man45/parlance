import { extractJSON } from '../../../server/llm.js';
import { untag } from '../../../server/prompts.js';
import { plain } from '../../../server/tutor.js';

/**
 * Extracting JSON from messy model output (prose, code fences, preamble) and stripping prompt
 * delimiter tags / markdown in untag() and plain(): embedded JSON round-trips cleanly, nested
 * delimiter tag smuggling is completely removed, plain() is idempotent, and truncated garbage
 * throws a plain SyntaxError/Error rather than hanging.
 */
export default {
  id: 44,
  kind: 'logic',
  name: 'extractJSON recovers embedded JSON from prose/fences, and untag/plain strip smuggling idempotently',
  async run({ rng, check, equal, note }) {
    // 1) Random JSON objects embedded in prose or fenced blocks round-trip through extractJSON.
    for (let i = 0; i < 200; i += 1) {
      const obj = {
        a: rng.word(2, 8),
        b: rng.int(-100, 100),
        c: rng.bool(),
        d: [rng.word(1, 5), rng.word(1, 5)],
        nested: { x: `value with {braces} and "quotes" ${rng.word()}` },
      };
      const serialized = JSON.stringify(obj);
      const wrap = rng.pick([
        serialized,
        `Sure! Here is the JSON:\n\`\`\`json\n${serialized}\n\`\`\`\nHope that helps.`,
        `\`\`\`\n${serialized}\n\`\`\``,
        `Answer: ${serialized} (end)`,
      ]);
      equal(extractJSON(wrap), obj, `extractJSON failed to recover wrapped JSON #${i}`);
    }

    // 2) Garbage / truncated JSON throws cleanly.
    for (let i = 0; i < 80; i += 1) {
      const raw = rng.pick(['', 'no braces here', '{"unclosed": 1', '{"a": [1, 2', '}{', rng.text(40, 0.3).replace(/[{}]/g, '')]);
      let threw = false;
      try {
        extractJSON(raw);
      } catch {
        threw = true;
      }
      check(threw, `extractJSON accepted invalid text: ${JSON.stringify(raw)}`);
    }

    // 3) untag() & plain() strip delimiter tags (including nested smuggling) and markdown idempotently.
    const tags = ['learner', 'situation', 'question', 'phrase', 'meaning', 'say', 'said', 'corrected', 'course_notes'];
    for (let i = 0; i < 250; i += 1) {
      const t = rng.pick(tags);
      const mid = Math.max(1, Math.floor(t.length / 2));
      const smuggled = `<${t.slice(0, mid)}<${t}>${t.slice(mid)}>hello</${t.slice(0, mid)}</${t}>${t.slice(mid)}> **bold** \`code\` ${rng.text(25, 0.25)}`;
      const u = untag(smuggled);
      equal(untag(u), u, 'untag not idempotent');
      check(!new RegExp(`<\\s*/?\\s*${t}\\b`, 'i').test(u), `smuggled tag <${t}> survived untag: ${u}`);
      const p = plain(smuggled);
      equal(plain(p), p, 'plain not idempotent');
      check(!p.includes('`') && !/\*\*.+?\*\*/s.test(p), `markdown survived plain: ${p}`);
    }
    note('200 wrapped JSON recoveries, 80 invalid rejections, 250 smuggled-tag & plain() checks passed');
  },
};
