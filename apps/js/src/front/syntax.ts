export type Node = { type: string; start: number; end: number; [k: string]: any };
/** V8's natives syntax (`%HaveSameMap(a, b)`, which the capture allows: --allow-natives-syntax) is no JavaScript: when
 * the text does not parse, each `%Name(` becomes a call of `ᐅName`, one character for one, which the generator makes a
 * CallRuntime of the runtime function Name (assembler.ts, RUNTIME_IDS) */
export const NATIVE_PREFIX = 'ᐅ';

export const BINARY: Record<string, string> = { '+': 'Add', '-': 'Sub', '*': 'Mul', '/': 'Div', '%': 'Mod', '**': 'Exp', '|': 'BitwiseOr', '^': 'BitwiseXor', '&': 'BitwiseAnd', '<<': 'ShiftLeft', '>>': 'ShiftRight', '>>>': 'ShiftRightLogical' };
export const isArrayIndex = (s: string): boolean => /^(0|[1-9]\d*)$/.test(s) && Number(s) < 4294967295;
