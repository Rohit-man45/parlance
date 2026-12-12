/**
 * *Emphasis* in a text: "Learn *Spanish*" has the word Spanish marked. Returns the text as its
 * parts in order, [{ text, em }], where `em` says whether the part was between two asterisks.
 * An asterisk without a partner, or a pair with nothing between, stays in the text as it is.
 */
export function emphasisParts(text) {
  return String(text)
    .split(/(\*[^*]+\*)/)
    .map((part, index) => (index % 2 === 1 ? { text: part.slice(1, -1), em: true } : { text: part, em: false }))
    .filter((part) => part.text !== '');
}
