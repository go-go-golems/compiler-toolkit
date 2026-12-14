import { serveAdapter } from '@go-go-golems/ctk-workbench/worker';
import { execute, typedAdapter } from './compiler.ts';

self.onmessage = ({ data }) => {
  if (data === 'compile') return serveAdapter(async () => typedAdapter());
  try {
    self.postMessage({ text: JSON.stringify(execute(data), null, 2) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
