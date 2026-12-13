import { join } from 'node:path';
import { buildCompiler } from '../../CTK-JS-APPS-007--generate-whole-program-mid-in-native-ctk-js/scripts/build.mjs';

buildCompiler(join(import.meta.dirname, 'work'));
