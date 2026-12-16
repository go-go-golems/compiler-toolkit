// Optional profile only. The CL-018 evaluator owns all RT operations.
import { native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { run } from '../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs';

const words = 65536 / BigInt64Array.BYTES_PER_ELEMENT;
export function profile() {
  return {
    backend: native(nativeWindow).stack(words),
    sample(before, after) {
      // The high-water mark is cumulative. It is not a per-case depth.
      return [words, after.stackRuns - before.stackRuns, after.stackCalls - before.stackCalls,
        after.stackPublished - before.stackPublished, after.stackFull - before.stackFull, after.stackPeak];
    },
  };
}
if (import.meta.main) run(['native', ...process.argv.slice(2)], profile());
