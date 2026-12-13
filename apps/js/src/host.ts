import { types } from 'node:util';

export { runtimeSources } from './rtq/sources.ts';
// The profiler must never observe a receiver by running user-defined Proxy traps.
export const opaqueReceiver = types.isProxy;
