// freeze-config.ts — `node sim/freeze-config.ts`: writes sim/config.json, the configuration the scenarios simulate.
//
// The scenarios test the scheduler: ranks, sharing, failures, fairness. They take their families (suites, their cost,
// what each depends on), the event table and the hosts from a configuration. Read live from .gate.d/, every suite a
// branch added or made slower changed their workloads, and a claim tuned to one day's workload (merge-day's "four of
// five pull requests earlier", no-class-starves's start between 30 and 37 minutes) failed without any change to the
// scheduler. So they read this snapshot instead; it changes only when someone reruns this script and reviews what the
// scenarios then say. The configuration's own tests (plan.test.ts, same-plans.test.ts, …) read .gate.d/ live.
//
// Frozen from main at ba858da (2026-12-09, after PR #42).

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findRoot, loadConfig } from '../load.ts';

const config = await loadConfig(findRoot(fileURLToPath(new URL('.', import.meta.url))));
const { root: _root, origin, ...rest } = config;
const out = new URL('./config.json', import.meta.url);
writeFileSync(out, JSON.stringify({ ...rest, origin: [...origin] }, null, 1) + '\n');
console.log(`${fileURLToPath(out)}: ${config.suites.length} suites, ${Object.keys(config.events).length} events, ${Object.keys(config.hosts).length} hosts, ${config.workspaces.length} workspaces (config hash ${config.hash.slice(0, 12)})`);
