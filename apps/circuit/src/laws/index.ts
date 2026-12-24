// The laws of devices: text in, currents and slopes out.
//
//   const [law] = parseLaws(text);     // infix or Scheme
//   law.params                         // what a page can ask for
//   printLaw(law, 'scheme')            // the other syntax
//   { kind: law.kind, law, a, b, g, v }  // a part that follows it

import { check } from './check.ts';
import { infix } from './infix.ts';
import type { Law } from './law.ts';
import { scheme } from './scheme.ts';

export { LAWS } from './devices.ts';
export { LawError } from './law.ts';
export type { At, Expr, Item, Law, Param, Steps } from './law.ts';
export { printLaw } from './print.ts';
export type { Syntax } from './print.ts';
export { FUNCTIONS } from './functions.ts';
export type { LawFunction } from './functions.ts';

/**
 * the devices in a text, checked. A text that starts with a
 * parenthesis is Scheme. Throws a LawError with line and column
 */
export function parseLaws(text: string): Law[] {
  const lists = /^(?:\s|[#;].*\n)*\(/.test(text);
  return (lists ? scheme : infix)(text).map(check);
}
