// maps-2.test.ts — the second half of CTK-JS-018's adversarial programs (maps.ts)
import { PROGRAMS, mapsTests, passTests } from './maps.ts';

mapsTests(PROGRAMS.slice(Math.ceil(PROGRAMS.length / 2)));
passTests();
