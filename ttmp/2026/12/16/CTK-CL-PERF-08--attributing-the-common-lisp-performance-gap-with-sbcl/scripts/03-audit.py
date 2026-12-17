"""Replay the two uninstrumented campaigns as independent, paired studies."""
from hashlib import sha256
from pathlib import Path
from subprocess import check_output
from statistics import median
import runpy
import sys

here = Path(__file__).resolve().parent
src = here.parent/'sources'
day = here.parents[1]
earlier = day/'CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts'
receipt = runpy.run_path(str(earlier/'13-audit.py'))['receipt']
reader = here/'02-read.py'
decode = runpy.run_path(str(reader))


def replay(path, suffix, option):
    result = check_output([sys.executable,'-B',reader,path,option])
    assert result == path.with_suffix(suffix).read_bytes(),path
    return sha256(result).hexdigest()


def main():
    for arch in ('x64','arm64'):
        probe = src/f'00-probe-{arch}.txt'
        assert 'its items passed' in probe.read_text()
        raw = src/f'01-census-{arch}.txt'
        print('census',arch,replay(raw,'.work.txt','--work'),sep='\t')
    signatures, data = set(), {}
    for case in ('files','replicate'):
        raw = src/f'clperf08-{case}.jsonl'
        line = receipt(raw,raw.with_suffix('.log'),str(reader.relative_to(day)),[],raw.with_suffix('.tsv'))
        print('timing',*line,sep='\t')
        print('pairs',case,replay(raw,'.pairs.tsv','--pairs'),sep='\t')
        print('work',case,replay(raw,'.work.txt','--work'),sep='\t')
        first,workers = decode['read'](raw)
        decode['audit'](first,workers)
        print('image',case,first['build']['image'],sep='\t')
        signatures.add((first['build']['source'],first['file']))
        for worker in workers:
            k = case,worker['rotation'],worker['choice']
            assert k not in data
            data[k] = decode['metrics'](worker)
    assert len(signatures)==1
    sample = src/'clperf08-samples.jsonl'
    print('diagnostic',*receipt(sample,sample.with_suffix('.log'),
          str((here/'04-read.py').relative_to(day)),[],sample.with_suffix('.tsv')),sep='\t')
    print('candidate','control','metric','pairs','low','median','high','faster_or_fewer','equal','slower_or_more',sep='\t')
    for control,candidate in [('vm','entry'),('vm','selected'),('entry','both'),('vm','both')]:
        keys = sorted((c,i) for c,i,policy in data if policy==control)
        for metric in list(next(iter(data.values())))[3:]:
            differences = [data[c,i,candidate][metric]-data[c,i,control][metric] for c,i in keys]
            print(candidate,control,metric,len(keys),min(differences),median(differences),max(differences),
                  sum(x<0 for x in differences),differences.count(0),sum(x>0 for x in differences),sep='\t')


if __name__ == '__main__':
    main()
