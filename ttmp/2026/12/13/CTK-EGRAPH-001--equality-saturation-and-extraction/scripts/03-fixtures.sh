#!/bin/sh
# Run from the repository root. Keep all external Rust dependencies out of the checkout.
set -eu
project=$(dirname "$0")/02-egg
build=$(mktemp -d)
echo "Rust build directory: $build" >&2
CARGO_HOME="$build/home" cargo run --locked --manifest-path "$project/Cargo.toml" --target-dir "$build/target" < "$project/input.txt"
