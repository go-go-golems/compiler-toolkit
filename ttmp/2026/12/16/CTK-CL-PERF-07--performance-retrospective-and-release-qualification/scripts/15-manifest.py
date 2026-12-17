"""Content manifest of compiler inputs, fixtures and ticket instruments.

From the repository root. The Git tree ID binds every filename, mode and
content recursively. Companion tables name Gate snapshots, raw file SHA-256
digests and the staged distributions actually measured. Only the historical
revisions (including the side branches merged here) and Git are needed.
"""
from pathlib import Path
from subprocess import check_output

ticket = 'ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification'
baseline, candidate = 'ab414dc', 'e544e74'
compiler = ['package.json', 'package-lock.json', 'LICENSE']
for name in ('apps/common-lisp', 'packages/run', 'packages/toolkit', 'packages/mid', 'packages/backend', 'packages/rv32'):
    compiler.extend([name + '/src', name + '/package.json'])
compiler.extend(['apps/common-lisp/' + item for item in (
    'scripts', 'lib', 'examples/counter.lisp', 'examples/event-report', 'docs/install.md')])

records = []


def group(rev, owner, use, paths):
    commit = check_output(['git','rev-parse',rev+'^{commit}'],text=True).strip()
    raw = check_output(['git','ls-tree','-z',commit,'--',*paths])
    found = set()
    for item in raw.decode().split('\0'):
        if item:
            meta, path = item.split('\t')
            mode, kind, digest = meta.split()
            found.add(path)
            records.append((owner,use,commit,path,kind,digest))
    assert found == set(paths), (owner, found ^ set(paths))


def instruments(rev, tag, path):
    group(rev, tag, 'workload and Gate declarations', [path+'/scripts',path+'/gate'])


def additions(rev, tag, pfx):
    # The implementing commit also identifies files in an earlier working snapshot.
    files = check_output(['git','ls-tree','-r','--name-only',rev,'--',ticket+'/scripts',ticket+'/gate'],text=True)
    matches = [f for f in files.splitlines() if Path(f).name.startswith(pfx)]
    assert matches
    group(rev, 'PERF-07', tag, matches)


group(baseline,'CL','original release source',compiler)
group(candidate,'CL','integrated release source',compiler)
group(candidate,'Gate','qualification and measurement',[
    '.gate.d','tools/gate','tools/bench/uu.sh','tools/uu/timed.sh','tools/uu/calib.c',
    'apps/common-lisp/test','packages/run/test','apps/match/src'])
# The pinned third-party archive names, byte counts and SHA-256 digests are
# in CL-017. No source or image is fetched by this offline reader.
group(candidate,'CL-017','third-party releases',[
    'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/01-systems.json'])
for identifier, path in [
    ('CL-014C','ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output'),
    ('CL-015','ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch'),
    ('CL-016','ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation'),
    ('CL-017','ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration'),
    ('CL-018','ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification'),
    ('CL-022','ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp'),
    ('CL-023','ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime'),
    ('RET6','ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients'),
    ('PERF-01','ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution'),
    ('PERF-02','ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions'),
    ('PERF-03','ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units'),
    ('PERF-04','ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services'),
    ('PERF-05','ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection'),
    ('PERF-06','ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup'),
    ('PERF-07','ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification'),
]:
    instruments(candidate,identifier,path)
group('bbaaf7c','PERF-01','reused one-worker answer oracle',[
    'ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py'])
additions('bbaaf7c','composition and release permutations',('20-','21-','22-','78-','80-'))
additions('60420fe','allocation and suspension',('24-','81-'))
additions('5e21335','local function visibility',('30-','31-'))
additions('6c435cd','residency controls',('40-','41-','79-'))
additions('a02cbd7','application service',('50-','82-'))
additions('de9cb0b','scanner and initial capacity',('52-','83-'))
additions('4cd6823','preparation before service',('52-','53-','83-','85-'))
additions('b45cc69','service worker reused by GC-01',('52-','83-'))
additions('3c0dc12','stack selection census',('18-','87-'))
additions('23216db','stack dispatch census',('18-','19-','87-'))
additions('dff0225','service harness used by PERF-08',('50-ctk','50-drive'))

if __name__ == '__main__':
    print('owner','use','commit','path','object','git_oid',sep='\t')
    for row in records:
        print(*row,sep='\t')
