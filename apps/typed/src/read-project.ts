import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { projectFrom, type Project } from './project.ts';

/** A project from a directory, or a single `.typed` file (a project of one source). */
export function readProject(path: string): Project {
  if (path.endsWith('.typed')) {
    const name = basename(path);
    return projectFrom(name.replace(/\.typed$/, ''), { [name]: readFileSync(path, 'utf8') });
  }
  const files: Record<string, string> = {};
  for (const f of readdirSync(path))
    if (f === 'project.json' || f.endsWith('.typed')) files[f] = readFileSync(join(path, f), 'utf8');
  return projectFrom(basename(path), files);
}
