// cuda.ts — the CUDA translation unit of a schedule: one kernel per schedule kernel, and the host code that reads the
// request, launches the kernels in order (with the launch gate of a rows kernel and the variant rule of a contraction
// kernel) and writes the result. The workbench's src/tensor/cuda-source.ts and cuda-contraction.ts, reading the Tix
// IR's values instead of its JSON trees; the text it prints is the same byte for byte (test/cuda.test.ts).
//
// Why this is plain code and not a lowering to a third IR: a kernel's code is a loop nest around the expression of
// each member, written top-down (the loop header before its body, a reduction's accumulator before its loop), and a
// fused kernel prints the same expression in several places (its block-mode body and each member's stage-2 fallback).
// `tk.lower` lowers value by value with the arguments first, which is the opposite order, and one value to one value.
// The ops keep their CUDA in a spec field (`cuda`, ir.ts), which the scalar printer reads.
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { plain, type Affine } from './affine.ts';
import {
  blockThreads,
  defaultShared,
  fusedSupport,
  gatedMain,
  gateSupport,
  main,
  support,
  variantMain,
  variantSupport,
} from './cuda-support.ts';
import type { FusionGroup } from './fusion.ts';
import {
  extentWidth,
  isReduce,
  isScalar,
  loadName,
  metaOf,
  outerReductions,
  reduceOp,
  statements,
  visit,
  type Extent,
  type Statement,
  type Tensor,
  type TixFn,
} from './ir.ts';
import {
  isSplitReduce,
  type ContractionKernel,
  type Dim,
  type GateSelect,
  type LaunchSelect,
  type Loop,
  type Schedule,
  type ScheduleKernel,
  type Variant,
} from './schedule.ts';

/**
 * The manifest of a generated program: one entry per kernel, in launch order. A `gated` kernel makes the program take
 * --gate=fused|unfused and write one byte per gated kernel after each case's result; a kernel with `variants` makes it
 * take --variant=N.
 */
export interface CudaKernel {
  name: string;
  mapping: 'thread' | 'block' | 'tiled';
  statements: string[];
  select?: LaunchSelect;
  gated?: boolean;
  variants?: number;
}
export interface CudaProgram {
  source: string;
  kernels: CudaKernel[];
}

function affine(a: Affine, name: (key: string) => string): string {
  const terms = a.terms.map(([key, coefficient]) => (coefficient === 1 ? name(key) : `${coefficient}LL * ${name(key)}`));
  if (a.constant || !terms.length) terms.unshift(`${a.constant}LL`);
  return `(${terms.join(' + ')})`;
}
function literal(text: string): string {
  const bytes = new DataView(new ArrayBuffer(4));
  bytes.setFloat32(0, Number(text));
  return `__uint_as_float(0x${bytes.getUint32(0).toString(16)}u)`;
}
/** An op's CUDA template with its arguments' code in place of {0}, {1}, {2}. */
const instantiate = (template: string, args: string[]) => template.replace(/\{(\d)\}/g, (_, i) => args[Number(i)]);

type Offset = (indices: readonly Affine[], shape: readonly Affine[]) => string;
type Reduce = AnyValue;

/** The scalar code of one kernel: index names, temporaries and the tree walk every kernel shares. */
function kernelWriter(
  dimensions: ReadonlyMap<string, string>,
  load: (e: AnyValue, offset: Offset) => string,
  maxFold = 'minmax(ACC, VALUE, true)',
  /** a reduction whose terms are already in a buffer: its count and pointer */
  stagedTerms: (e: Reduce) => { count: string; terms: string } | undefined = () => undefined,
  /** a reduction whose value is already computed (a tiled contraction's accumulator) */
  reduced: (e: Reduce) => string | undefined = () => undefined,
  /** the kernel runs one warp per element (`lane` in 0..31), and its outermost split reductions use it */
  warp = false,
) {
  const lines: string[] = [];
  let indent = '  ',
    next = 0;
  const line = (code: string) => lines.push(indent + code);
  const dim = (a: Affine) => affine(a, n => dimensions.get(n)!);
  const indices = new Map<string, string>();
  const bind = (id: string) => {
    const name = `i${indices.size}`;
    indices.set(id, name);
    return name;
  };
  const index = (id: string) => indices.get(id)!;
  const offset: Offset = (at, shape) =>
    at.reduce((prior, a, i) => (i ? `(${prior} * ${dim(shape[i])} + ${affine(a, index)})` : affine(a, index)), '');
  const bound = (extent: Extent) => {
    const n = dim(extent.dim);
    const w = extentWidth(extent);
    if (extent.kind === 'blocks') return `${n} / ${w}${extent.rounding === 'ceil' ? ` + (${n} % ${w} != 0)` : ''}`;
    if (extent.kind === 'tail') {
      const remaining = `(${n} - ${w}LL * ${index(extent.block)})`;
      return `(${remaining} < ${w}LL ? ${remaining} : ${w}LL)`;
    }
    return n;
  };
  const temporary = (code: string) => {
    const name = `v${next++}`;
    line(`float ${name} = ${code};`);
    return name;
  };
  const foldOf = (e: Reduce) => (acc: string, value: string) =>
    `${acc} = ${reduceOp(e) === 'sum' ? `__fadd_rn(${acc}, ${value})` : maxFold.replace('ACC', acc).replace('VALUE', value)};`;
  // how many reductions enclose the expression being printed: warp lanes serve the outermost only
  let depth = 0;
  /** A split reduction on warp lanes: lane t computes chunk base + t's partial, and every lane folds them in order. */
  function warpReduce(e: Reduce): string {
    const [chunk] = e.attrs.axes,
      inner = e.arg(0),
      [lane] = inner.attrs.axes;
    const fold = foldOf(e);
    const start = reduceOp(e) === 'sum' ? '0.0f' : '-INFINITY';
    const acc = temporary(start);
    const c = bind(chunk.id);
    line(`const I end_${c} = ${bound(chunk.extent)};`);
    line(`for (I base_${c} = 0; base_${c} < end_${c}; base_${c} += 32) {`);
    indent += '  ';
    line(`const I ${c} = base_${c} + lane;`);
    const partial = temporary(start);
    line(`if (${c} < end_${c}) {`);
    indent += '  ';
    const l = bind(lane.id);
    line(`const I end_${l} = ${bound(lane.extent)};`);
    line(`for (I ${l} = 0; ${l} < end_${l}; ++${l}) {`);
    indent += '  ';
    depth++;
    line(fold(partial, scalar(inner.arg(0))));
    depth--;
    indent = indent.slice(2);
    line('}');
    indent = indent.slice(2);
    line('}');
    line(`const I round_${c} = end_${c} - base_${c} < 32 ? end_${c} - base_${c} : 32;`);
    line(`for (I t = 0; t < round_${c}; ++t) {`);
    line(`  const float q = __shfl_sync(0xffffffffu, ${partial}, static_cast<int>(t));`);
    line(`  ${fold(acc, 'q')}`);
    line('}');
    indent = indent.slice(2);
    line('}');
    return acc;
  }
  function scalar(e: AnyValue): string {
    switch (e.kind) {
      case 'lit':
        return literal(e.attrs.text);
      case 'dim':
        return `__ll2float_rn(${dimensions.get(e.attrs.symbol)!})`;
      case 'load':
        return load(e, offset);
    }
    if (isScalar(e)) return temporary(instantiate(e.spec.cuda as string, e.args.map(scalar)));
    // a reduction
    const done = reduced(e);
    if (done !== undefined) return done;
    if (warp && depth === 0 && isSplitReduce(e)) return warpReduce(e);
    const acc = temporary(reduceOp(e) === 'sum' ? '0.0f' : '-INFINITY');
    const fold = foldOf(e);
    const step = (value: string) => line(fold(acc, value));
    const ready = stagedTerms(e);
    if (ready) {
      line(`for (U t = 0; t < ${ready.count}; ++t) {`);
      indent += '  ';
      step(`${ready.terms}[t]`);
      indent = indent.slice(2);
      line('}');
      return acc;
    }
    for (const { id, extent } of e.attrs.axes) {
      const axis = bind(id);
      line(`const I end_${axis} = ${bound(extent)};`);
      line(`for (I ${axis} = 0; ${axis} < end_${axis}; ++${axis}) {`);
      indent += '  ';
    }
    depth++;
    // a fused sum adds the body's product exactly, rounding once per step
    if (e.attrs.fused) {
      const [x, y] = e.arg(0).args.map(scalar);
      line(`${acc} = __fmaf_rn(${x}, ${y}, ${acc});`);
    } else step(scalar(e.arg(0)));
    depth--;
    for (const _axis of e.attrs.axes) {
      indent = indent.slice(2);
      line('}');
    }
    return acc;
  }
  return {
    lines,
    line,
    dim,
    bound,
    bind,
    offset,
    alias: (id: string, name: string) => void indices.set(id, name),
    scalar,
    enter: () => void (indent += '  '),
    leave: () => void (indent = indent.slice(2)),
  };
}
type Writer = ReturnType<typeof kernelWriter>;
type WriterFactory = (load: (e: AnyValue, offset: Offset) => string, reduced?: (e: Reduce) => string | undefined) => Writer;

const reads = (e: AnyValue, f: (name: string) => void) =>
  visit(e, x => {
    if (x.kind === 'load') f(loadName(x));
  });

/** One thread computes the element number `thread` of a statement and stores it in `target`. */
function elementOfThread(w: Writer, statement: Statement, target: string, stores?: string) {
  w.line('U coordinate = thread;');
  for (let i = statement.axes.length - 1; i >= 0; --i) {
    const axis = w.bind(statement.axes[i].id);
    w.line(`const I ${axis} = coordinate % ${w.dim(statement.shape[i])};`);
    if (i > 0) w.line(`coordinate /= ${w.dim(statement.shape[i])};`);
  }
  const result = w.scalar(statement.expr);
  w.line(`${stores ? `if (${stores}) ` : ''}${target}[thread] = ${result};`);
}

interface Emitted {
  code: string;
  host: string[];
  preload: string;
  hasWork: string;
  launch: string;
}

/** One kernel for one statement, one thread (or one warp) per output element. */
function emitKernel(
  statement: Statement,
  kernel: string,
  dimensions: ReadonlyMap<string, string>,
  tensors: ReadonlyMap<string, Tensor>,
  tensorName: (name: string) => string,
  warp = false,
): Emitted {
  const read = new Set<string>();
  reads(statement.expr, n => read.add(n));
  const args = [...dimensions.values(), ...Array.from(read, tensorName), tensorName(statement.name)];
  const params = [
    ...Array.from(dimensions.values(), d => `I ${d}`),
    ...Array.from(read, t => `const float* ${tensorName(t)}`),
    'float* result',
    'U count',
  ];
  const w = kernelWriter(
    dimensions,
    (e, offset) => `${tensorName(loadName(e))}[${offset(e.attrs.indices, tensors.get(loadName(e))!.shape)}]`,
    undefined,
    undefined,
    undefined,
    warp,
  );
  w.lines.push(`__global__ void ${kernel}(${params.join(', ')}) {`);
  if (warp) {
    w.line('const U thread = (static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x) / 32;');
    w.line('const I lane = static_cast<I>(threadIdx.x % 32);');
    w.line('if (thread >= count) return;');
    elementOfThread(w, statement, 'result', 'lane == 0');
  } else {
    w.line('const U thread = static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x;');
    w.line('if (thread >= count) return;');
    elementOfThread(w, statement, 'result');
  }
  w.lines.push('}');
  const count = `${tensorName(statement.name)}.size`;
  return {
    code: w.lines.join('\n'),
    host: [],
    preload: `  if (${count}) check(cudaFuncGetAttributes(&attributes, ${kernel}));`,
    hasWork: count,
    launch: `    if (${count}) {
      ${kernel}<<<(${count}${warp ? ' * 32' : ''} - 1) / 256 + 1, 256>>>(${args.map((arg, i) => (i < dimensions.size ? arg : arg + '.ptr')).join(', ')}, ${count});
      check(cudaGetLastError());
    }`,
  };
}

const product = (dims: string[]) =>
  dims.length ? `(${dims.map(d => `static_cast<U>(${d})`).join(' * ')})` : 'static_cast<U>(1)';

/** One kernel for a fused group: thread mode in registers, or block mode with rows in shared memory and a gate. */
function emitGroup(
  group: FusionGroup,
  dimensions: ReadonlyMap<string, string>,
  tensors: ReadonlyMap<string, Tensor>,
  tensorName: (name: string) => string,
  select: GateSelect | undefined,
): Emitted {
  const { kernel, depth } = group;
  const members = group.statements.map(n => tensors.get(n) as Statement);
  const inGroup = new Set(group.statements),
    stored = new Set(group.stored);
  const block = group.mapping === 'block';
  const read = new Set<string>();
  for (const m of members)
    reads(m.expr, n => {
      if (!inGroup.has(n)) read.add(n);
    });
  // a block-mode kernel takes every member's buffer: its per-statement instantiations store each one
  const outputs = members.filter(m => block || stored.has(m.name)).map(m => tensorName(m.name));
  const params = [
    ...Array.from(dimensions.values(), d => `I ${d}`),
    ...Array.from(read, t => `const float* ${tensorName(t)}`),
    ...outputs.map(t => `float* ${t}`),
    ...(block ? ['float* scratch'] : []),
    'U count',
  ];
  const suffix = (name: string) => tensorName(name).slice(1);
  const rowBuffers = [...group.staged, ...group.buffered];
  const registers = new Map<string, string>();
  let current = members[0];
  const operands = (e: AnyValue, inReduction: boolean): boolean =>
    e.kind === 'load'
      ? inReduction && !rowBuffers.includes(loadName(e))
      : isScalar(e)
        ? e.args.some(a => operands(a, inReduction))
        : isReduce(e) && operands(e.arg(0), true);
  const cap = members.some(m => operands(m.expr, false)) ? blockThreads.contraction : blockThreads.rows;
  // staged terms: reduction -> the name suffix of its count and pointer
  const termIds = new Map<Reduce, string>();
  const memberTerms = members.map(m => {
    const outer = outerReductions(m.expr);
    return group.terms
      .filter(t => t.statement === m.name)
      .map(t => {
        termIds.set(outer[t.reduction], `${suffix(m.name)}_${t.reduction}`);
        return outer[t.reduction];
      });
  });
  const w = kernelWriter(
    dimensions,
    (e, offset) => {
      const name = loadName(e);
      const indices = e.attrs.indices as Affine[];
      const shape = tensors.get(name)!.shape;
      if (!block && inGroup.has(name)) return registers.get(name)!;
      const ownRow = indices.slice(0, depth).every((a, p) => plain(a) === current.axes[p].id);
      if (block && rowBuffers.includes(name) && ownRow)
        return `r${suffix(name)}[${offset(indices.slice(depth), shape.slice(depth)) || '0'}]`;
      if (inGroup.has(name)) throw Error(`Fused read of ${name} outside its row`);
      return `${tensorName(name)}[${offset(indices, shape)}]`;
    },
    'max_nan(ACC, VALUE)',
    e => (termIds.has(e) ? { count: `c${termIds.get(e)}`, terms: `q${termIds.get(e)}` } : undefined),
  );
  w.lines.push(`// ${kernel}: ${group.statements.join(', ')}; ${group.reasons.join('; ')}`);
  // Block mode is a template; the host picks the instantiation. Modes 0 and 1 say where the rows live; mode 2 + s is
  // member s alone in the one-thread-per-element mapping, for launches the gate finds block mode slower for.
  if (block) w.lines.push('template <int Mode>');
  w.lines.push(`__global__ void ${kernel}(${params.join(', ')}) {`);
  if (block) {
    w.line('if (Mode >= 2) {');
    w.line('  const U thread = static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x;');
    w.line('  if (thread >= count) return;');
    members.forEach((m, j) => {
      const alone = kernelWriter(
        dimensions,
        (e, offset) => `${tensorName(loadName(e))}[${offset(e.attrs.indices, tensors.get(loadName(e))!.shape)}]`,
      );
      elementOfThread(alone, m, tensorName(m.name));
      w.line(`  if (Mode == ${2 + j}) {`);
      w.lines.push(...alone.lines.map(l => '    ' + l));
      w.line('  }');
    });
    w.line('  return;');
    w.line('}');
    w.line('constexpr bool Shared = Mode == 1;');
  }
  const first = members[0];
  const counter = block ? 'point' : 'thread';
  if (block) {
    w.line('extern __shared__ float shared[];');
    w.line('const U point = blockIdx.x;');
  } else {
    w.line('const U thread = static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x;');
    w.line('if (thread >= count) return;');
  }
  w.line(`U coordinate = ${counter};`);
  for (let p = depth - 1; p >= 0; --p) {
    const axis = w.bind(first.axes[p].id);
    w.line(`const I ${axis} = coordinate % ${w.dim(first.shape[p])};`);
    if (p > 0) w.line(`coordinate /= ${w.dim(first.shape[p])};`);
    for (const m of members.slice(1)) w.alias(m.axes[p].id, axis);
  }
  const lengthOf = (name: string, dim: (a: Affine) => string) => product(tensors.get(name)!.shape.slice(depth).map(dim));
  const host: string[] = [];
  let hasWork: string;
  if (block) {
    for (const name of new Set([...group.staged, ...group.statements])) w.line(`const U n${suffix(name)} = ${lengthOf(name, w.dim)};`);
    // a term count is the product of the reduction's extents; the term area holds the largest member's terms
    const count = (r: Reduce) =>
      product((r.attrs.axes as { extent: Extent }[]).map(a => `(${w.bound(a.extent)} > 0 ? ${w.bound(a.extent)} : 0)`));
    const staging = memberTerms.filter(rs => rs.length);
    for (const r of staging.flat()) w.line(`const U c${termIds.get(r)} = ${count(r)};`);
    const area = (c: (r: Reduce) => string) =>
      staging.map(rs => rs.map(c).join(' + ')).reduce((a, b) => (a ? `((${a}) > (${b}) ? (${a}) : (${b}))` : b), '');
    // a member written in place has no buffer of its own
    const over = new Map(group.inPlace.map(p => [p.statement, p.over]));
    const owners = rowBuffers.filter(n => !over.has(n));
    const row = [...owners.map(n => `n${suffix(n)}`), ...(staging.length ? [area(r => `c${termIds.get(r)}`)] : [])].join(' + ');
    w.line(`float* const base = Shared ? shared : scratch + point * (${row});`);
    for (const name of rowBuffers) {
      const i = owners.indexOf(name);
      const at = over.has(name)
        ? `r${suffix(over.get(name)!)}`
        : i
          ? `r${suffix(owners[i - 1])} + n${suffix(owners[i - 1])}`
          : 'base';
      w.line(`float* const r${suffix(name)} = ${at};`);
    }
    const last = owners[owners.length - 1];
    if (staging.length) w.line(`float* const terms = ${last ? `r${suffix(last)} + n${suffix(last)}` : 'base'};`);
    for (const name of group.staged) {
      const s = suffix(name);
      w.line(`for (U e = threadIdx.x; e < n${s}; e += blockDim.x) r${s}[e] = t${s}[point * n${s} + e];`);
    }
    if (group.staged.length) w.line('__syncthreads();');
    members.forEach((m, j) => {
      current = m;
      const s = suffix(m.name);
      // term pass: every thread computes terms with the scalar code of the reduction's body, in the meaning's order
      memberTerms[j].forEach((r, q) => {
        const id = termIds.get(r)!;
        const before = memberTerms[j].slice(0, q).map(x => ` + c${termIds.get(x)}`);
        const axes = r.attrs.axes as { id: string; extent: Extent }[];
        w.line(`float* const q${id} = terms${before.join('')};`);
        w.line(`for (U e = threadIdx.x; e < c${id}; e += blockDim.x) {`);
        w.enter();
        if (axes.length > 1) w.line('U rest = e;');
        for (let a = axes.length - 1; a >= 0; --a) {
          const axis = w.bind(axes[a].id);
          w.line(`const I ${axis} = ${axes.length > 1 ? 'rest' : 'e'} % (${w.bound(axes[a].extent)});`);
          if (a > 0) w.line(`rest /= (${w.bound(axes[a].extent)});`);
        }
        const term = w.scalar(r.arg(0));
        w.line(`q${id}[e] = ${term};`);
        w.leave();
        w.line('}');
      });
      if (memberTerms[j].length) w.line('__syncthreads();');
      w.line(`for (U e = threadIdx.x; e < n${s}; e += blockDim.x) {`);
      w.enter();
      if (m.axes.length > depth) w.line('U rest = e;');
      for (let p = m.axes.length - 1; p >= depth; --p) {
        const axis = w.bind(m.axes[p].id);
        w.line(`const I ${axis} = rest % ${w.dim(m.shape[p])};`);
        if (p > depth) w.line(`rest /= ${w.dim(m.shape[p])};`);
      }
      const value = w.scalar(m.expr);
      if (group.buffered.includes(m.name)) w.line(`r${s}[e] = ${value};`);
      if (stored.has(m.name)) w.line(`t${s}[point * n${s} + e] = ${value};`);
      w.leave();
      w.line('}');
      if (j < members.length - 1) w.line('__syncthreads();');
    });
    // the host computes the same lengths from the same shape values
    const hostDim = (a: Affine) => affine(a, n => dimensions.get(n)!);
    const lengths = [...new Set([...group.staged, ...group.statements])].map(n => lengthOf(n, hostDim));
    lengths.push(...staging.flat().map(count));
    const hostRow = [...owners.map(n => lengthOf(n, hostDim)), ...(staging.length ? [area(count)] : [])].join(' + ');
    const {
      fullRow,
      smallGrid,
      heavyLanes: [numerator, denominator],
      heavy,
    } = select![0].guard;
    const rowGuard = `(longest_${kernel} >= ${fullRow} || grid_${kernel} <= ${smallGrid})`;
    const guard = [
      rowGuard,
      ...heavy.map(
        n =>
          `resident_${kernel} * std::min<U>(threads_${kernel}, ${lengthOf(n, hostDim)}) * ${denominator} >= ${numerator} * sm_threads`,
      ),
    ].join(' && ');
    host.push(
      `  const U grid_${kernel} = ${product(first.shape.slice(0, depth).map(hostDim))};`,
      `  const U row_${kernel} = (${hostRow}) * sizeof(float);`,
      `  const bool shared_${kernel} = row_${kernel} <= static_cast<U>(shared_limit);`,
      `  const U longest_${kernel} = std::max<U>({${lengths.join(', ')}, static_cast<U>(1)});`,
      group.heavy.length
        ? `  const unsigned threads_${kernel} = static_cast<unsigned>(std::min<U>(${blockThreads.heavy}, (std::max<U>(std::min<U>({${group.heavy.map(n => lengthOf(n, hostDim)).join(', ')}}), 1) + 31) / 32 * 32));`
        : `  const unsigned threads_${kernel} = static_cast<unsigned>(std::min<U>(${cap}, (longest_${kernel} + 31) / 32 * 32));`,
      `  const U resident_${kernel} = std::min<U>({sm_blocks, sm_threads / threads_${kernel}, shared_${kernel} ? sm_shared / (row_${kernel} + sm_reserved) : sm_blocks});`,
      `  const bool fused_${kernel} = gate_mode ? gate_mode == 1 : ${guard};`,
      `  DeviceBuffer scratch_${kernel}(fused_${kernel} && !shared_${kernel} ? grid_${kernel} * (row_${kernel} / sizeof(float)) : 0);`,
      ...members
        .filter(m => !stored.has(m.name))
        .map(m => `  DeviceBuffer ${tensorName(m.name)}(fused_${kernel} ? 0 : elements(shape_${tensorName(m.name)}));`),
    );
    hasWork = `grid_${kernel}`;
  } else {
    for (const m of members) {
      current = m;
      const value = w.scalar(m.expr);
      registers.set(m.name, value);
      if (stored.has(m.name)) w.line(`${tensorName(m.name)}[thread] = ${value};`);
    }
    host.push(`  const U count_${kernel} = elements(shape_${tensorName(first.name)});`);
    hasWork = `count_${kernel}`;
  }
  w.lines.push('}');
  const args = [
    ...dimensions.values(),
    ...Array.from(read, t => tensorName(t) + '.ptr'),
    ...outputs.map(t => t + '.ptr'),
    ...(block ? [`scratch_${kernel}.ptr`] : [`count_${kernel}`]),
  ];
  const optIn = `shared_${kernel} && row_${kernel} > ${defaultShared}`;
  const size = (m: Statement) => `elements(shape_${tensorName(m.name)})`;
  const blockArgs = [...args, '0'].join(', ');
  return {
    code: w.lines.join('\n'),
    host,
    preload: block
      ? `  if (grid_${kernel} && fused_${kernel}) {
    check(cudaFuncGetAttributes(&attributes, shared_${kernel} ? ${kernel}<1> : ${kernel}<0>));
    if (${optIn}) check(cudaFuncSetAttribute(${kernel}<1>, cudaFuncAttributeMaxDynamicSharedMemorySize, static_cast<int>(row_${kernel})));
  }
  if (grid_${kernel} && !fused_${kernel}) {
${members.map((_m, j) => `    check(cudaFuncGetAttributes(&attributes, ${kernel}<${2 + j}>));`).join('\n')}
  }`
      : `  if (count_${kernel}) check(cudaFuncGetAttributes(&attributes, ${kernel}));`,
    hasWork,
    launch: block
      ? `    if (grid_${kernel} && fused_${kernel} && shared_${kernel}) ${kernel}<1><<<static_cast<unsigned>(grid_${kernel}), threads_${kernel}, row_${kernel}>>>(${blockArgs});
    if (grid_${kernel} && fused_${kernel} && !shared_${kernel}) ${kernel}<0><<<static_cast<unsigned>(grid_${kernel}), threads_${kernel}>>>(${blockArgs});
${members
  .map(
    (m, j) =>
      `    if (!fused_${kernel} && ${size(m)}) ${kernel}<${2 + j}><<<(${size(m)} - 1) / 256 + 1, 256>>>(${[...args, size(m)].join(', ')});`,
  )
  .join('\n')}
    if (grid_${kernel}) check(cudaGetLastError());`
      : `    if (count_${kernel}) {
      ${kernel}<<<(count_${kernel} - 1) / 256 + 1, 256>>>(${args.join(', ')});
      check(cudaGetLastError());
    }`,
  };
}

// ---- contraction kernels ----

export interface TiledForm {
  bm: number;
  bn: number;
  bk: number;
  tm: number;
  tn: number;
  fast: { m: Dim; n: Dim };
  /** the dim whose tiles blockIdx.x numbers (the other is blockIdx.y) */
  gridX: 'm' | 'n';
}
const printable: [string, Loop['bind'] | 'block.x|y'][] = [
  ['b.0', 'block.z'],
  ['m.0', 'block.x|y'],
  ['n.0', 'block.x|y'],
  ['m.1', 'thread.y'],
  ['n.1', 'thread.x'],
  ['r.0', 'serial'],
  ['r.1', 'unroll'],
  ['m.2', 'unroll'],
  ['n.2', 'unroll'],
];
/** Variant 0's form (every output loop bound to `thread`), a tiled form, or why the variant is not printable. */
export function variantForm(v: Variant): 'plain' | TiledForm | string {
  const at = (id: string) => v.loops.find(l => l.id === id);
  if (
    v.loops.length === 4 &&
    v.loops.every(l => l.level === 0 && l.factor === null && l.bind === (l.dim === 'r' ? 'serial' : 'thread'))
  )
    return 'plain';
  for (const [i, [id, bind]] of printable.entries())
    if (
      v.loops[i]?.id !== id ||
      (bind === 'block.x|y' ? !['block.x', 'block.y'].includes(v.loops[i].bind) : v.loops[i].bind !== bind)
    )
      return `schedule not printable: expected loop ${i} to be ${id} bound to ${bind}, found ${v.loops[i]?.id ?? 'none'}`;
  if (v.loops.length !== printable.length) return 'schedule not printable: extra loops';
  const stage = (o: 'm' | 'n') => v.stages.find(s => s.operand === o && s.at === 'r.0');
  const sm = stage('m'),
    sn = stage('n');
  if (!sm || !sn || v.stages.length !== 2) return 'schedule not printable: both operands must be staged at r.0';
  const f = (id: string) => at(id)!.factor!;
  if (at('m.0')!.bind === at('n.0')!.bind) return 'schedule not printable: m.0 and n.0 share a block index';
  return {
    bm: f('m.1') * f('m.2'),
    bn: f('n.1') * f('n.2'),
    bk: f('r.1'),
    tm: f('m.2'),
    tn: f('n.2'),
    fast: { m: sm.fast, n: sn.fast },
    gridX: at('m.0')!.bind === 'block.x' ? 'm' : 'n',
  };
}

/**
 * A contraction kernel: one `template <int V>` whose V = 0 is one thread per output and V > 0 a tiled variant (output
 * tiles per block, both operand tiles staged in shared memory, the terms added in order per output). A split
 * contraction's tiled variants store each chunk's partial, and a fold kernel adds them in chunk order.
 */
function emitContraction(
  k: ContractionKernel,
  dimensions: ReadonlyMap<string, string>,
  tensors: ReadonlyMap<string, Tensor>,
  tensorName: (name: string) => string,
  writer: WriterFactory,
): Emitted {
  const members = k.group.statements.map(n => tensors.get(n) as Statement);
  const inGroup = new Set(k.group.statements),
    stored = new Set(k.group.stored);
  const c = members.find(m => m.name === k.contraction)!;
  let reduce: Reduce | undefined;
  visit(c.expr, e => {
    if (isReduce(e)) reduce = e;
  });
  const red = reduce!;
  const [xLoad, yLoad] = red.arg(0).args;
  const read = new Set<string>();
  for (const m of members)
    reads(m.expr, n => {
      if (!inGroup.has(n)) read.add(n);
    });
  const outputs = members.filter(m => stored.has(m.name)).map(m => tensorName(m.name));
  const params = [
    ...Array.from(dimensions.values(), d => `I ${d}`),
    ...Array.from(read, t => `const float* ${tensorName(t)}`),
    ...outputs.map(t => `float* ${t}`),
    ...(k.split ? ['float* partial'] : []),
  ];
  const global = (e: AnyValue, offset: Offset) =>
    `${tensorName(loadName(e))}[${offset(e.attrs.indices, tensors.get(loadName(e))!.shape)}]`;
  const redAxes = red.attrs.axes as { id: string; extent: Extent }[];
  const extent = new Map<string, Affine>([
    ...c.axes.map((a, p) => [a.id, c.shape[p]] as [string, Affine]),
    ...redAxes.map(a => [a.id, a.extent.dim] as [string, Affine]),
  ]);
  const split = k.split;
  const fold = split ? outerReductions(c.expr)[0] : undefined;
  const chunkExtent: Extent | undefined = fold?.attrs.axes[0].extent,
    laneExtent = split ? redAxes[0].extent : undefined;
  const size = (w: { dim: Writer['dim']; bound: Writer['bound'] }, id: string) =>
    split && id === split.chunk
      ? `(${w.bound(chunkExtent!)})`
      : split && id === redAxes[0].id
        ? w.bound(laneExtent!)
        : w.dim(extent.get(id)!);
  const position = new Map(c.axes.map((a, p) => [a.id, p]));
  const forms = k.variants.map(variantForm);
  forms.forEach(f => {
    if (typeof f === 'string' && f !== 'plain') throw Error(`${k.name}: ${f}`);
  });
  const name = k.name;
  const lines: string[] = [
    `// ${name}: ${k.group.statements.join(', ')}; contraction ${c.name}, m = (${k.dims.m}), n = (${k.dims.n}), b = (${k.dims.b}), r = (${k.dims.r}); variants ${forms
      .map(f => (typeof f === 'string' ? f : `${f.bm}x${f.bn}x${f.bk}/${f.tm}x${f.tn}`))
      .join(', ')}`,
    'template <int V>',
    `__global__ void __launch_bounds__(${forms
      .map((f, v) => (typeof f === 'string' ? '' : `V == ${v} ? ${(f.bm / f.tm) * (f.bn / f.tn)} : `))
      .join('')}256) ${name}(${params.join(', ')}) {`,
  ];
  // the members after the accumulator, in order: a member read later is a register, the stored ones are written
  const epilogue = (w: Writer, registers: Map<string, string>, store: (m: Statement, value: string) => void) => {
    for (const m of members) {
      m.axes.forEach((a, p) => w.alias(a.id, `o${p}`));
      const value = w.scalar(m.expr);
      registers.set(m.name, value);
      if (stored.has(m.name)) store(m, value);
    }
  };
  const memberLoad = (registers: Map<string, string>) => (e: AnyValue, offset: Offset) =>
    inGroup.has(loadName(e)) ? registers.get(loadName(e))! : global(e, offset);
  forms.forEach((form, v) => {
    lines.push(`  ${v ? 'else ' : ''}if constexpr (V == ${v}) {`);
    const registers = new Map<string, string>();
    if (form === 'plain') {
      const w = writer(memberLoad(registers));
      w.enter();
      w.enter();
      w.line(`const U count = ${product(c.shape.map(w.dim))};`);
      w.line('const U thread = static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x;');
      w.line('if (thread >= count) return;');
      w.line('U coordinate = thread;');
      for (let p = c.axes.length - 1; p >= 0; --p) {
        w.line(`const I o${p} = coordinate % ${w.dim(c.shape[p])};`);
        if (p > 0) w.line(`coordinate /= ${w.dim(c.shape[p])};`);
      }
      epilogue(w, registers, (m, value) => w.line(`${tensorName(m.name)}[thread] = ${value};`));
      lines.push(...w.lines);
    } else {
      const f = form as TiledForm;
      let acc = 'acc[i][j]';
      const w = writer(memberLoad(registers), e => (e === red ? acc : undefined));
      w.enter();
      w.enter();
      const sizes = (d: Dim) => k.dims[d].map(a => size(w, a));
      w.line(`constexpr int BM = ${f.bm}, BN = ${f.bn}, BK = ${f.bk}, TM = ${f.tm}, TN = ${f.tn};`);
      w.line('constexpr int TX = BN / TN, T = (BM / TM) * TX;');
      w.line('__shared__ __align__(16) float As[BK][BM + 4];');
      w.line('__shared__ __align__(16) float Bs[BK][BN + 4];');
      // a split kernel's lane extent reads the chunk index, so it follows the batch decode
      w.line(
        split
          ? `const U extent_m = ${product(sizes('m'))}, extent_n = ${product(sizes('n'))};`
          : `const U extent_m = ${product(sizes('m'))}, extent_n = ${product(sizes('n'))}, extent_r = ${product(sizes('r'))};`,
      );
      w.line('const int tx = threadIdx.x % TX, ty = threadIdx.x / TX;');
      const [mx, nx] = f.gridX === 'm' ? ['x', 'y'] : ['y', 'x'];
      w.line(`const U m0 = static_cast<U>(blockIdx.${mx}) * BM, n0 = static_cast<U>(blockIdx.${nx}) * BN;`);
      // decode a flattened dim value into its axes, row-major (the dim's list order, the last fastest)
      const decode = (value: string, d: Dim, prefix: string) => {
        const axes = k.dims[d];
        if (axes.length === 1) {
          w.line(`const I ${prefix}0 = static_cast<I>(${value});`);
          w.alias(axes[0], `${prefix}0`);
          return;
        }
        w.line(`U ${prefix}rest = ${value};`);
        for (let i = axes.length - 1; i >= 0; --i) {
          w.line(
            `const I ${prefix}${i} = static_cast<I>(${i ? `${prefix}rest % static_cast<U>(${size(w, axes[i])})` : `${prefix}rest`});`,
          );
          if (i) w.line(`${prefix}rest /= static_cast<U>(${size(w, axes[i])});`);
          w.alias(axes[i], `${prefix}${i}`);
        }
      };
      if (k.dims.b.length) decode('static_cast<U>(blockIdx.z)', 'b', 'bz');
      if (split) w.line(`const U extent_r = ${product(sizes('r'))};`);
      w.line('float acc[TM][TN];');
      w.line('#pragma unroll');
      w.line('for (int i = 0; i < TM; ++i)');
      w.line('#pragma unroll');
      w.line('  for (int j = 0; j < TN; ++j) acc[i][j] = 0.0f;');
      w.line('for (U r0 = 0; r0 < extent_r; r0 += BK) {');
      w.enter();
      const copy = (operand: 'm' | 'n', load: AnyValue, buffer: string, tile: string) => {
        const fast = f.fast[operand];
        w.line('#pragma unroll');
        w.line(`for (int e = threadIdx.x; e < ${tile} * BK; e += T) {`);
        w.enter();
        w.line(fast === 'r' ? `const int kk = e % BK, ss = e / BK;` : `const int kk = e / ${tile}, ss = e % ${tile};`);
        w.line(`const U s = ${operand}0 + ss, r = r0 + kk;`);
        // a fused sum pads A with -0, so a padded step fma(-0, +0, acc) leaves acc exactly, a -0 included
        w.line(red.attrs.fused && operand === 'm' ? 'float x = -0.0f;' : 'float x = 0.0f;');
        w.line(`if (s < extent_${operand} && r < extent_r) {`);
        w.enter();
        decode('s', operand, 'a' + operand);
        decode('r', 'r', 'ar');
        w.line(`x = ${global(load, w.offset)};`);
        w.leave();
        w.line('}');
        w.line(`${buffer}[kk][ss] = x;`);
        w.leave();
        w.line('}');
      };
      copy('m', xLoad, 'As', 'BM');
      copy('n', yLoad, 'Bs', 'BN');
      w.line('__syncthreads();');
      w.line('#pragma unroll');
      w.line('for (int kk = 0; kk < BK; ++kk) {');
      w.enter();
      w.line('float a[TM], b[TN];');
      for (const [arr, buf, n, t] of [
        ['a', 'As', f.tm, 'ty * TM'],
        ['b', 'Bs', f.tn, 'tx * TN'],
      ] as const)
        if (n % 4 === 0) {
          w.line('#pragma unroll');
          w.line(
            `for (int q = 0; q < ${n}; q += 4) *reinterpret_cast<float4*>(&${arr}[q]) = *reinterpret_cast<const float4*>(&${buf}[kk][${t} + q]);`,
          );
        } else {
          w.line('#pragma unroll');
          w.line(`for (int q = 0; q < ${n}; ++q) ${arr}[q] = ${buf}[kk][${t} + q];`);
        }
      w.line('#pragma unroll');
      w.line('for (int i = 0; i < TM; ++i)');
      w.line('#pragma unroll');
      w.line(
        red.attrs.fused
          ? '  for (int j = 0; j < TN; ++j) acc[i][j] = __fmaf_rn(a[i], b[j], acc[i][j]);'
          : '  for (int j = 0; j < TN; ++j) acc[i][j] = __fadd_rn(acc[i][j], __fmul_rn(a[i], b[j]));',
      );
      w.leave();
      w.line('}');
      w.line('__syncthreads();');
      w.leave();
      w.line('}');
      w.line('#pragma unroll');
      w.line('for (int i = 0; i < TM; ++i)');
      w.line('#pragma unroll');
      w.line('  for (int j = 0; j < TN; ++j) {');
      w.enter();
      w.enter();
      w.line('const U m = m0 + ty * TM + i, n = n0 + tx * TN + j;');
      w.line('if (m >= extent_m || n >= extent_n) continue;');
      decode('m', 'm', 'om');
      decode('n', 'n', 'on');
      // the members' axes are the contraction's output axes, by position
      for (const id of [...k.dims.b, ...k.dims.m, ...k.dims.n].filter(id => position.has(id))) {
        const p = position.get(id)!;
        w.line(
          `const I o${p} = ${k.dims.b.includes(id) ? `bz${k.dims.b.indexOf(id)}` : k.dims.m.includes(id) ? `om${k.dims.m.indexOf(id)}` : `on${k.dims.n.indexOf(id)}`};`,
        );
      }
      acc = 'acc[i][j]';
      // phase 1 of a split kernel stores the chunk's partial; the fold kernel runs the members
      if (split) w.line('partial[(static_cast<U>(blockIdx.z) * extent_m + m) * extent_n + n] = acc[i][j];');
      else
        epilogue(w, registers, (m, value) => {
          const at = w.offset(
            m.axes.map(a => ({ constant: 0, terms: [[a.id, 1]] as [string, number][] })),
            m.shape,
          );
          w.line(`${tensorName(m.name)}[${at}] = ${value};`);
        });
      w.leave();
      w.leave();
      w.line('}');
      lines.push(...w.lines);
    }
    lines.push('  }');
  });
  lines.push('}');
  if (split) lines.push(...foldKernel());

  /** Phase 2 of a split kernel: one thread per output adds the chunks' partials in chunk order from +0. */
  function foldKernel(): string[] {
    const registers = new Map<string, string>();
    const w = writer(memberLoad(registers), e => (e === fold ? 'acc' : undefined));
    w.enter();
    w.line(`const U count = ${product(c.shape.map(w.dim))};`);
    w.line('const U thread = static_cast<U>(blockIdx.x) * blockDim.x + threadIdx.x;');
    w.line('if (thread >= count) return;');
    w.line('U coordinate = thread;');
    for (let p = c.axes.length - 1; p >= 0; --p) {
      w.line(`const I o${p} = coordinate % ${w.dim(c.shape[p])};`);
      if (p > 0) w.line(`coordinate /= ${w.dim(c.shape[p])};`);
    }
    const flat = (ids: string[]) =>
      ids.reduce(
        (prior, id) =>
          prior
            ? `(${prior}) * static_cast<U>(${size(w, id)}) + static_cast<U>(o${position.get(id)})`
            : `static_cast<U>(o${position.get(id)})`,
        '',
      ) || 'static_cast<U>(0)';
    const batch = k.dims.b.filter(id => id !== split!.chunk);
    w.line(
      `const U extent_m = ${product(k.dims.m.map(a => size(w, a)))}, extent_n = ${product(k.dims.n.map(a => size(w, a)))};`,
    );
    w.line(`const U chunks = ${size(w, split!.chunk)};`);
    w.line(`const U fb = ${flat(batch)}, fm = ${flat(k.dims.m)}, fn = ${flat(k.dims.n)};`);
    w.line('float acc = 0.0f;');
    w.line('for (U s = 0; s < chunks; ++s)');
    w.line('  acc = __fadd_rn(acc, partial[((fb * chunks + s) * extent_m + fm) * extent_n + fn]);');
    epilogue(w, registers, (m, value) => w.line(`${tensorName(m.name)}[thread] = ${value};`));
    return [
      `// ${name}_fold: phase 2 of ${name}, the chunk partials of ${c.name} added in chunk order (width ${extentWidth(chunkExtent!)})`,
      `__global__ void __launch_bounds__(256) ${name}_fold(${params.join(', ')}) {`,
      ...w.lines,
      '}',
    ];
  }

  // host: extents, the grid of each variant, the launch rule (or --variant=N), the launch
  const hostWriter = writer(global);
  const hostDim = (a: Affine) => hostWriter.dim(a);
  const hostSize = (id: string) =>
    split && id === redAxes[0].id
      ? `std::min<U>(${extentWidth(laneExtent!)}, static_cast<U>(${hostDim(laneExtent!.dim)}))`
      : size(hostWriter, id);
  const hostSizes = (d: Dim) => product(k.dims[d].map(a => (split ? hostSize(a) : hostDim(extent.get(a)!))));
  const host = [
    `  const U count_${name} = ${product(c.shape.map(hostDim))};`,
    `  const U extent_m_${name} = ${hostSizes('m')}, extent_n_${name} = ${hostSizes('n')}, extent_b_${name} = ${hostSizes('b')}, extent_r_${name} = ${hostSizes('r')};`,
  ];
  forms.forEach((f, v) => {
    if (f === 'plain' || typeof f === 'string') return;
    host.push(
      `  const U grid_x_${name}_${v} = (extent_m_${name} + ${f.bm - 1}) / ${f.bm}, grid_y_${name}_${v} = (extent_n_${name} + ${f.bn - 1}) / ${f.bn};`,
      `  const bool fits_${name}_${v} = grid_${f.gridX === 'm' ? 'x' : 'y'}_${name}_${v} < (1ULL << 31) && grid_${f.gridX === 'm' ? 'y' : 'x'}_${name}_${v} <= 65535 && extent_b_${name} <= 65535;`,
      `  const U blocks_${name}_${v} = grid_x_${name}_${v} * grid_y_${name}_${v} * extent_b_${name};`,
    );
  });
  const rule = k.select
    .map(e =>
      e.variant === 0
        ? '0'
        : `fits_${name}_${e.variant} && blocks_${name}_${e.variant} >= ${e.minBlocks}ULL * sm_count${e.minTerms ? ` && extent_r_${name} >= ${e.minTerms}ULL` : ''} ? ${e.variant} : `,
    )
    .join('');
  host.push(
    `  const int variant_${name} = variant_mode >= 0 && variant_mode < ${k.variants.length} && (variant_mode == 0 || ${
      forms
        .map((f, v) => (v && f !== 'plain' ? `(variant_mode == ${v} && fits_${name}_${v})` : ''))
        .filter(Boolean)
        .join(' || ') || 'false'
    }) ? variant_mode : ${rule.endsWith(': ') ? rule + '0' : rule};`,
  );
  if (split)
    host.push(`  DeviceBuffer partial_${name}(variant_${name} ? extent_b_${name} * extent_m_${name} * extent_n_${name} : 0);`);
  const args = [
    ...dimensions.values(),
    ...Array.from(read, t => tensorName(t) + '.ptr'),
    ...outputs.map(t => t + '.ptr'),
    ...(split ? [`partial_${name}.ptr`] : []),
  ].join(', ');
  const launches = forms.map((f, v) => {
    if (f === 'plain')
      return `      if (variant_${name} == ${v}) ${name}<${v}><<<(count_${name} - 1) / 256 + 1, 256>>>(${args});`;
    const t = f as TiledForm;
    const [gx, gy] = t.gridX === 'm' ? ['x', 'y'] : ['y', 'x'];
    const tiled = `${name}<${v}><<<dim3(static_cast<unsigned>(grid_${gx}_${name}_${v}), static_cast<unsigned>(grid_${gy}_${name}_${v}), static_cast<unsigned>(extent_b_${name})), ${(t.bm / t.tm) * (t.bn / t.tn)}>>>(${args});`;
    if (split)
      return `      if (variant_${name} == ${v}) {\n        if (extent_b_${name}) ${tiled}\n        ${name}_fold<<<(count_${name} - 1) / 256 + 1, 256>>>(${args});\n      }`;
    return `      if (variant_${name} == ${v}) ${tiled}`;
  });
  return {
    code: lines.join('\n'),
    host,
    preload: `  if (count_${name}) {\n${forms.map((_, v) => `    check(cudaFuncGetAttributes(&attributes, ${name}<${v}>));`).join('\n')}${split ? `\n    check(cudaFuncGetAttributes(&attributes, ${name}_fold));` : ''}\n  }`,
    hasWork: `count_${name}`,
    launch: `    if (count_${name}) {\n${launches.join('\n')}\n      check(cudaGetLastError());\n    }`,
  };
}

// ---- the translation unit ----

/** The CUDA translation unit of a schedule, with its manifest. */
export function emitCuda(schedule: Schedule): CudaProgram {
  const fn: TixFn = schedule.fn;
  const scheduled: readonly ScheduleKernel[] = schedule.kernels;
  const meta = metaOf(fn);
  const stmts = statements(fn);
  const groups = scheduled.map(k => k.group);
  const gateNames = scheduled.flatMap(k => (k.kind === 'rows' && k.select ? [k.name] : []));
  const hasVariants = scheduled.some(k => k.kind === 'contraction');
  const all: Tensor[] = [...meta.params, ...stmts];
  const tensors = new Map(all.map(t => [t.name, t]));
  const names = new Map(all.map((t, i) => [t.name, `t${i}`]));
  const name = (key: string) => names.get(key)!;
  const dims = new Map<string, string>(),
    bindings: string[] = [];
  for (const p of meta.params)
    for (const [i, a] of p.shape.entries()) {
      const key = plain(a);
      if (key === undefined || dims.has(key)) continue;
      const d = `d${dims.size}`;
      dims.set(key, d);
      bindings.push(`  const I ${d} = shape_${name(p.name)}[${i}];`);
    }
  const kernels = scheduled.map(k => {
    const g = k.group;
    return k.kind === 'contraction'
      ? emitContraction(k, dims, tensors, name, (load, reduced) => kernelWriter(dims, load, undefined, undefined, reduced))
      : g.statements.length === 1
        ? emitKernel(tensors.get(g.statements[0]) as Statement, g.kernel, dims, tensors, name, k.warp === true)
        : emitGroup(g, dims, tensors, name, k.kind === 'rows' ? k.select : undefined);
  });
  const stored = new Set(groups.flatMap(g => g.stored));
  const host = ['static void run_case(FILE* input, FILE* output, bool benchmark) {'];
  for (const p of meta.params) {
    const t = name(p.name);
    host.push(
      `  std::array<I, ${p.shape.length}> shape_${t};`,
      `  read(input, shape_${t}.data(), shape_${t}.size());`,
      `  std::vector<float> host_${t}(elements(shape_${t}));`,
      `  read(input, host_${t}.data(), host_${t}.size());`,
    );
  }
  const result = name(meta.result);
  let buffer = `host_${result}`;
  host.push('  double gpu_ms = 0;');
  if (kernels.length) {
    host.push(...bindings);
    for (const p of meta.params) {
      const t = name(p.name);
      host.push(`  DeviceBuffer ${t}(host_${t}.size());`, `  ${t}.upload(host_${t}.data());`);
    }
    for (const s of stmts) {
      const t = name(s.name);
      const dimsText = s.shape.map(a => affine(a, key => dims.get(key)!)).join(', ');
      host.push(`  const std::array<I, ${s.shape.length}> shape_${t}{${dimsText}};`);
      if (stored.has(s.name)) host.push(`  DeviceBuffer ${t}(elements(shape_${t}));`);
    }
    if (groups.some(g => g.mapping === 'block'))
      host.push(
        '  int shared_limit = 0, sm_shared_bytes = 0, sm_block_limit = 0, reserved_bytes = 0;',
        '  check(cudaDeviceGetAttribute(&reserved_bytes, cudaDevAttrReservedSharedMemoryPerBlock, 0));',
        '  check(cudaDeviceGetAttribute(&shared_limit, cudaDevAttrMaxSharedMemoryPerBlockOptin, 0));',
        '  check(cudaDeviceGetAttribute(&sm_shared_bytes, cudaDevAttrMaxSharedMemoryPerMultiprocessor, 0));',
        '  check(cudaDeviceGetAttribute(&sm_block_limit, cudaDevAttrMaxBlocksPerMultiprocessor, 0));',
        '  cudaDeviceProp device;',
        '  check(cudaGetDeviceProperties(&device, 0));',
        '  const U sm_shared = sm_shared_bytes, sm_blocks = sm_block_limit, sm_threads = device.maxThreadsPerMultiProcessor;',
        '  const U sm_reserved = std::max(reserved_bytes, 1);',
      );
    if (hasVariants)
      host.push('  int sm_count = 0;', '  check(cudaDeviceGetAttribute(&sm_count, cudaDevAttrMultiProcessorCount, 0));');
    host.push(
      ...kernels.flatMap(k => k.host),
      '  cudaFuncAttributes attributes;',
      ...kernels.map(k => k.preload),
      `  if (${kernels.map(k => k.hasWork).join(' || ')}) gpu_ms = time_kernels([&] {`,
      ...kernels.map(k => k.launch),
      '  }, benchmark);',
    );
    if (stmts.some(s => s.name === meta.result)) {
      buffer = `host_${result}`;
      host.push(`  std::vector<float> ${buffer}(${result}.size);`, `  ${result}.download(${buffer}.data());`);
    }
  }
  host.push(
    `  write(output, shape_${result}.data(), shape_${result}.size());`,
    `  write(output, ${buffer}.data(), ${buffer}.size());`,
    '  write(output, &gpu_ms, 1);',
    ...gateNames.map(n => `  { const unsigned char choice = fused_${n} ? 1 : 0; write(output, &choice, 1); }`),
    '}',
  );
  const fused = groups.some(g => g.statements.length > 1) ? [fusedSupport] : [];
  const gated = gateNames.length > 0;
  if (gated) fused.push(gateSupport);
  if (hasVariants) fused.push(variantSupport);
  if (hasVariants && !gated) fused.push('\nstatic int gate_mode{0};');
  const source = [
    support,
    ...fused,
    ...kernels.map(k => k.code),
    host.join('\n'),
    hasVariants ? variantMain : gated ? gatedMain : main,
  ].join('\n\n');
  const manifest = scheduled.map(
    (k): CudaKernel => ({
      name: k.name,
      mapping: k.kind === 'contraction' ? 'tiled' : k.group.mapping,
      statements: k.group.statements,
      ...('select' in k && k.select && { select: k.select }),
      ...(k.kind === 'rows' && k.select && { gated: true }),
      ...(k.kind === 'contraction' && { variants: k.variants.length }),
    }),
  );
  return { source, kernels: manifest };
}
