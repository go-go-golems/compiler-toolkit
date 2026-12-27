---
Title: Xe-LP compiler work log
Ticket: CTK-GPU-001
DocType: log
Status: active
---

# Implementation notes

> ok, and then study mesa's source code and NIR and Intel form and all the compiler optimizations and lowering analysis and all that and their fundamental and CS theory and then port them to github.com/go-go-golems/compiler-toolkit and have that be our compiler

Started from 658cdd1bbe8206438525c3fec8d94cb762dc866f. Inspected Mesa 25.3.0. Chose one straight-line compute profile and kept the effect boundary explicit. The target is Xe-LP. The branch leaves every existing compiler in place.

The initial partial workspace had no cached types ("npm install --offline" reported ENOTCACHED). The complete signed source tree matched the upstream tree and npm ci --ignore-scripts succeeded. The ticket was written manually because docmgr was unavailable. The command "npm run -s gate -- hosts" failed with "Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf". No full local suite or CI rerun.
