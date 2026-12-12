# Sourced by 04 and 07 after setting w and old.
sed -e "s|@go-go-golems/ctk-js|./copy/src/index.ts|" -e 's|\.\./.*/apps/js/src/profile.ts|./copy/src/profile.ts|' ttmp/2026/12/10/CTK-JS-017*/scripts/v8c-07-build-native.ts >"$w/build.ts"
export TMPDIR=$w CTK_THIRD_PARTY=$old/pinned CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$w/build.ts" "$w" "$old/pinned/react-ssr6.js" "$old/pinned/react-ssr.json"
valgrind --tool=callgrind --callgrind-out-file="$w/react-ssr6.cg" "$w/native/ctkc-wasi" "$w/react-ssr6.so" program >"$w/actual"
diff "$old/../sources/react-ssr200.stdout" "$w/actual"
