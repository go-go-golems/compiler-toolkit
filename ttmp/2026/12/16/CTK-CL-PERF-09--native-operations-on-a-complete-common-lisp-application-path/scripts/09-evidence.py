"""Review recorded evidence without a compiler, network or benchmark invocation."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import runpy
from statistics import median

here = Path(__file__).resolve().parent
data = here.parent/'sources'
warm = runpy.run_path(str(here/'03-summary.py'))
cold = runpy.run_path(str(here/'08-startup-summary.py'))
service_rows = [warm['summarize'](w) for w in warm['audit'](data/'clperf09-ops.jsonl')]
startup_rows = list(cold['verify'](data/'clperf09-startup.jsonl'))
first = [json.loads((data/f'clperf09-{label}.jsonl').read_text().splitlines()[0])
         for label in ('ops','startup')]
assert first[0]['cohort']==first[1]['cohort']
for key in ('source','inputs'): assert first[0]['build'][key]==first[1]['build'][key]
print('Verified timing cohorts',len(first[0]['cohort']),'entries,',len(service_rows),'warm and',
      len(startup_rows),'first-use workers')

for label,rows in [('05',service_rows),('08',startup_rows)]:
    for paired in (False,True):
        path = data/(label+'-'+('paired' if paired else 'workers')+'.tsv')
        output = io.StringIO()
        with redirect_stdout(output):
            if not paired: warm['prior']['display'](rows,False)
            elif label=='05': warm['pairs'](rows)
            else: warm['pairs'](rows,[('chars','base'),('all','chars'),('all','base'),('all','vm')])
        assert output.getvalue()==path.read_text(),path
        print('Reproduced',path.name)


def logged(path,kind):
    prefix = '    | '+kind+' '
    return [line[len(prefix):] for line in path.read_text().splitlines() if line.startswith(prefix)]


reference = None
for arch in ('x64','arm64'):
    previous = None
    for study in ('03-work','04-miss'):
        result = {}
        for key,body in (line.split(' ',1) for line in logged(data/f'{study}-{arch}.txt','WORK')):
            counts = json.loads(body)
            del counts['dispatch']  # aggregate VM counts can vary across distinct image builds
            result[key] = counts
        assert len(result)==7
        if previous: assert result==previous
        previous = result
    if reference: assert result==reference
    reference = result
    misses, = logged(data/f'04-miss-{arch}.txt','GUARDS')
    assert len(json.loads(misses))==result['all']['misses']
    print('Reconciled',arch,'guard observations',result['all']['misses'],'misses')
print('Shared diagnostic counts, excluding cross-image VM dispatches')

for metric,rows in [('block_ms',service_rows),('first_ms',startup_rows),('compile_ms',startup_rows)]:
    values = {choice:median(r[metric] for r in rows if r['choice']==choice)
              for choice in ('base','chars','all','vm')}
    print(metric,'medians',values)
    print(metric,'all/base median change, %',100*(values['all']/values['base']-1))
    if values['vm']: print(metric,'all/vm median change, %',100*(values['all']/values['vm']-1))
