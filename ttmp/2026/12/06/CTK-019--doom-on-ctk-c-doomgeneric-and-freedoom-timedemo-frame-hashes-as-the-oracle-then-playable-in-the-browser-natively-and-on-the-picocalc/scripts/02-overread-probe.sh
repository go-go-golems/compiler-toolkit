#!/usr/bin/env bash
# 02-overread-probe.sh — builds the reference (gcc -O2, as 01-reference.sh) with 02-overread-probe.c wrapped around
# R_GetColumn and R_DrawColumn, runs a timedemo, and lists the frames that draw from bytes past their texture data.
#   02-overread-probe.sh build
#   02-overread-probe.sh run NAME IWAD DEMO   → $OUT/run-NAME/{stdout,overreads.txt} (overreads.txt: one frame number per line)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
OUT=${OUT:-$tp/native/doom/probe}
case "${1:-}" in
build)
  # 01-reference.sh's build, then r_data.c and r_draw.c again with the renames, and the probe
  OUT=$OUT CFLAGS="-O2 -fsanitize=bounds" "$here/01-reference.sh" build >/dev/null
  ver=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$repo/apps/c/realworld/doom/manifest.json")
  src=$tp/doom-$ver/0/doomgeneric-e257a09527062bfb986b6e5e0780839b6cbd5b71/doomgeneric
  defs="-DDOOMGENERIC_RESX=320 -DDOOMGENERIC_RESY=200 -DNORMALUNIX -DLINUX -D_DEFAULT_SOURCE"
  cf="-O2 -fsanitize=bounds $(python3 -I -c 'import json,sys; print(" ".join(json.load(open(sys.argv[1])).get("flags", [])))' "$repo/apps/c/realworld/doom/manifest.json")"
  gcc $cf -w $defs -I"$src" -DR_GetColumn=R_GetColumn_doom -c "$src/r_data.c" -o "$OUT/obj/r_data.o"
  gcc $cf -w $defs -I"$src" -DR_DrawColumn=R_DrawColumn_doom -c "$src/r_draw.c" -o "$OUT/obj/r_draw.o"
  gcc $cf -w $defs -I"$src" -DZ_Malloc=Z_Malloc_doom -c "$src/z_zone.c" -o "$OUT/obj/z_zone.o"
  gcc $cf -w $defs -I"$src" -DW_CacheLumpNum=W_CacheLumpNum_doom -c "$src/w_wad.c" -o "$OUT/obj/w_wad.o"
  gcc -O2 -w $defs -I"$src" -c "$here/02-overread-probe.c" -o "$OUT/obj/probe.o"
  gcc $cf -o "$OUT/doom" "$OUT"/obj/*.o -lm
  echo "built $OUT/doom (probe)"
  ;;
run)
  OUT=$OUT "$here/01-reference.sh" run "$2" "$3" "$4" >/dev/null
  d=$OUT/run-$2
  # a frame's events are the lines before its `frame` line; r_plane.c's are left out: R_DrawPlanes reads a visplane's
  # top[-1], top[320], bottom[-1] and bottom[320], which are the struct's pad bytes (visplane_t's pad1-pad4), Doom's
  # own memory with the same layout in every build
  awk '/^overread/ { o = 1 } /^ubsan-bounds/ && !/^ubsan-bounds r_plane.c:/ { o = 1 } /^frame / { if (o) print $2; o = 0 }' "$d/stdout" >"$d/overreads.txt"
  echo "$d: $(grep -c '^frame ' "$d/stdout") frames, $(wc -l <"$d/overreads.txt") with an overread or an index out of bounds; $(grep '^final' "$d/stdout")"
  ;;
*) sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
