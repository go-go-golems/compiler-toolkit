import { emptySpec } from '@go-go-golems/ctk-workbench';

export function languageProject(id: string, language = 'scheme', file = 'main.scm') {
  const project = emptySpec(id);
  project.compile = { sources: [file], target: 'inspect', trace: ['*'], options: { language } };
  project.run.kind = 'selected';
  project.layout = 'lab';
  project.focus = { file };
  return project;
}
