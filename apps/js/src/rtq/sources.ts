// sources.ts — where the runtime's rtq sources are (apps/js/runtime/), and reading them: base.rtq first (the object
// model every other file uses), then the rest by name.

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RUNTIME_DIR = fileURLToPath(new URL('../../runtime/', import.meta.url));

export function runtimeSources(): { file: string; source: string }[] {
  const files = readdirSync(RUNTIME_DIR)
    .filter(f => f.endsWith('.rtq'))
    .sort((a, b) => (a === 'base.rtq' ? -1 : b === 'base.rtq' ? 1 : a.localeCompare(b)));
  return files.map(file => ({ file, source: readFileSync(RUNTIME_DIR + file, 'utf8') }));
}
