/**
 * What a situation is about, drawn: a cup for the café, a map with a route for finding your
 * way, a key and a desk bell for the hotel. Each card and each lesson shows one of these, so
 * the situation can be recognised before a word is read.
 *
 * One drawing per situation, in one hand: the same line width, round ends, the main thing
 * large and in the middle, at most two smaller things beside it. Lines in the class `soft`
 * are drawn fainter (what the main thing stands on or among); `fill` gives a shape a little
 * body; `live` marks the one detail that moves while the card is pointed at (see .scene-pic
 * in styles/app.css). The drawings are 240 by 160 and take the colour of the text around them.
 */
const PICTURES = {
  // A cup on its saucer, steam rising.
  cafe: (
    <>
      <ellipse className="soft" cx="120" cy="128" rx="58" ry="8" />
      <path className="fill" d="M84 70H156V88A36 32 0 0 1 84 88Z" />
      <path d="M84 70H156V88A36 32 0 0 1 84 88Z" />
      <path d="M156 76C178 74 180 102 152 102" />
      <path className="soft" d="M92 80H148" />
      <g className="live steam">
        <path d="M104 56C98 48 110 42 104 32" />
        <path d="M120 54C114 44 126 38 120 26" />
        <path d="M136 56C130 48 142 42 136 32" />
      </g>
    </>
  ),
  // The bell on the front desk, and a room key with its number.
  hotel: (
    <>
      <path className="soft" d="M40 124H200" />
      <path className="fill" d="M62 112A38 38 0 0 1 138 112Z" />
      <path d="M62 112A38 38 0 0 1 138 112Z" />
      <path d="M54 112H146V120H54Z" />
      <path d="M100 74V68M94 66H106" />
      <g className="live ring">
        <path className="soft" d="M150 84C156 78 158 72 158 66M158 92C166 84 170 76 170 66" />
      </g>
      <circle cx="178" cy="46" r="9" />
      <path d="M178 55V92M178 78H188M178 86H185" />
      <path className="soft" d="M171 40L160 28" />
      <rect className="fill" x="140" y="14" width="24" height="16" rx="4" />
      <rect x="140" y="14" width="24" height="16" rx="4" />
      <path className="soft" d="M147 22H157" />
    </>
  ),
  // A folded map, a route across it, and the pin where it ends.
  directions: (
    <>
      <path className="fill" d="M44 52L88 40L148 54L196 42V114L148 126L88 112L44 124Z" />
      <path d="M44 52L88 40L148 54L196 42V114L148 126L88 112L44 124Z" />
      <path className="soft" d="M88 40V112M148 54V126" />
      <circle cx="66" cy="100" r="4.5" />
      <path className="live route" d="M71 98C92 92 96 72 118 78S148 100 164 86" />
      <path className="fill" d="M164 86C152 72 149 64 149 58A15 15 0 0 1 179 58C179 64 176 72 164 86Z" />
      <path d="M164 86C152 72 149 64 149 58A15 15 0 0 1 179 58C179 64 176 72 164 86Z" />
      <circle cx="164" cy="58" r="5" />
    </>
  ),
  // A heart with its beat running through it, and the cross of a surgery.
  doctor: (
    <>
      <path className="fill" d="M104 122C74 102 64 84 64 72A20 20 0 0 1 104 66A20 20 0 0 1 144 72C144 84 134 102 104 122Z" />
      <path d="M104 122C74 102 64 84 64 72A20 20 0 0 1 104 66A20 20 0 0 1 144 72C144 84 134 102 104 122Z" />
      <path className="live beat" d="M36 92H84L92 72L104 110L113 84L119 92H204" />
      <circle className="soft" cx="178" cy="48" r="18" />
      <path d="M178 38V58M168 48H188" />
    </>
  ),
  // A shirt on its hanger, with a price tag.
  shopping: (
    <>
      <path d="M120 60V54C120 48 128 48 128 42A8 8 0 1 0 113 38" />
      <path className="fill" d="M100 60L70 72L48 96L64 110L82 98V134H158V98L176 110L192 96L170 72L140 60Q120 76 100 60Z" />
      <path d="M100 60L70 72L48 96L64 110L82 98V134H158V98L176 110L192 96L170 72L140 60Q120 76 100 60Z" />
      <path className="soft" d="M96 116H144M96 124H128" />
      <g className="live tag">
        <path className="soft" d="M158 104Q172 104 180 114" />
        <path className="fill" d="M176 116L192 110L200 128L184 134Z" />
        <path d="M176 116L192 110L200 128L184 134Z" />
        <circle cx="184" cy="119" r="1.6" />
      </g>
    </>
  ),
  // A bag that has gone missing: its outline, and the question over it.
  help: (
    <>
      <path className="soft" d="M40 132H200" />
      <path d="M100 62V52A8 8 0 0 1 108 44H132A8 8 0 0 1 140 52V62" />
      <rect className="fill" x="72" y="62" width="96" height="66" rx="10" />
      <rect className="live lost" x="72" y="62" width="96" height="66" rx="10" />
      <path className="soft" d="M72 86H168" />
      <path d="M110 86V94H130V86" />
      <path d="M176 44A10 10 0 1 1 191 53C187 55 186 58 186 62" />
      <circle cx="186" cy="71" r="1.8" />
    </>
  ),
  // The first day: a name badge on its lanyard, and the laptop on the desk.
  work: (
    <>
      <path className="soft" d="M36 128H204" />
      <path className="fill" d="M60 62A6 6 0 0 1 66 56H134A6 6 0 0 1 140 62V110H60Z" />
      <path d="M60 62A6 6 0 0 1 66 56H134A6 6 0 0 1 140 62V110H60Z" />
      <path d="M48 110H152L146 122H54Z" />
      <path className="soft" d="M74 72H108M74 82H126M74 92H98" />
      <path className="soft" d="M166 24L178 62M190 24L178 62" />
      <rect className="fill" x="160" y="62" width="36" height="48" rx="6" />
      <rect x="160" y="62" width="36" height="48" rx="6" />
      <circle className="live" cx="178" cy="78" r="6" />
      <path className="soft" d="M168 94H188M171 101H185" />
    </>
  ),
  // Two people meeting, and the first hello between them.
  friends: (
    <>
      <circle cx="80" cy="74" r="15" />
      <path className="fill" d="M50 132A30 30 0 0 1 110 132Z" />
      <path d="M50 132A30 30 0 0 1 110 132" />
      <circle cx="160" cy="74" r="15" />
      <path className="fill" d="M130 132A30 30 0 0 1 190 132Z" />
      <path d="M130 132A30 30 0 0 1 190 132" />
      <g className="live hello">
        <path className="fill" d="M100 22H140A8 8 0 0 1 148 30V42A8 8 0 0 1 140 50H128L120 59L112 50H100A8 8 0 0 1 92 42V30A8 8 0 0 1 100 22Z" />
        <path d="M100 22H140A8 8 0 0 1 148 30V42A8 8 0 0 1 140 50H128L120 59L112 50H100A8 8 0 0 1 92 42V30A8 8 0 0 1 100 22Z" />
        <path className="soft" d="M108 36H108.5M120 36H120.5M132 36H132.5" />
      </g>
    </>
  ),
  // The interview: your CV on the table, and the question that comes across it.
  interview: (
    <>
      <path className="soft" d="M36 132H204" />
      <rect className="fill" x="56" y="34" width="72" height="92" rx="7" />
      <rect x="56" y="34" width="72" height="92" rx="7" />
      <circle cx="78" cy="58" r="9" />
      <path className="soft" d="M96 54H116M96 63H110M68 82H116M68 92H116M68 102H102" />
      <g className="live hello">
        <path className="fill" d="M150 44H192A8 8 0 0 1 200 52V78A8 8 0 0 1 192 86H170L158 98V86H150A8 8 0 0 1 142 78V52A8 8 0 0 1 150 44Z" />
        <path d="M150 44H192A8 8 0 0 1 200 52V78A8 8 0 0 1 192 86H170L158 98V86H150A8 8 0 0 1 142 78V52A8 8 0 0 1 150 44Z" />
        <path d="M164 60A7 7 0 1 1 174 67C171 68 171 70 171 72" />
        <circle cx="171" cy="78" r="1.6" />
      </g>
    </>
  ),
  // Presenting: a screen on its stand with the numbers going up, and the idea itself.
  pitch: (
    <>
      <rect className="fill" x="48" y="36" width="116" height="74" rx="6" />
      <rect x="48" y="36" width="116" height="74" rx="6" />
      <path d="M106 110V128M84 130H128" />
      <path className="soft" d="M66 96V84M84 96V74M102 96V66M120 96V58" />
      <path className="live route" d="M62 78L84 66L102 60L144 46" />
      <path d="M134 44L146 45L143 57" />
      <path className="fill" d="M190 48A13 13 0 1 0 178 66V72H196V66A13 13 0 0 0 190 48Z" />
      <path d="M178 66A13 13 0 1 1 196 66V72H178Z" />
      <path className="soft" d="M181 78H193M183 84H191" />
    </>
  ),
  // A situation of your own, written for you: a page of dialogue, and the spark that wrote it.
  custom: (
    <>
      <path className="fill" d="M62 44H150A10 10 0 0 1 160 54V96A10 10 0 0 1 150 106H104L84 124V106H62A10 10 0 0 1 52 96V54A10 10 0 0 1 62 44Z" />
      <path d="M62 44H150A10 10 0 0 1 160 54V96A10 10 0 0 1 150 106H104L84 124V106H62A10 10 0 0 1 52 96V54A10 10 0 0 1 62 44Z" />
      <path className="soft" d="M70 64H140M70 76H128M70 88H112" />
      <path className="live spark" d="M184 30C186 44 190 48 204 50C190 52 186 56 184 70C182 56 178 52 164 50C178 48 182 44 184 30Z" />
      <path className="soft" d="M176 92C177 98 179 100 185 101C179 102 177 104 176 110C175 104 173 102 167 101C173 100 175 98 176 92Z" />
    </>
  ),

  /* The four first lessons of a beginner (views/Foundation.jsx). */

  // Sounds and letters: a sound from a speaker, and a letter traced with a pencil.
  sounds: (
    <>
      <path className="fill" d="M36 70H48L62 58V102L48 90H36Z" />
      <path d="M36 70H48L62 58V102L48 90H36Z" />
      <g className="live ring">
        <path className="soft" d="M72 68C78 74 78 86 72 92M82 58C92 70 92 90 82 102" />
      </g>
      <path className="live route" d="M104 126L132 44L160 126M114 98H150" />
      <g transform="translate(164 120) rotate(-58)">
        <path className="fill" d="M0 0L13 -6H58V6H13Z" />
        <path d="M0 0L13 -6H58V6H13Z" />
        <path className="soft" d="M13 -6V6M50 -6V6" />
      </g>
    </>
  ),
  // First words: one word said, and a yes that comes back.
  words: (
    <>
      <path className="fill" d="M50 26H126A10 10 0 0 1 136 36V68A10 10 0 0 1 126 78H78L60 94V78H50A10 10 0 0 1 40 68V36A10 10 0 0 1 50 26Z" />
      <path d="M50 26H126A10 10 0 0 1 136 36V68A10 10 0 0 1 126 78H78L60 94V78H50A10 10 0 0 1 40 68V36A10 10 0 0 1 50 26Z" />
      <path d="M58 52H118" />
      <g className="live hello">
        <path className="fill" d="M132 90H190A10 10 0 0 1 200 100V118A10 10 0 0 1 190 128H184V142L168 128H132A10 10 0 0 1 122 118V100A10 10 0 0 1 132 90Z" />
        <path d="M132 90H190A10 10 0 0 1 200 100V118A10 10 0 0 1 190 128H184V142L168 128H132A10 10 0 0 1 122 118V100A10 10 0 0 1 132 90Z" />
        <path d="M148 109L157 118L175 100" />
      </g>
    </>
  ),
  // Word by word: two tiles in their places, the third coming down into its own.
  sentences: (
    <>
      <path className="soft" d="M32 124H200" />
      <circle cx="208" cy="124" r="1.8" />
      <rect className="fill" x="32" y="74" width="54" height="34" rx="7" />
      <rect x="32" y="74" width="54" height="34" rx="7" />
      <path className="soft" d="M44 91H74" />
      <rect className="fill" x="94" y="74" width="54" height="34" rx="7" />
      <rect x="94" y="74" width="54" height="34" rx="7" />
      <path className="soft" d="M106 91H136" />
      <rect className="soft slot" x="156" y="74" width="54" height="34" rx="7" />
      <g className="live tag">
        <rect className="fill" x="152" y="32" width="54" height="34" rx="7" transform="rotate(-8 179 49)" />
        <rect x="152" y="32" width="54" height="34" rx="7" transform="rotate(-8 179 49)" />
        <path className="soft" d="M164 51L194 47" />
      </g>
    </>
  ),
  // A short paragraph: three sentences on a page, read out into a microphone.
  paragraphs: (
    <>
      <rect className="fill" x="44" y="26" width="92" height="108" rx="8" />
      <rect x="44" y="26" width="92" height="108" rx="8" />
      <path className="soft" d="M58 48H122M58 58H104M58 76H122M58 86H114M58 104H122M58 114H96" />
      <rect className="fill" x="164" y="44" width="22" height="44" rx="11" />
      <rect x="164" y="44" width="22" height="44" rx="11" />
      <path d="M154 78A21 21 0 0 0 196 78M175 99V114M162 114H188" />
      <g className="live ring">
        <path className="soft" d="M202 52C208 60 208 72 202 80" />
      </g>
    </>
  ),
};

/** The drawing for a situation or a first lesson; nothing for an id that has none (the globe card: its picture is the globe). */
export default function ScenePicture({ id }) {
  const picture = PICTURES[id];
  if (!picture) return null;
  return (
    <svg className="scene-pic" viewBox="0 0 240 160" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {picture}
    </svg>
  );
}
