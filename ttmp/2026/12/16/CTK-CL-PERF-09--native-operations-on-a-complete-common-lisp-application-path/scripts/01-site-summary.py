"""Locate candidate operators in the recorded PERF-08 profile without running Lisp."""
from pathlib import Path
import runpy

prior = Path(__file__).resolve().parents[2]/'CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl'
reader = runpy.run_path(str(prior/'scripts/02-read.py'))
data, _ = reader['read'](prior/'sources/01-census-x64.txt')
profile = reader['requests'](data['study'][0])['after']['profile']
names = ['SCHAR','SVREF','CHAR<=','CHAR=','CHAR<','CHAR>','CHAR>=','CHAR/=']
print('file', 'program', 'function', 'offset', 'instructions', *names, sep='\t')
for row in sorted(profile['rows'],key=lambda r:-r['vm']):
    values = [row['direct'].get(name,0) for name in names]
    if sum(values) or row['span']['file']==data['file']:
        print(row['span']['file'],row['program'],row['id'],row['span']['start'],row['vm'],*values,sep='\t')
