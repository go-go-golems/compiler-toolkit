// Provision just the three pins declared for test/apps/workbench in .gate.d/10-suites-packages.ts.
// The project downloaders verify the hashes and use their ordinary archive cache.
import { fetchPinned, WASI_LIBC } from '@go-go-golems/ctk-c/libc/fetch';
import { fetchProject } from '@go-go-golems/ctk-c/realworld/fetch';
import { loadProject } from '@go-go-golems/ctk-c/realworld/manifest';

for (const l of fetchPinned(WASI_LIBC)) console.log(l);
for (const name of ['sqlite', 'doom'])
  for (const l of fetchProject(loadProject(name)).log) console.log(name, l);
