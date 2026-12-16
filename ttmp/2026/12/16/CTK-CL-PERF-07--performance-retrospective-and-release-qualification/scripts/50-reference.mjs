import { reference } from '../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/20-reference.mjs';

// Preserve the exact reference answer. ASDF may also print compiler progress.
const text = reference(process.argv[2], '26-reference.lisp');
for (const line of text.split('\n')) if (line.startsWith('REPORT ')) console.log(line);
