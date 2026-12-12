import { emphasisParts } from '../lib/emphasis.js';

/** Text with *emphasis*: "Learn *Spanish*" draws Spanish in the emphasis style (see `em` in styles/base.css). */
export default function Rich({ text }) {
  return emphasisParts(text).map((part, index) => (part.em ? <em key={index}>{part.text}</em> : part.text));
}
