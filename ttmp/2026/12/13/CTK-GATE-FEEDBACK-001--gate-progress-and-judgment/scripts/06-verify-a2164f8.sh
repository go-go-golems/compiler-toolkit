#!/bin/sh
# Read-only comparison from the merged checkout. The job cutoff is 2026-12-13T23:49:24Z.
set -e
ssh -o BatchMode=yes manuel@uu.local 'cd ctk-uu/gated && python3 -' <<'PY'
import sqlite3
db = sqlite3.connect("file:state/gate.db?mode=ro", uri=True)
db.execute("attach database 'file:backups/pre-a2164f8-20261213T2347Z/gate.db?mode=ro' as old")
for sql in [
    "pragma main.user_version",
    "select count(*) as missing from (select server,id from old.requests except select server,id from main.requests)",
    "select r.id,r.state from main.requests r left join old.requests o using(server,id) where o.state='active' or r.id='r5466'",
    "select j.id,j.host,j.state,j.end_kind,j.stop_reason from main.jobs j left join old.jobs o using(server,id) where o.state='running' or (j.started_at<=1797205764000 and coalesce(j.ended_at,1e15)>=1797205764000)",
    "select count(*) from main.judgments",
    "select r.id,r.state,r.verdict,substr(r.server_code,1,12),r.items_run,r.items_cached,r.finished_at-r.submitted_at,substr(j.verdict,1,48) from main.requests r left join main.judgments j on r.server=j.server and r.id=j.request where r.id='r5525'",
]:
    print(sql[:45],db.execute(sql).fetchall())
PY
for target in manuel@uu.local:ctk-uu manuel@bling.local:ctk-arm64; do
  echo "Checking deployed files on $target"
  rsync -naci --delete --exclude=node_modules/ --exclude=out/ tools/gate/ "$target/gated/app/tools/gate/"
done
