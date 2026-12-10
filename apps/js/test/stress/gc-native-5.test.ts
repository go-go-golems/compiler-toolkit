// gc-native-5.test.ts — share 5 of the whole programs under the collector's stress mode on native code (gc-helpers.ts)
import { gcTests } from './gc-helpers.ts';

gcTests('native', 5);
