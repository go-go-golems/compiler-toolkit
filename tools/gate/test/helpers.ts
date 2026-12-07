// helpers.ts — shared by the gate's tests.

import { readFileSync } from 'node:fs';

/** the CPUs this process may use: an agent pinned to them stays inside whatever limits the test runs under */
export function cpusAllowed(): string {
  return /^Cpus_allowed_list:\s*(\S+)$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1] ?? '0';
}
