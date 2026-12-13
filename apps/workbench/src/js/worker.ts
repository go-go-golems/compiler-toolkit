// One packed bundle, two independent workers. The page chooses the role on the first message.
import { serveAdapter } from '@go-go-golems/ctk-workbench/worker';
import { execute, jsAdapter } from './compiler.ts';

self.onmessage = async ({ data }) => {
  if (data === 'compile') return serveAdapter(async () => jsAdapter());
  try {
    const value = await execute(data);
    self.postMessage({ text: typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value) });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
