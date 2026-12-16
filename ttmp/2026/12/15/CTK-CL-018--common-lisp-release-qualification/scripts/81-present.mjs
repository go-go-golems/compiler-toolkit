// This precondition replaces the downloader for the offline qualification.
import { accessSync } from 'node:fs';
import { join } from 'node:path';
import { thirdParty } from '../../../../../../apps/wasm/src/spec/data.ts';
const input = process.argv[2];
try { accessSync(join(thirdParty(),input)); }
catch { throw Error('offline qualification requires the preinstalled input '+input); }
console.log('cached input',input);
