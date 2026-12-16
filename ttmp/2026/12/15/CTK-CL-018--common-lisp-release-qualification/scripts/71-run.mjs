import { measure, publish } from './71-measure.mjs';

const [cache, history, mode] = process.argv.slice(2);
publish(measure(cache, history, mode));
