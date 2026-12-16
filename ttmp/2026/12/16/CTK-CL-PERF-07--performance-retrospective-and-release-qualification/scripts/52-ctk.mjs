import assert from 'node:assert/strict';
import { serve } from './52-worker.mjs';

const [variant, trial] = process.argv.slice(2);
assert(['js','c','js-large','c-large','auto','prime','auto-large','prime-large'].includes(variant));
await serve(variant, trial);
