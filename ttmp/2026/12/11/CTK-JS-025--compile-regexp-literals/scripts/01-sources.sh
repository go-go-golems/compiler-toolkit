#!/bin/bash
set -eu
cd "$(dirname "$0")"
mkdir -p node_modules
for pair in semver:6.3.1 picomatch:4.0.4; do
  name=${pair%:*}
  mkdir -p node_modules/$name
  curl -fsSL https://registry.npmjs.org/$name/-/$name-${pair#*:}.tgz -o node_modules/$name.tgz
  sha256sum node_modules/$name.tgz
  tar -xzf node_modules/$name.tgz -C node_modules/$name --strip-components=1
done
