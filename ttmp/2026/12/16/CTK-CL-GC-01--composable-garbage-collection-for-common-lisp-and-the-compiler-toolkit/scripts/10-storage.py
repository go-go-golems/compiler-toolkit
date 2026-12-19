"""Three adjacent interventions, plus the full selected representation vs baseline."""
from pathlib import Path
import runpy
import sys

here = Path(__file__).resolve().parent
comparison = runpy.run_path(str(here/'06-compare.py'))
design = runpy.run_path(str(here/'09-storage.py'))
comparisons = [('js','js-list'),('js-list','js-names'),('js-names','js-packed'),('js','js-names')]


if __name__ == '__main__':
    rows = list(comparison['workers'](Path(sys.argv[1]), design['arms']))
    if sys.argv[2:] == ['--pairs']:
        rows = [dict(candidate=b,**entry) for a,b in comparisons
                for entry in comparison['pairs'](rows,[(a,b)])]
    print(*rows[0],sep='\t')
    for row in rows:
        print(*map(comparison['summary']['base']['display'],row.values()),sep='\t')
