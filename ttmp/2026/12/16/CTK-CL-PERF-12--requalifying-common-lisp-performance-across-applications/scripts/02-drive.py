"""Verify all IDs on every engine, then compare complete sweeps with the same control traffic."""
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter_ns
import json
import os
import runpy
import subprocess
import sys

here = Path(__file__).resolve().parent
oracle = runpy.run_path(str(here/'02-answer.py'))
expected = json.loads((here.parent/'sources/02-answers.json').read_text())
base = ['node','--conditions=ctk-source','--stack-size=4000',str(here/'02-ctk.mjs')]
ref = ['sbcl','--noinform','--no-sysinit','--no-userinit','--disable-debugger','--script',str(here/'02-sbcl.lisp')]


def emit(record):
    print(json.dumps(record,separators=(',',':')),flush=True)


@contextmanager
def worker(cwd,command,trial,usage):
    measured = trial != 'check'
    if measured:
        start = perf_counter_ns()
    with subprocess.Popen(command,cwd=cwd,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as p:
        try:
            yield p, start if measured else None
        finally:
            p.stdin.close()
        assert p.stdout.read() == b''
        _, status, r = os.wait4(p.pid,0)
        p.returncode = os.waitstatus_to_exitcode(status)
        assert not p.returncode, (p.returncode, command)
        usage.update(peak_kib=r.ru_maxrss,faults=r.ru_minflt)
        if measured:
            usage.update(lifetime_ns=perf_counter_ns()-start,cpu_us=round(1e6*(r.ru_utime+r.ru_stime)))


def expect(p,prefix):
    line = p.stdout.readline()
    assert line.startswith(prefix), (line,prefix)
    return line[len(prefix):].strip()


def send(p,line):
    p.stdin.write(line)
    p.stdin.flush()


def prepare(root,name,sbcl,trial,driver=base):
    app = oracle['source'](name).encode('ascii')
    (root/'impact.lisp').write_bytes(app)
    proof = expected[name]
    assert proof['identity'] == oracle['identities'](name) and proof['rows'] == oracle['oracle'](name)
    if trial != 'check':
        (root/'measure').touch()
    flag = root/'compile'
    flag.touch()
    usage = {}
    with worker(root,ref if sbcl else [*driver,'build',trial],trial,usage) as (p,_):
        msg = expect(p,b'BUILD ')
        if sbcl:
            version, duration = msg.decode().split()
            build = dict(version=version)
            if trial != 'check':
                build['compile_us'] = int(duration)
        else:
            build = json.loads(msg)
    flag.unlink()
    image = root/('impact.fasl' if sbcl else 'impact.core')
    data = image.read_bytes()
    assert len(data) == build.get('bytes',len(data)) > 0
    return dict(artifact=sha256(data).hexdigest(),size=len(data),usage=usage,**build)


def stats(p,sbcl):
    send(p,b'STATS\n')
    line = expect(p,b'STATS ')
    if not sbcl:
        return json.loads(line)
    collections, consed, used, cpu, gc_cpu = map(int,line.split())
    return dict(collections=collections,consed=consed,live_bytes=used,cpu_us=cpu,gc_us=gc_cpu)


def commands(name,op):
    if op in ('SWEEP','PING'):
        total = expected[name]['identity']['sweep']
        return [(f"{op} 0\n".encode(),f"{total}\n".encode())]
    return [(f"{op} {r['module']}\n".encode(),oracle['response'](op,r)) for r in expected[name]['rows']]


def sweep(p,name,op,timed,repeat=1):
    pairs = commands(name,op)
    digest = sha256()
    samples = []
    if timed:
        start = perf_counter_ns()
    for _ in range(repeat):
        for cmd,want in pairs:
            if timed:
                t = perf_counter_ns()
            send(p,cmd)
            result = p.stdout.readline()
            if timed:
                samples.append(perf_counter_ns()-t)
            assert result == want,(name,cmd,result,want)
            digest.update(result)
    out = {} if not timed else dict(elapsed_ns=perf_counter_ns()-start,latency_ns=samples)
    checksum = digest.hexdigest()
    assert checksum == sha256(b''.join(v for _,v in pairs)*repeat).hexdigest()
    return dict(op=op,count=len(pairs)*repeat,sha256=checksum,**out)


def serve(root,name,trial,mode,position,repeat=1,driver=base):
    sbcl, timed = mode == 'sbcl', trial != 'check'
    usage, data = {}, {}
    with worker(root,ref if sbcl else [*driver,mode,trial],trial,usage) as (p,start):
        ready = expect(p,b'READY ')
        data['ready'] = dict(version=ready.decode()) if sbcl else json.loads(ready)
        if timed:
            data['ready_ns'] = perf_counter_ns()-start
        cmd, want = commands(name,'SWEEP')[0]
        send(p,cmd)
        assert p.stdout.readline() == want
        if timed:
            data['first_ns'] = perf_counter_ns()-start
        data['first'] = stats(p,sbcl)
        data['identities'] = sweep(p,name,'FULL',False)
        data['primer'] = sweep(p,name,'REPORT',False)
        data['blocks'] = blocks = []
        for op in (['SWEEP','PING'] if position % 2 else ['PING','SWEEP']):
            before = stats(p,sbcl)
            block = sweep(p,name,op,timed,repeat)
            after = stats(p,sbcl)
            blocks.append(dict(before=before,after=after,**block))
            if not sbcl:
                native = mode != 'vm'
                assert (after['instructions']>before['instructions'] or
                        after['native']['invocations']>before['native']['invocations']) == (op=='SWEEP')
                assert (after['native']['invocations']>before['native']['invocations']) == (native and op=='SWEEP')
                assert after['native']['linked'] == before['native']['linked']
        send(p,b'END\n')
        data['closed'] = end = json.loads(expect(p,b'END '))
        if not sbcl:
            assert end['liveBytes']==0 and end['linked']==end['released']
            assert (end['linked']>0)==(mode!='vm')
    return dict(usage=usage,**data)


def execute(trial,subset,label='check',commit='working-tree'):
    assert trial in ('check','pilot') and subset in ('ctk','sbcl','all')
    for name in (expected if trial == 'check' else ['modules']):
        for sbcl in [False,True]:
            if subset!='all' and sbcl!=(subset=='sbcl'):
                continue
            with TemporaryDirectory(prefix='cl-impact-') as tmp:
                root = Path(tmp)
                build = prepare(root,name,sbcl,trial)
                modes = ['sbcl'] if sbcl else ['vm','entry','group']
                for i,mode in enumerate(modes):
                    data = serve(root,name,trial,mode,i)
                    assert build['version']==data['ready']['version']
                    assert data['identities']['sha256']==expected[name]['identity']['full']
                    row = dict(name=name,trial=trial,engine=mode,label=label,commit=commit,
                               inputs=expected[name]['identity'],build=build,**data)
                    if trial=='check':
                        print('IMPACT',name,mode,build['version'],build['size'],data['identities'],
                              data['blocks'][0]['sha256'],data['closed'],flush=True)
                    else:
                        emit(row)


if __name__ == '__main__':
    execute(*sys.argv[1:])
