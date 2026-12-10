// gc-native-2.test.ts — share 2 of the whole programs under the collector's stress mode on native code (gc-helpers.ts)
import { gcTests } from './gc-helpers.ts';

gcTests('native', 2);
