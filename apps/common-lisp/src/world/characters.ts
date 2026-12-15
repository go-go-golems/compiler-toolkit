// Names are part of the reader/printer contract. Keep the named standard
// characters in one table and synthesize names only for non-graphic scalars.
const named = new Map([
  ['Space', ' '], ['Newline', '\n'], ['Tab', '\t'], ['Return', '\r'],
  ['Page', '\f'], ['Backspace', '\b'], ['Rubout', '\x7f'],
]);
const names = new Map(Array.from(named, ([name, c]) => [c, name]));
const characters = new Map(Array.from(named, ([name, c]) => [name.toUpperCase(), c]));
characters.set('LINEFEED', '\n');

export const graphic = (c: string) => /[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]/u.test(c);

export function characterName(c: string) {
  return names.get(c) ?? (graphic(c) ? undefined : 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0'));
}

export function namedCharacter(name: string) {
  const canonical = name.toUpperCase();
  if (!/^U\+[0-9A-F]{4,6}$/.test(canonical)) return characters.get(canonical);
  const code = parseInt(canonical.slice(2), 16);
  if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return;
  const c = String.fromCodePoint(code);
  return characterName(c) === canonical ? c : undefined;
}
