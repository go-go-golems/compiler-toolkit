// maps-1.test.ts — the first half of CTK-JS-018's adversarial programs (maps.ts)
import { PROGRAMS, mapsTests } from './maps.ts';

mapsTests(PROGRAMS.slice(0, Math.ceil(PROGRAMS.length / 2)));
