// helpers.ts — shared by the gate's tests.

import { readFileSync } from 'node:fs';

/** the CPUs this process may use, one "core" each: an agent pinned to them stays inside whatever limits the test runs under */
export function coresAllowed(): string[] {
  const list = /^Cpus_allowed_list:\s*(\S+)$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1] ?? '0';
  return list.split(',').flatMap(r => {
    const [a, b] = r.split('-').map(Number) as [number, number | undefined];
    return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => String(a + i));
  });
}
