"""Single worker protocol, three fresh processes per implementation and rotation.
Only the Gate timing wrapper requests the clocks. Correctness uses the same inputs.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import re
import shutil
import subprocess
import sys
import time

here = Path(__file__).resolve().parent
pinned = Path(sys.argv[1]).resolve()
trial = sys.argv[2]
timed = trial == 'measure'
label, commit = sys.argv[3:] if timed else ('check', 'local')
engines = ['vm','native','selected','sbcl']
source = ['package','ops','reader']

def clock():
    return time.perf_counter_ns() if timed else 0

def emit(meta, phase, **data):
    print(json.dumps({**meta,'phase':phase,**data}, separators=(',',':')),flush=True)

def stage(root):
    # Reuse the pinned make-asdf.sh input order for SBCL. CTK reads this
    # same distribution in its own bootstrap with its explicit port.
    tree = root/'cl-asdf'
    shutil.copytree(pinned/'cl-asdf',tree)
    script = (tree/'make-asdf.sh').read_text()
    parts = [file for key in ('header_lisp','driver_lisp','defsystem_lisp')
             for file in re.search('^'+key+'="([^"]+)"',script,re.M).group(1).split()]
    (root/'asdf.lisp').write_bytes(b''.join((tree/file).read_bytes() for file in parts))
    shutil.copytree(here/'sample', root/'sample')
    shutil.copyfile(here/'46-protocol.lisp',root/'46-protocol.lisp')
    if timed:
        (root/'measure').touch()
    # FILE-WRITE-DATE has one-second granularity. Give source, generated
    # files and the final edit strictly increasing stamps with no sleeps.
    epoch = int((root/'asdf.lisp').stat().st_mtime)
    for f in (root/'sample').iterdir():
        os.utime(f,(epoch-2,epoch-2))
    return epoch

class Worker:
    def __init__(self, root, engine, role, rotation, order):
        self.engine, self.role, self.root = engine, role, root
        self.info = dict(commit=commit,label=label,engine=engine,role=role,rotation=rotation,order=order)
        if engine == 'sbcl':
            opts = ['--noinform','--no-sysinit','--no-userinit','--disable-debugger']
            command = ['sbcl',*(['--core','sample.core']+opts if role=='restore' else
                opts+['--script',str(here/'46-sbcl.lisp')])]
        else:
            command = ['node','--conditions=ctk-source','--stack-size=4000',str(here/'46-ctk.mjs'),engine,role,trial,str(root)]
        start = clock()
        self.p = subprocess.Popen(command,cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        try:
            version, = self.read('READY')
            self.info['version'] = version
            emit(self.info,'ready',wall_us=(clock()-start)/1000)
        except BaseException:
            self.finish()
            raise

    def read(self, op):
        for line in self.p.stdout:
            if not line.startswith('PACKET '):
                print(self.engine, line.rstrip(),file=sys.stderr)
                continue
            _, command, *parts = line.strip().split()
            assert op==command,(op,line)
            return parts
        raise RuntimeError((self.info,op,'worker quit early'))

    def write(self, text):
        self.p.stdin.write(text+'\n')
        self.p.stdin.flush()

    def run(self, op, phase, expected=0, compiles=(), loads=()):
        start = clock()
        self.write(op)
        parts = self.read(op)
        elapsed = clock()-start
        timing = dict(wall_us=elapsed/1000,cpu_us=int(parts[0]))
        if op=='BOOT':
            assert parts[1]=='3.3.7.3',parts
            emit(self.info,phase,asdf=parts[1],**timing)
            return
        cpu,allocated,result,*actions = parts
        assert int(result)==expected,(self.info,phase,result,expected)
        stats = json.loads(actions.pop()) if self.engine!='sbcl' else {'bytes_consed':int(allocated)}
        if self.engine not in ('sbcl','vm') and op!='LOAD':
            assert stats['native_invocations']>0,(op,stats)
        if self.engine=='vm':
            assert stats['linked']==stats['native_invocations']==0,stats
        if self.role=='restore' and phase=='first' and self.engine in ('entry','functions','application'):
            assert stats['linked_before']==0 and stats['linked']==1,stats
        if self.role=='restore' and phase=='repeat' and self.engine=='application':
            assert stats['linked_before']==stats['linked'] and stats['native_invocations']==0,stats
        actions = [a.split('/') for a in actions]
        details = {}
        for code,allowed,kind in [('C',compiles,'compile'),('L',loads,'load')]:
            observed = [n for k,n,_ in actions if k==code]
            assert observed==list(allowed),(self.info,phase,actions,allowed)
            details[kind+'_actions'] = observed
            details[kind+'_cpu_us'] = sum(int(t) for k,_,t in actions if k==code)
        emit(self.info,phase,result=int(result),**timing,**details,**stats)
        return elapsed

    def finish(self, save=False):
        start = clock()
        if self.p.returncode is None:
            try:
                self.write('SAVE' if save else 'END')
            except BrokenPipeError:
                pass
        try: self.p.stdin.close()
        except BrokenPipeError: pass
        trailer = self.p.stdout.read()
        _,status,usage = os.wait4(self.p.pid,0)
        self.p.returncode = os.waitstatus_to_exitcode(status)
        assert self.p.returncode == 0,(self.info,self.p.returncode,trailer)
        details = dict(peak_rss_kib=usage.ru_maxrss,minor_faults=usage.ru_minflt,major_faults=usage.ru_majflt,
                       process_cpu_us=round(1e6*(usage.ru_utime+usage.ru_stime)) if timed else 0)
        if save:
            details.update(save_to_exit_us=(clock()-start)/1000,image_bytes=(self.root/'sample.core').stat().st_size)
        emit(self.info,'finish',**details)

    def series(self, initial, increment=1):
        # At least 100 ms of wall time makes a 1 ms scheduler disturbance
        # at most 1% of a batch. Re-run the calibrated count independently.
        count = 1
        while True:
            expected = count*initial + increment*count*(count+1)//2
            elapsed = self.run(str(count),'calibrate',expected)
            initial += increment*count
            if not timed or elapsed>=100_000_000: break
            count *= 2
        expected = count*initial + increment*count*(count+1)//2
        self.run(str(count),'steady',expected)
        emit(self.info,'batch',calls=count)

def exercise(root,engine,rotation,order):
    epoch = stage(root)
    new = lambda role: Worker(root,engine,role,rotation,order)
    cold = new('cold')
    success = False
    try:
        cold.run('BOOT','bootstrap')
        cold.run('LOAD','cold',compiles=source,loads=source)
        cold.run('STEP','first',41)
        cold.run('STEP','second',42)
        success = True
    finally:
        cold.finish(save=success)
    products = [f for f in (root/'cache').rglob('*') if f.is_file()]
    artifacts = [f for f in products if f.suffix in ('.fasl','.ctkfasl')]
    assert sorted(f.stem for f in artifacts)==sorted(source),artifacts
    emit(cold.info,'artifacts',artifact_bytes=sum(f.stat().st_size for f in artifacts),
         cache_bytes=sum(f.stat().st_size for f in products))
    restored = new('restore')
    try:
        restored.run('STEP','first',43)
        restored.run('LOAD','repeat')
        restored.run('STEP','second',44)
        restored.series(44)
    finally:
        restored.finish()

    # Keep timestamps intact for the image. ASDF compares a loaded
    # component's remembered stamp to its product even on process resume.
    for f in products:
        os.utime(f,(epoch-1,epoch-1))
    warm = new('warm')
    try:
        warm.run('BOOT','bootstrap')
        warm.run('LOAD','warm',loads=source)
        warm.run('STEP','first',41)
        warm.run('LOAD','repeat')
        warm.run('STEP','second',42)
        provider = root/'sample/ops.lisp'
        provider.write_text(provider.read_text().replace('place 1)','place 2)'))
        os.utime(provider,(epoch,epoch))
        warm.run('LOAD','edit',compiles=source[1:],loads=source[1:])
        warm.run('STEP','edited-first',42)
        warm.run('STEP','edited-second',44)
        warm.series(44,2)
    finally:
        warm.finish()

if __name__ == '__main__':
    for rotation in range(len(engines) if timed else 1):
        order = engines[rotation:]+engines[:rotation] if timed else [trial]
        for i,engine in enumerate(order):
            with TemporaryDirectory(prefix='ctk-system-worker-') as name:
                exercise(Path(name),engine,rotation,i)
