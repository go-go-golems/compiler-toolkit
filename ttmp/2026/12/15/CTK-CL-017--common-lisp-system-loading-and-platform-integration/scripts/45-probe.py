"""Qualify the SBCL core, process accounting and worker protocol under Gate."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import subprocess
import sys

def finish(p):
    _, status, usage = os.wait4(p.pid,0)
    p.returncode = os.waitstatus_to_exitcode(status)
    assert p.returncode == 0 and usage.ru_maxrss > 0, p.returncode

def command(path, args, expected):
    child = subprocess.Popen(['sbcl',*args], cwd=path, text=True,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    child.stdin.write('MORE\n')
    child.stdin.close()
    text = child.stdout.read().strip()
    finish(child)
    print(text)
    assert expected in text, expected

with TemporaryDirectory(prefix='cl-image-') as name:
    path = Path(name)
    (path/'init.lisp').write_text('''
(defvar *state* 42)
(defun resumed ()
  (format t "~&RESTORED ~D ~A~%" (incf *state*) (read-line))
  (finish-output) (sb-ext:exit))
(format t "~&SAVING ~D ~A~%" *state* (read-line))
(finish-output)
(sb-ext:save-lisp-and-die "state.core" :toplevel #'resumed)
''')
    opts = ['--noinform','--no-sysinit','--no-userinit','--disable-debugger']
    command(path,[*opts,'--script','init.lisp'],'SAVING 42 MORE')
    command(path,['--core','state.core',*opts],'RESTORED 43 MORE')
    print('core bytes', (path/'state.core').stat().st_size)
    print('wait4 per-process maximum RSS supported')
