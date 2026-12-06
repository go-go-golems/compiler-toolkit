// diag.ts — positions and errors. Every error the compiler reports is a CError with the position of the token or node
// it is about, printed as compilers print them: `file.c:12:5: error: message`.

export interface Pos {
  file: string;
  line: number;
  col: number;
}

export class CError extends Error {
  declare pos: Pos | null;
  declare msg: string;
  constructor(pos: Pos | null, msg: string) {
    super(pos ? `${pos.file}:${pos.line}:${pos.col}: error: ${msg}` : `error: ${msg}`);
    this.name = 'CError';
    this.pos = pos;
    this.msg = msg;
  }
}

export function fail(pos: Pos | null, msg: string): never {
  throw new CError(pos, msg);
}

/** a short position string, for provenance (`b.loc`) and listings */
export const where = (p: Pos): string => `${p.file}:${p.line}:${p.col}`;
