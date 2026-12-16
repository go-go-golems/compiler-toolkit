import {
  BYTECODES,
  printInstr,
  verifyFunction,
  CONSTANT_OPERAND,
  type Instr,
  type Program,
  type ModulePackage,
  type BytecodeFunction,
} from '@go-go-golems/ctk-js/browser'

// The opcode table belongs to the pinned CTK revision. Store no redundant
// type/operand names and keep the root by address for JSON package round trips.
type Instruction = [
  number,
  number,
  number,
  Instr['scale'],
  number[],
  Instr['symbols'],
]
type Fn = Omit<BytecodeFunction, 'instrs' | 'positions'> & {
  code: Instruction[]
  positions: [number, number, number][]
  declarationLine?: number
}
type RecordOfFile =
  ModulePackage['files'] extends Map<string, infer Record> ? Record : never
type Entries<T> = T extends Map<infer K, infer V> ? [K, V][] : never
type Linkage = Omit<RecordOfFile, 'imports' | 'exports'> & {
  imports: Entries<RecordOfFile['imports']>
  exports: Entries<RecordOfFile['exports']>
}

export type Executable = {
  entry?: string
  files?: Record<string, string>
  linkage?: [string, Linkage][]
  jsx: string
  strict: boolean
  root: string
  functions: Fn[]
}

// Positions refer to the transformed file. Sucrase preserves JSX line breaks.
function lineNumbers(code: string) {
  const lines = new Uint32Array(code.length + 1)
  lines[0] = 1
  for (let i = 0; i < code.length; i++)
    lines[i + 1] = lines[i] + (code[i] === '\n' ? 1 : 0)
  return lines
}

export function encode(
  jsx: string,
  program: Program,
  code: string | Record<string, string>,
): Executable {
  const tables = new Map<string, Uint32Array>()
  function line(file: string, pos: number) {
    if (!tables.has(file))
      tables.set(
        file,
        lineNumbers(typeof code === 'string' ? code : code[file]),
      )
    return tables.get(file)![pos]
  }
  // CTK addressOf records the function's start even for an expression-bodied
  // arrow with no instruction positions. Synthetic module bindings have none.
  function declaration(fn: Pick<Fn, 'address' | 'file'>) {
    const start = /(?:^|:)src@(\d+)$/.exec(fn.address)
    if (start) return line(fn.file ?? '', Number(start[1]))
  }
  return {
    jsx,
    strict: program.strict,
    root: program.root.address,
    functions: Array.from(
      program.functions.values(),
      ({ instrs, positions, ...fn }) => ({
        ...fn,
        declarationLine: declaration(fn),
        positions: Array.from(positions, ([offset, pos]) => [
          offset,
          pos,
          line(fn.file ?? '', pos),
        ]),
        code: instrs.map((i) => [
          i.offset,
          i.size,
          i.opcode,
          i.scale,
          i.operands,
          i.symbols,
        ]),
      }),
    ),
  }
}

// Workspace archives and service envelopes use JSON. Preserve the order of
// binding slots when the live module record maps become arrays of entries.
export function encodeModules(
  files: Record<string, string>,
  pkg: ModulePackage,
  code: Record<string, string>,
): Executable {
  return {
    ...encode(files[pkg.entry], pkg.program, code),
    entry: pkg.entry,
    files,
    linkage: Array.from(pkg.files, ([file, record]) => [
      file,
      { ...record, imports: [...record.imports], exports: [...record.exports] },
    ]),
  }
}

export function decodeModules(wire: Executable): ModulePackage {
  if (!wire.entry || !wire.linkage) throw Error('Missing module linkage')
  return {
    entry: wire.entry,
    program: decode(wire),
    files: new Map(
      wire.linkage.map(([file, record]) => [
        file,
        {
          ...record,
          imports: new Map(record.imports),
          exports: new Map(record.exports),
        },
      ]),
    ),
  }
}

function instruction([
  offset,
  size,
  opcode,
  scale,
  operands,
  symbols,
]: Instruction): Instr {
  const [name, implicit, ...types] = BYTECODES[opcode]
  return {
    offset,
    size,
    opcode,
    scale,
    operands,
    symbols,
    name,
    implicit,
    types,
  }
}

export function decode(wire: Executable): Program {
  const functions = new Map<string, BytecodeFunction>()
  for (const { code, positions, ...header } of wire.functions) {
    const fn = {
      ...header,
      positions: new Map(positions.map(([offset, pos]) => [offset, pos])),
      instrs: code.map(instruction),
    }
    const [problem] = verifyFunction(fn)
    if (problem) throw Error(fn.id + ': ' + problem)
    functions.set(fn.address, fn)
  }
  const root = functions.get(wire.root)
  if (!root || root.id !== (wire.entry ? wire.entry + ':main' : 'main'))
    throw Error('Missing CTK entry point')
  return { strict: wire.strict, root, functions }
}

export type BytecodeDetail = {
  section?: string
  offset?: number
  origin?: { where: string; text: string; line?: number }
  closure?: string
  binding?: string
  constant?: boolean
}

type Constant = Fn['constants'][number]
type Literal = Extract<Constant, { kind: 'array-literal' }>['elements'][number]

// Keep boilerplates readable. Computed properties are filled by later stores.
function literal(c: Constant | Literal): string {
  switch (c.kind) {
    case 'object':
    case 'object-literal':
      return (
        '{ ' +
        c.properties
          .map(([key, v]) => JSON.stringify(key) + ': ' + literal(v))
          .join(', ') +
        ' }'
      )
    case 'array':
    case 'array-literal':
      return '[' + c.elements.map(literal).join(', ') + ']'
    case 'scope':
      return c.scope
    case 'computed':
    case 'hole':
      return '<' + c.kind + '>'
    default:
      return JSON.stringify('value' in c ? c.value : c)
  }
}

export function bytecodeListing(
  wire: Executable,
  out: (line: string, indent?: number, detail?: BytecodeDetail) => void,
  only?: string,
) {
  // Duplicate inferred names and anonymous functions are common in JSX.
  // Only a constant's address identifies the function within this executable.
  const functions = new Map(wire.functions.map((f) => [f.address, f]))
  const target = (c?: Constant) =>
    c?.kind === 'function' ? functions.get(c.address) : undefined
  for (const fn of wire.functions) {
    if (only && fn.id !== only) continue
    const source = (fn.file ? wire.files![fn.file] : wire.jsx).split('\n')
    const origin = (line?: number) =>
      line
        ? {
            line,
            where: (fn.file ?? 'JSX') + ' L' + line,
            text: source[line - 1]?.trim() ?? '',
          }
        : undefined
    out('fn @' + fn.id + '  ·  ' + fn.registerCount + ' registers', 0, {
      section: fn.id,
      origin: origin(fn.declarationLine),
    })
    const lines = new Map(
      fn.positions.map(([offset, , line]) => [offset, line]),
    )
    const code = fn.code.map(instruction)
    for (const [index, ins] of code.entries()) {
      const c = fn.constants[ins.operands[CONSTANT_OPERAND[ins.name]]]
      const callee = target(c)
      // loadIdentifier emits this guard directly on the loaded accumulator.
      // A slot number alone cannot identify a variable across nested scopes.
      const next = code[index + 1]
      const guard =
        /^Lda(Immutable)?(Current)?ContextSlot$/.test(ins.name) &&
        next?.name === 'ThrowReferenceErrorIfHole'
          ? fn.constants[next.operands[0]]
          : undefined
      const hint = c?.kind === 'string' ? '  // ' + literal(c) : ''
      out(printInstr(ins) + hint, 0, {
        offset: ins.offset,
        origin: origin(lines.get(ins.offset) ?? callee?.declarationLine),
        closure: callee?.id,
        binding: guard?.kind === 'string' ? guard.value : undefined,
      })
    }
    fn.constants.forEach((c, i) => {
      const closure = target(c)?.id
      out('[' + i + '] ' + c.kind + (closure ? '' : ' ' + literal(c)), 0, {
        constant: true,
        closure,
      })
    })
  }
}
