import { cpSync } from 'node:fs';
import { join, basename } from 'node:path';
import { single, consume } from './81-roots.mjs';

const [work,reader,...files] = process.argv.slice(2), installation = single(work);
cpSync(new URL('83-shared.lisp',import.meta.url),join(installation.consumer,'state.lisp'));
for (const file of files) cpSync(file,join(installation.consumer,basename(file)));
consume(installation,'83-worker.mjs',reader,...files.map(file=>basename(file)));
