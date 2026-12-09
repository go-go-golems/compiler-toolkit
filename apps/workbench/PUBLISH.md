# Publishing the workbench to slop

The built page lives on slop as a static site: store `ctk`, mounted on slop.yolo.scapegoat.dev's static host.
Live at **https://site.slop.yolo.scapegoat.dev/ctk/** (a one-file site: the built `workbench-full.html` as
`index.html`; it 308-redirects from `/ctk` to `/ctk/`).

```sh
# 1. Build the page (the full one, with the WAD inside; about 20 MB)
npm run build -w apps/workbench -- --full

# 2. Stage it as index.html (the folder is what gets pushed; any empty scratch dir works)
rm -rf /tmp/ctk-publish && mkdir -p /tmp/ctk-publish
cp apps/workbench/dist/workbench-full.html /tmp/ctk-publish/index.html

# 3. Push it (store `ctk`; only changed bytes travel, so a rebuild that barely changed is cheap)
slop push /tmp/ctk-publish --store ctk -m "workbench-full $(date -u +%F)"

# 4. Verify
curl -s -o /dev/null -w "%{http_code} %{size_download} %{content_type}\n" -L https://site.slop.yolo.scapegoat.dev/ctk/
# expect: 200 20112962 text/html; charset=utf-8  (size = the file's, see ls -l dist/workbench-full.html)
```

## First-time setup (already done 2026-12-09; only needed on a new server)

```sh
slop store new ctk                                          # the store the site lives in
slop mount set site.slop.yolo.scapegoat.dev /ctk ctk        # the static host serves it
slop grant set ctk @guest view                              # a static host serves guests only
```

## Notes

- `slop push` with no `--store` names the store after the folder, hence `--store ctk`; the tree is replaced, so
  push a folder holding exactly the files the site should serve.
- The static host refuses to serve the store without `@guest view`; the mount command prints this hint when the
  grant is missing.
- Republishing is just steps 1–3: the mount, the grant and the store persist. An unchanged tree makes no snapshot,
  so reruns are free.
- `slop help deploying-apps` is the full background: refs, snapshots, mounts, grants.
