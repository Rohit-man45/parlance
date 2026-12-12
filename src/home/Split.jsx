/**
 * Splits text into words and letters, so headlines can appear letter by letter
 * and paragraphs can light up as the page scrolls.
 *
 *   <Split text="Learn *Spanish*\nby *speaking* it." />
 *
 * *Asterisks* mark words drawn in the emphasis style. A line break in the text
 * starts a new line. Each piece gets two CSS variables: --i (its position)
 * and --r (a fixed pseudo-random number from 0 to 1, for staggered delays).
 * Screen readers are given the plain sentence instead of the pieces.
 *
 * Scripts need different handling:
 *   - Latin letters and Japanese characters are separate pieces.
 *   - Devanagari letters join into syllables, so a Hindi word stays one piece.
 *   - Japanese has no spaces, so a line may break after any character, but
 *     never just before closing punctuation or a small kana.
 */

/** The same "random" number for the same position every time, so renders match. */
const scatter = (i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;

const JOINED = /[\u0900-\u097F]/; // Devanagari
const CJK = /[\u3000-\u30FF\u3400-\u9FFF\uFF00-\uFFEF]/; // kana, kanji, full-width punctuation
const STAYS_WITH_PREVIOUS = /[、。，．！？」』）〕・ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]/;
const STAYS_WITH_NEXT = /[「『（〔]/;

/** Where a "word" may wrap: Japanese text becomes one short chunk per character. */
function chunks(word) {
  if (!CJK.test(word)) return [word];
  const out = [];
  for (const ch of word) {
    const previous = out.at(-1);
    const last = previous?.at(-1);
    const glued = previous && (STAYS_WITH_PREVIOUS.test(ch) || STAYS_WITH_NEXT.test(last) || (!CJK.test(ch) && !CJK.test(last)));
    if (glued) out[out.length - 1] = previous + ch;
    else out.push(ch);
  }
  return out;
}

/** The pieces that animate on their own. */
const pieces = (chunk) => (JOINED.test(chunk) ? [chunk] : Array.from(chunk));

function parseLines(text, start) {
  let next = start;
  return text.split('\n').map((line) => {
    const runs = line.split(/(\*[^*]+\*)/).filter(Boolean);
    return runs.flatMap((run) => {
      const emphasis = run.length > 2 && run.startsWith('*');
      return (emphasis ? run.slice(1, -1) : run)
        .split(/(\s+)/)
        .filter(Boolean)
        .flatMap((word) => {
          if (/^\s+$/.test(word)) return [{ space: true }];
          return chunks(word).map((chunk) => ({
            space: false,
            emphasis,
            letters: pieces(chunk).map((ch) => {
              const i = next++;
              return { ch, i, r: scatter(i).toFixed(3) };
            }),
          }));
        });
    });
  });
}

export default function Split({ text, start = 0 }) {
  const plain = text.replace(/\*/g, '');
  const lines = parseLines(text, start);

  return (
    <>
      <span className="sr-only">{plain}</span>
      <span aria-hidden="true">
        {lines.map((words, l) => (
          <span className="split-line" key={l}>
            {words.map((token, w) =>
              token.space ? (
                ' '
              ) : (
                <span className={token.emphasis ? 'split-word serif' : 'split-word'} key={w}>
                  {token.letters.map((letter) => (
                    <span className="ch" style={{ '--i': letter.i, '--r': letter.r }} key={letter.i}>
                      {letter.ch}
                    </span>
                  ))}
                </span>
              ),
            )}
          </span>
        ))}
      </span>
    </>
  );
}
