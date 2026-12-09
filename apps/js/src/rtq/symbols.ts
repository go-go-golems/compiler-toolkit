// symbols.ts — the names of the well-known symbols, for the image (image.ts), the built-in table (builtins.ts) and rtq's
// extern macros (externs.ts); a module of its own, imported by all three without a cycle.

/** the well-known symbols (CTK-JS-011 design-doc/01 §4.1): image objects `Symbol<Name>` (rtq's extern macros of that
 * name), property keys `@@<name>` in the built-in table */
export const WELL_KNOWN_SYMBOLS = ['asyncIterator', 'hasInstance', 'isConcatSpreadable', 'iterator', 'match', 'matchAll', 'replace', 'search', 'species', 'split', 'toPrimitive', 'toStringTag', 'unscopables'] as const;
export const wellKnownSymbolName = (name: string): string => `Symbol${name[0].toUpperCase()}${name.slice(1)}`;
