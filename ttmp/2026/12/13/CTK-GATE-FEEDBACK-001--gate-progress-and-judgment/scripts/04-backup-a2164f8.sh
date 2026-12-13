#!/bin/sh
# Record of the one-time pre-deployment backup. Requires the original directories.
set -e
ssh -o BatchMode=yes manuel@uu.local 'set -e; cd ctk-uu/gated; umask 077; mkdir -p backups; mkdir backups/pre-a2164f8-20261213T2347Z; cp -a app backups/pre-a2164f8-20261213T2347Z/app; cp -a state/scheduler.json backups/pre-a2164f8-20261213T2347Z/scheduler.json; cp -a state/lines backups/pre-a2164f8-20261213T2347Z/lines; python3 -' <<'PY'
import sqlite3
src=sqlite3.connect("file:state/gate.db?mode=ro", uri=True)
dst=sqlite3.connect("backups/pre-a2164f8-20261213T2347Z/gate.db")
src.backup(dst)
print('backup schema and requests',dst.execute('PRAGMA user_version').fetchone(),dst.execute("SELECT count(*) FROM requests").fetchone())
assert dst.execute('PRAGMA quick_check').fetchall()==[('ok',)]
print('backup quick_check ok')
print('active',dst.execute("select id,event from requests where state='active'").fetchall())
print('running',dst.execute("select id,host,family from jobs where state='running'").fetchall())
PY
ssh -o BatchMode=yes manuel@bling.local 'set -e; cd ctk-arm64/gated; umask 077; mkdir -p backups; mkdir backups/pre-a2164f8-20261213T2347Z; cp -a app backups/pre-a2164f8-20261213T2347Z/app; du -sh backups/pre-a2164f8-20261213T2347Z'
