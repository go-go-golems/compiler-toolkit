import { join } from 'node:path';
import { buildCompiler } from './build.mjs';

buildCompiler(join(import.meta.dirname, 'work'));
