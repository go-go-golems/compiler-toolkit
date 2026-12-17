"""Replay installed-release measurements from the raw rows and their scheduler receipts.

python3 -B scripts/09-release.py jobs
python3 -B scripts/09-release.py levels
python3 -B scripts/09-release.py contrasts

Run from the ticket or use a qualified path. This script never launches the workloads.
"""
from pathlib import Path
from statistics import median
import runpy
import sys
from subprocess import check_output

here=Path(__file__).resolve().parent
src=here.parent/'sources'
day=here.parents[1]
readers = {'graph':here/'06-read.py','events':here/'07-read.py'}
common = runpy.run_path(str(readers['graph']))
receipt = runpy.run_path(str(common['stage']['old']/'13-audit.py'))['receipt']


def campaigns(kind):
    for suffix in ['','-reverse']:
        yield src/('clperf12-package-'+kind+suffix+'.jsonl')


def jobs(kinds):
    fields = 'label request snapshot head config gate host arch cpu timed_seconds records jsonl_sha256 tsv_sha256 auditor'.split()
    ids=set()
    for kind in kinds:
        source = readers[kind]
        snapshots=set()
        for raw in campaigns(kind):
            job = receipt(raw,raw.with_suffix('.log'),str(source.relative_to(day)),[],raw.with_suffix('.tsv'))
            assert job[1] not in ids
            ids.add(job[1])
            snapshots.add((job[2],job[3],job[4]))
            for phase in ['builds','pairs'] + (['setup'] if kind=='events' else []):
                expected = raw.with_name(raw.stem+'-'+phase+'.tsv').read_bytes()
                assert check_output([sys.executable,'-B',source,raw,phase])==expected,(kind,phase)
            yield dict(zip(fields,job))
        assert len(snapshots)==1


def rows(kind):
    read = common['graph'] if kind=='graph' else runpy.run_path(str(readers[kind]))['events']
    batches=[]
    for raw in campaigns(kind):
        batch = list(read(raw))
        # Retain order matching within each independent installation.
        offset = len({x['rotation'] for x in batches})
        for r in batch:
            r['rotation']+=offset
            r['ping_fraction_pct']=100*r['ping_ms']/r['block_ms']
            batches.append(r)
    return batches


common_metrics = ['ready_ms','block_ms','cpu_ms','ping_ms','ping_fraction_pct',
                  'peak_mib','process_cpu_ms','process_ms','code_bytes','collections',
                  'entries','services','fast','stack','stackPeers','stackResumes','stackPublished','stackScans','misses']
metrics = {
    'graph':['first_ms','vm','invocations','words_in','words_out','allocations','consed','first_links','linked'],
    'events':['ready_plus_block_ms','report_ms','median_us','p95_us','p99_us','max_us','req_s',
              'marked','marked_pct_time','marked_median_us','unmarked_median_us','first_half_median_us',
              'last_half_median_us','instructions_per_request','calls_per_request','invokes_per_request',
              'words_in_per_request','words_out_per_request','allocations_per_request','bytes_consed_per_request',
              'links','hits','stackServices']
}


def levels(kinds):
    for kind in kinds:
        samples=rows(kind)
        for arm in sorted({r['arm'] for r in samples}):
            group=[r for r in samples if r['arm']==arm]
            for metric in [*common_metrics,*metrics[kind]]:
                values=[r[metric] for r in group if r[metric] is not None]
                if values:
                    yield dict(workload=kind,arm=arm,key=metric,
                               n=len(values),minimum=min(values),median=median(values),maximum=max(values))


def contrasts(kinds):
    for kind in kinds:
        extra = 'integrated-stack' if kind=='graph' else 'integrated-hit'
        measures = ['first_ms'] if kind=='graph' else ['ready_plus_block_ms','p99_us']
        columns = ['ready_ms','block_ms','cpu_ms','ping_ms','peak_mib',*measures]
        for r in common['pairs'](rows(kind),extra,columns):
            yield dict(workload=kind,**r)


if __name__=='__main__':
    mode = sys.argv[1]
    kinds = sys.argv[2:] or list(readers)
    common['table']({'levels':levels,'contrasts':contrasts,'jobs':jobs}[mode](kinds))
