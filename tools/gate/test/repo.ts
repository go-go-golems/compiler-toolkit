// repo.ts — this repository's configuration (its .gate.d/), for the tests that check the gate against what the
// repository declares. The gate itself never reads it statically: the toy repository's test (toy.test.ts) shows it runs
// on any repository's .gate.d/.

import { fileURLToPath } from 'node:url';
import { catalogueOf } from '../src/catalogue.ts';
import { findRoot, loadConfig } from '../load.ts';

export const CONFIG = await loadConfig(findRoot(fileURLToPath(new URL('.', import.meta.url))));
export const SUITES = CONFIG.suites;
export const REPO = CONFIG.root;
export const catalogue = () => catalogueOf(CONFIG);
export const resolveOpts = { rules: CONFIG.inputRules, inert: CONFIG.inert };
