# 10-run-tests.py — upstream's tests/run-tests.py (the vetted MicroPython release's own test driver), run as
# `python3 -I 10-run-tests.py <the release's tests/ directory> <run-tests.py's arguments…>`.
#
# -I keeps the current directory and this script's directory out of sys.path; the release's tests/ directory is put
# back explicitly, since run-tests.py imports its sibling test_utils.py. Nothing else is imported from the download.
import os
import runpy
import sys

tests = os.path.abspath(sys.argv[1])
sys.path.insert(0, tests)
sys.argv = [os.path.join(tests, "run-tests.py")] + sys.argv[2:]
os.chdir(tests)
runpy.run_path(sys.argv[0], run_name="__main__")
