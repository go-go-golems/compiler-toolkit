// Use the repository's archive identities and verified extractor on fresh runners.
import { fetchProject } from '../../../../../../apps/c/realworld/fetch.ts';
import { loadProject } from '../../../../../../apps/c/realworld/manifest.ts';

const project = loadProject('sqlite');
if (project.m.version !== '3.54.1') throw Error('review the SQLite binding against the new source');
for (const line of fetchProject(project).log) console.log(line);
