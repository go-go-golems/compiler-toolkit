import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import type { MidProgram } from '@go-go-golems/ctk-mid';

const operators = new Map([
  ['i32.lt_u', '<'], ['i32.le_u', '<='], ['i32.gt_u', '>'], ['i32.ge_u', '>='],
  ['i32.eq', '=='], ['i32.ne', '!='],
]);

/** Scalar Mid emitted with unsigned C operands for Clang's BPF target. */
export function emitSlice(program: MidProgram): string {
  const [fn] = program.ir.fns;
  const refs = new Map<AnyValue, string>([[fn.params[0], 'weight']]);
  const lines = ['static inline unsigned int slice_ns(unsigned int weight) {'];
  for (const v of fn.entry.values()) {
    const arg = (i: number) => refs.get(v.arg(i))!;
    if (v.kind === 'param') continue;
    if (v.kind === 'ret') {
      lines.push(`  return ${arg(0)};`, '}');
      continue;
    }
    const op = operators.get(v.kind);
    let rhs: string;
    if (op) rhs = `${arg(0)} ${op} ${arg(1)}`;
    else if (v.kind === 'select') rhs = `${arg(2)} ? ${arg(0)} : ${arg(1)}`;
    else if (v.kind === 'i32.const') rhs = `${v.attrs.value >>> 0}u`;
    else throw new Error(`unsupported slice operation ${v.kind}`);
    const name = 'v' + refs.size;
    lines.push(`  const unsigned int ${name} = ${rhs};`);
    refs.set(v, name);
  }
  return lines.join('\n');
}

/** Linux 6.17 sched_ext ABI. Only scalar values cross the policy boundary. */
export function emitScheduler(program: MidProgram): string {
  return `#include "vmlinux.h"
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_tracing.h>

char LICENSE[] SEC("license") = "GPL";
extern void scx_bpf_dsq_insert(struct task_struct *, u64, u64, u64) __ksym;

${emitSlice(program)}

// One observation for the guest smoke test. A single snapshot is sufficient.
volatile u64 last_decision;

SEC("struct_ops/ctk_enqueue")
void BPF_PROG(ctk_enqueue, struct task_struct *p, u64 enq_flags) {
  u32 weight = p->scx.weight;
  u32 slice = slice_ns(weight);
  last_decision = ((u64)weight << 32) | slice;
  scx_bpf_dsq_insert(p, SCX_DSQ_GLOBAL, slice, enq_flags);
}

SEC(".struct_ops.link")
struct sched_ext_ops ctk_ops = {
  .enqueue = (void *)ctk_enqueue,
  .flags = SCX_OPS_SWITCH_PARTIAL,
  .name = "ctk_slice",
};
`;
}
