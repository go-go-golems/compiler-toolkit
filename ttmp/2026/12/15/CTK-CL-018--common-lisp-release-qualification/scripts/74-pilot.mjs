import { fileURLToPath } from 'node:url';
import { run } from './70-runner.mjs';

run(process.argv[2], '74-pilot.lisp', [fileURLToPath(new URL('./74-interrupt.lisp', import.meta.url))]);
