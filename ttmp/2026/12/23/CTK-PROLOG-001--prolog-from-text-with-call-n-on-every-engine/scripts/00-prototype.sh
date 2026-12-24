#!/usr/bin/env bash
# Make a copy of this checkout with the prototype of package P3 in it, for the scripts of this folder.
#   scripts/00-prototype.sh DIR && cd DIR && node --stack-size=4000 --conditions=ctk-source p3/02-goals.ts
# apps/prolog is the prototype, apps/prolog-base the app before it, apps/prolog-names the prototype with the check of a
# goal written in Prolog. The checkout itself is not changed.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel); dir=${1:?a directory that does not exist}
base=${BASE:-7bb2556}
[ ! -e "$dir" ] || { echo "$dir exists" >&2; exit 1; }
mkdir -p "$dir"
git -C "$root" archive "$base" | tar -x -C "$dir"
cp -a "$root/node_modules" "$dir/node_modules"
for app in "$dir"/apps/* "$dir"/packages/*; do rel=${app#"$dir"/}; [ -d "$root/$rel/node_modules" ] && cp -a "$root/$rel/node_modules" "$app/" || true; done
cp -a "$dir/apps/prolog" "$dir/apps/prolog-base"
sed -i 's/ctk-prolog"/ctk-prolog-base"/' "$dir/apps/prolog-base/package.json"
cd "$dir" && git init -q .
git apply "$here/../sources/02-prototype.patch"
cp -a apps/prolog apps/prolog-names
sed -i 's/ctk-prolog"/ctk-prolog-names"/' apps/prolog-names/package.json
sed 's#apps/prolog/#apps/prolog-names/#g' "$here/../sources/04-check-in-prolog.patch" | git apply
rm -rf .git
mkdir p3 && cp "$here"/*.ts p3/
pwd
