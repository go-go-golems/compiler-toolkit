import { tk } from '@go-go-golems/compiler-toolkit';

// One opcode plus the number of nonzero-width immediate bytes. Zero is PUSH0.
const push = n => n ? 1 + Math.ceil(n.toString(16).length / 2) : 1;
const compact = tk.pass('compact').doc({ summary:'Select shorter literal encodings when NOT or SHL saves bytes.' })
  .each(v => {
    if (!v.is('const') || !v.value) return;
    const n = v.value;
    const complement = BigInt.asUintN(256, ~n);
    const direct = push(n);
    const viaNot = push(complement) + 1;
    let high = n, shift = 0n;
    while ((high & 255n) === 0n) { high >>= 8n; shift += 8n; }
    const viaShift = push(high) + push(shift) + 1;
    if (viaNot < direct && viaNot <= viaShift)
      v.replaceWith(b => b['evm.not'](b.const(complement)));
    else if (viaShift < direct)
      v.replaceWith(b => b['evm.shl'](b.const(shift), b.const(high)));
  });

export const smaller = api => api.standard.derive('compact').step('compact',compact).seal();
