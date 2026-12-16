// CTK assigns case only to ASCII pairs, in agreement with the generated
// operations in ../text.ts. One input scalar always yields one output scalar.
export const upper = (c: string) => 'A' <= c && c <= 'Z';
export const lower = (c: string) => 'a' <= c && c <= 'z';
export const alpha = (c: string) => upper(c) || lower(c);
export const alnum = (c: string) => alpha(c) || ('0' <= c && c <= '9');
export const upcase = (c: string) => lower(c) ? c.toUpperCase() : c;
export const downcase = (c: string) => upper(c) ? c.toLowerCase() : c;
export const upperText = (s: string) => s.replace(/[a-z]/g, upcase);
export const lowerText = (s: string) => s.replace(/[A-Z]/g, downcase);

// Names are part of the reader/printer contract. Keep the named standard
// characters in one table and synthesize names only for non-graphic scalars.
const named = new Map([
  ['Space', ' '], ['Newline', '\n'], ['Tab', '\t'], ['Return', '\r'],
  ['Page', '\f'], ['Backspace', '\b'], ['Rubout', '\x7f'],
]);
const names = new Map(Array.from(named, ([name, c]) => [c, name]));
const characters = new Map(Array.from(named, ([name, c]) => [upperText(name), c]));
characters.set('LINEFEED', '\n');

export const graphic = (c: string) => /[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]/u.test(c);

export function characterName(c: string) {
  return names.get(c) ?? (graphic(c) ? undefined : 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0'));
}

export function namedCharacter(name: string) {
  const canonical = upperText(name);
  if (!/^U\+[0-9A-F]{4,6}$/.test(canonical)) return characters.get(canonical);
  const code = parseInt(canonical.slice(2), 16);
  if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return;
  const c = String.fromCodePoint(code);
  return characterName(c) === canonical ? c : undefined;
}
