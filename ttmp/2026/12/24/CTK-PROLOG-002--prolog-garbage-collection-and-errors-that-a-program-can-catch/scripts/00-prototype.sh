#!/usr/bin/env bash
# Make a copy of a commit with the prototype of this ticket in it, for the scripts of this folder. The checkout is not changed.
#   scripts/00-prototype.sh DIR && cd DIR && node --stack-size=4000 --conditions=ctk-source p7/10-….ts
# apps/prolog is the prototype, apps/prolog-base the app before it. Without the patch (PATCH=none): two copies of the app.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); dir=${1:?a directory that does not exist}
base=${BASE:-0fcee33}; patch=${PATCH:-$here/../sources/01-prototype.patch}
[ ! -e "$dir" ] || { echo "$dir exists" >&2; exit 1; }
mkdir -p "$dir"
git -C "$root" archive "$base" -- . ":!ttmp" | tar -x -C "$dir"
cp -a "$root/node_modules" "$dir/node_modules"
for app in "$dir"/apps/* "$dir"/packages/*; do rel=${app#"$dir"/}; [ -d "$root/$rel/node_modules" ] && cp -a "$root/$rel/node_modules" "$app/" || true; done
cp -a "$dir/apps/prolog" "$dir/apps/prolog-base"
sed -i 's/ctk-prolog"/ctk-prolog-base"/' "$dir/apps/prolog-base/package.json"
cd "$dir" && git init -q . && git add -A apps/prolog && git -c user.name=x -c user.email=x@x commit -qm base
[ "$patch" = none ] || git apply "$patch"
mkdir p7 && cp "$here"/*.ts p7/
pwd
