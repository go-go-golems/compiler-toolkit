#!/bin/sh
# Regenerate from the repository root with Racket 8.10. No changes to user collections.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
dir=${1:-$(mktemp -d)}
mkdir -p "$dir"
fetch() {
  path="$dir/$1"
  if ! test -d "$path/.git"; then
    git init -q "$path"
    git -C "$path" fetch -q --depth=1 "https://github.com/$2.git" "$3"
    git -C "$path" checkout -q --detach FETCH_HEAD
  fi
  test "$(git -C "$path" rev-parse HEAD)" = "$3"
}
fetch hosted-minikanren michaelballantyne/hosted-minikanren 867755c61acd064a07dfcfd0849b01a70f315bed
fetch syntax-spec-v2 michaelballantyne/syntax-spec 585bc855a785dade02767b328d8cb136e97329e8
fetch dep-threading lexi-lambda/threading e79cfe551740baf9f696f452d7507a6f2ed00a05
fetch dep-version samth/version-case 0e21bf92773196424ce2b5fc1aefeb61e1ffafb7
fetch dep-classes lexi-lambda/syntax-classes 4d64d35259d69ee8d5c90f475fe777c66d54c8fd
test -L "$dir/version-case" || ln -s dep-version/version-case-lib "$dir/version-case"
racket -S "$dir" -S "$dir/dep-threading/threading-lib" \
  -S "$dir/dep-classes/syntax-classes-lib" \
  "$here/03-fixtures.rkt" > "$dir/answers.json"
cp "$dir/answers.json" apps/minikanren/test/answers.json
