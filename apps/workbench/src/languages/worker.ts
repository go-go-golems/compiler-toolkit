import { serveAdapter } from '@go-go-golems/ctk-workbench/worker';
import { display, execute, languageAdapter } from './compiler.ts';

self.onmessage = ({ data }) => {
  if (data === 'compile') return serveAdapter(async () => languageAdapter());
  try {
    self.postMessage({ text: display(execute(data)) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
