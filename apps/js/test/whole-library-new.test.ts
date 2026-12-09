// whole-library-new.test.ts — CTK-JS-011's six corpus programs of the library compiled whole (whole-library.ts)
import { wholeLibraryTests } from './whole-library.ts';
import { LIBRARY } from './corpus.ts';

wholeLibraryTests(LIBRARY.slice(0, 6));
