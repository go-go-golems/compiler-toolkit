// index.ts — the gate as a package (`@go-go-golems/ctk-gate`): what a repository's .gate.d/ scripts import (the types of
// the configuration they declare, the default input rule), and the loader for a program that wants a repository's
// configuration. The command is bin/gate.ts.

export type { Config, ConfigFile, Declare, GateConfig, Join, Origin } from './config.ts';
export { ConfigError, itemsOf } from './config.ts';
export { CONFIG_DIR, describeConfig, findRoot, link, listConfig, loadConfig, unlink } from './load.ts';
export { LIB_DEFAULT } from './inputs.ts';
export type { Resolved } from './inputs.ts';
export type * from './types.ts';
