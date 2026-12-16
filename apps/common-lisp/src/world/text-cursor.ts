/** Text positions have two units. The reader exposes UTF-16 source spans
 * and Common Lisp counts characters. A Lisp callback can consume input
 * between two steps of the enclosing parser, so both share this state. */
export function textCursor(text: string) {
  let units = 0, scalars = 0;
  let previous: string | undefined;
  function peek() {
    const cp = text.codePointAt(units);
    return cp === undefined ? undefined : String.fromCodePoint(cp);
  }
  function take() {
    const c = peek();
    if (c !== undefined) {
      units += c.length;
      scalars++;
      previous = c;
    }
    return c;
  }
  function unread(c: string) {
    if (c !== previous) return false;
    units -= c.length;
    scalars--;
    previous = undefined;
    return true;
  }
  function seek(to: number | 'end') {
    if (typeof to === 'number' && (!Number.isSafeInteger(to) || to < 0)) return false;
    let n = 0, next = 0;
    for (const c of text) {
      if (to === n) break;
      next += c.length;
      n++;
    }
    if (to !== 'end' && to !== n) return false;
    units = next;
    scalars = n;
    previous = undefined;
    return true;
  }
  function release() { text = ''; previous = undefined; }
  return { peek, take, unread, seek, release, remaining: () => text.slice(units), offset: () => units, position: () => scalars };
}

export type TextCursor = ReturnType<typeof textCursor>;
