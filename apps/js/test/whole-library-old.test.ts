// whole-library-old.test.ts — the five corpus programs that waited for CTK-JS-011's library, compiled whole
// (whole-library.ts)
import { wholeLibraryTests } from './whole-library.ts';
import { LIBRARY } from './corpus.ts';

wholeLibraryTests(LIBRARY.slice(6));
