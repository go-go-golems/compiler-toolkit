// gc-native-4.test.ts — share 4 of the whole programs under the collector's stress mode on native code (gc-helpers.ts)
import { gcTests } from './gc-helpers.ts';

gcTests('native', 4);
