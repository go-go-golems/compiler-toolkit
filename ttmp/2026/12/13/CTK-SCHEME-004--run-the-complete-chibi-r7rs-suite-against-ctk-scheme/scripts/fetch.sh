#!/bin/bash
set -eu
root=$(node --input-type=module -e 'import {thirdParty} from "./apps/wasm/src/spec/data.ts"; console.log(thirdParty())')
mkdir -p "$root"
if test -f "$root/$1/source.tgz"; then exit 0; fi
temp=$(mktemp -d "$root/.chibi-XXXXXXXX")
curl -fsSL "https://codeload.github.com/ashinn/chibi-scheme/tar.gz/$2" -o "$temp/source.tgz"
echo "$3  $temp/source.tgz" | sha256sum -c -
mv -T "$temp" "$root/$1"
