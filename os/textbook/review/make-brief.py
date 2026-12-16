# review/make-brief.py PART "slug slug" "earlier slug slug" -> review/<PART>-brief.txt
import sys, os, subprocess
part, slugs, earlier = sys.argv[1], sys.argv[2].split(), sys.argv[3].split()
t = open('review/newcomer-brief.txt').read()
have = [s for s in earlier if os.path.exists(f'chapters/{s}.md')]
missing = [s for s in earlier if s not in have]
e = (f"This review covers Part {part} only: " + ", ".join(f"chapters/{s}.md" for s in slugs) + ". You have read the earlier "
     "chapters once, a while ago. Refresh them by skimming " + ", ".join(f"chapters/{s}.md" for s in have) +
     ": for each, read its opening paragraph, its section headings, every sentence that contains a **bold** term, and its Key "
     "points, and nothing else. Treat what you skimmed as all you remember of them; do not read them further.")
if missing: e += " (" + ", ".join(missing) + " are not written yet; if this part leans on them, say what it assumed.)"
e += (" The book's glossary is harness/glossary.js plus glossary/*.js (term, spelling, chapter); use it only to see which "
      "chapter is supposed to define a term, never as an explanation.")
r = subprocess.run(['node', 'harness/review-prep.js', *slugs], capture_output=True, text=True).stdout
walks = sorted({f.rsplit('-', 1)[0] for f in os.listdir('harness/_figs') if '-walk-' in f and any(f.startswith(s) for s in slugs)})
figs = r.replace('\n', '\n  ') + ("\n  walkthrough frames: " + ", ".join(w + '-N.png' for w in walks) if walks else '')
t = t.replace('{EARLIER}', e).replace('{CHAPTER_FILES}', ' then '.join(f'chapters/{s}.md' for s in slugs))
t = t.replace('{FIGS}', 'listed per chapter below').replace('{SKETCHES}', 'in the per-chapter folders listed below')
t = t.replace('{NN}', f'part{part}')
t += ("\nThe rendered files for each chapter:\n  " + figs + "\n\nReport each chapter's findings under its own heading "
      "(## Chapter N), then one progression section for the part, which also covers what it assumes from the earlier parts.\n")
open(f'review/part{part}-brief.txt', 'w').write(t); print(t)
