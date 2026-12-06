#!/usr/bin/env -S python3 -I
# 10-ko-cc.py — a clang that runs an edited LLVM middle-end pipeline (CTK-014 knockouts). Stands in for clang in any
# build (CC=…, CLANG=…): each C source is compiled in three steps,
#   1. clang ARGS -c -emit-llvm -Xclang -disable-llvm-passes SRC -o pre.bc   (the front end: O2-shaped IR, no passes)
#   2. opt-18 -passes="$KO_PIPELINE" pre.bc -o post.bc                        (the middle end, edited)
#   3. clang ARGS -c -Xclang -disable-llvm-passes post.bc -o OUT.o           (the back end with the same options)
# then, without -c, clang links the objects with the remaining arguments. With KO_PIPELINE unset or empty it is clang.
# KO_PIPELINE='default<O2>' reproduces clang -O2 (13-ko-pipeline.py check verifies that the objects are identical).
#   KO_PIPELINE='…' KO_CLANG=clang-18 KO_OPT=opt-18 10-ko-cc.py CLANG-ARGS…
#   KO_PIPELINE_FILE=FILE      read the pipeline from FILE instead
#   KO_OPT_ARGS='…'            extra opt arguments (e.g. -print-after-all -filter-print-funcs=f), stderr to
#   KO_OPT_LOG=FILE            (appended), for trace-repl captures
#   KO_KEEP=DIR                keep pre.bc/post.bc of each source in DIR (named after the output)
#   KO_SKIP_SRC=TEXT           plain clang for sources whose path contains TEXT (e.g. apps/c/libc)
import os, shlex, subprocess, sys, tempfile

clang = os.environ.get('KO_CLANG', 'clang-18')
opt = os.environ.get('KO_OPT', 'opt-18')
pipeline = os.environ.get('KO_PIPELINE', '')
if not pipeline and os.environ.get('KO_PIPELINE_FILE'):
    pipeline = open(os.environ['KO_PIPELINE_FILE']).read().strip()
args = sys.argv[1:]

def run(cmd, **kw):
    r = subprocess.run(cmd, **kw)
    if r.returncode:
        sys.stderr.write('ko-cc: failed: ' + ' '.join(shlex.quote(c) for c in cmd) + '\n')
        sys.exit(r.returncode)

# options whose value is the next argument
WITH_VALUE = {'-o', '-I', '-D', '-U', '-include', '-imacros', '-MF', '-MT', '-MQ', '-isystem', '-iquote', '-idirafter',
              '-x', '-Xclang', '-Xlinker', '-target', '-arch', '-L', '-l', '-z', '-T', '-u', '-e'}
PASS_THROUGH = {'-E', '-S', '-M', '-MM', '-emit-llvm', '--version', '-v', '-###', '-dumpversion', '-dumpmachine'}
if not pipeline or any(a in PASS_THROUGH for a in args):
    os.execvp(clang, [clang] + args)

sources, rest, out, compile_only = [], [], None, False
i = 0
while i < len(args):
    a = args[i]
    if a in WITH_VALUE and i + 1 < len(args):
        if a == '-o':
            out = args[i + 1]
        else:
            rest += [a, args[i + 1]]
        i += 2
        continue
    if a == '-c':
        compile_only = True
    elif not a.startswith('-') and a.endswith(('.c', '.i')) and os.path.isfile(a):
        sources.append(a)
    else:
        rest.append(a)
    i += 1
skip = os.environ.get('KO_SKIP_SRC')
if not sources or (skip and any(skip in os.path.abspath(s) for s in sources)):
    os.execvp(clang, [clang] + args)
if compile_only and len(sources) > 1 and out:
    sys.stderr.write('ko-cc: -c with several sources and -o\n'); sys.exit(2)

# the back end does not need preprocessor or dependency options
def backend_args(rest):
    r, i = [], 0
    while i < len(rest):
        a = rest[i]
        if a in ('-I', '-D', '-U', '-include', '-imacros', '-MF', '-MT', '-MQ', '-isystem', '-iquote', '-idirafter'):
            i += 2; continue
        if a.startswith(('-I', '-D', '-U', '-W', '-MD', '-MMD', '-MP', '-std=')) and a not in ('-W',):
            i += 1; continue
        r.append(a); i += 1
    return r

tmp = tempfile.mkdtemp(prefix='ko-cc.')
keep = os.environ.get('KO_KEEP')
objs = []
for src in sources:
    base = os.path.splitext(os.path.basename(src))[0]
    obj = out if (compile_only and out) else (os.path.splitext(src)[0] + '.o' if compile_only else os.path.join(tmp, base + '.o'))
    pre, post = os.path.join(tmp, base + '.pre.bc'), os.path.join(tmp, base + '.post.bc')
    run([clang] + rest + ['-Wno-unused-command-line-argument', '-c', '-emit-llvm', '-Xclang', '-disable-llvm-passes', src, '-o', pre])
    optcmd = [opt, '-passes=' + pipeline] + shlex.split(os.environ.get('KO_OPT_ARGS', '')) + [pre, '-o', post]
    log = os.environ.get('KO_OPT_LOG')
    if log:
        with open(log, 'ab') as f:
            run(optcmd, stderr=f)
    else:
        run(optcmd)
    run([clang] + backend_args(rest) + ['-Wno-unused-command-line-argument', '-c', '-Xclang', '-disable-llvm-passes', post, '-o', obj])
    if keep:
        os.makedirs(keep, exist_ok=True)
        stem = os.path.join(keep, os.path.basename(obj))
        os.replace(pre, stem + '.pre.bc'); os.replace(post, stem + '.post.bc')
    objs.append(obj)
if not compile_only:
    run([clang] + rest + objs + (['-o', out] if out else []))
for f in os.listdir(tmp):
    os.unlink(os.path.join(tmp, f))
os.rmdir(tmp)
