#!/usr/bin/env bash
# 01-reference.sh — CTK-019's reference build of Doom: doomgeneric (the pinned commit of apps/c/realworld/doom's
# manifest) and our headless layer, compiled natively by gcc -O2 (x86-64, LP64, glibc), and its timedemo runs.
# A native build of a vetted, pinned release (CTK-011's rule of 2026-12-06). Fetch first:
#   (cd apps/c && node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts fetch doom)
#
#   01-reference.sh build [EXTRA_CFLAGS...]       build into $OUT (default $CTK_THIRD_PARTY/native/doom/gcc)
#   01-reference.sh run NAME IWAD DEMO [ARGS...]  run `-iwad IWAD -timedemo DEMO -nogui ARGS` in a fresh directory
#                                                 $OUT/run-NAME (the WAD linked in); stdout, stderr and status kept
# Variables: CTK_THIRD_PARTY (default: _third_party beside the worktree), OUT, CC (default gcc), CFLAGS (default -O2).
# The manifest's `flags` (how the authors mean the code: -fwrapv, -fwrapv-pointer) are added to CFLAGS, as ctk-c gets them.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
ver=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$repo/apps/c/realworld/doom/manifest.json")
ext=$tp/doom-$ver
src=$ext/0/doomgeneric-e257a09527062bfb986b6e5e0780839b6cbd5b71/doomgeneric
wads=$ext/1/freedoom-0.13.0
OUT=${OUT:-$tp/native/doom/gcc}
CC=${CC:-gcc}
CFLAGS="${CFLAGS:--O2} $([ "${NOFLAGS:-}" ] || python3 -I -c 'import json,sys; print(" ".join(json.load(open(sys.argv[1])).get("flags", [])))' "$repo/apps/c/realworld/doom/manifest.json")"
SRCS="dummy am_map doomdef doomstat dstrings d_event d_items d_iwad d_loop d_main d_mode d_net f_finale f_wipe g_game hu_lib hu_stuff info i_cdmus i_endoom i_joystick i_scale i_sound i_system i_timer memio m_argv m_bbox m_cheat m_config m_controls m_fixed m_menu m_misc m_random p_ceilng p_doors p_enemy p_floor p_inter p_lights p_map p_maputl p_mobj p_plats p_pspr p_saveg p_setup p_sight p_spec p_switch p_telept p_tick p_user r_bsp r_data r_draw r_main r_plane r_segs r_sky r_things sha1 sounds statdump st_lib st_stuff s_sound tables v_video wi_stuff w_checksum w_file w_main w_wad z_zone w_file_stdc i_input i_video doomgeneric"

case "${1:-}" in
build)
  shift
  [ -d "$src" ] || { echo "no $src: fetch first" >&2; exit 1; }
  mkdir -p "$OUT/obj"
  defs="-DDOOMGENERIC_RESX=320 -DDOOMGENERIC_RESY=200 -DNORMALUNIX -DLINUX -D_DEFAULT_SOURCE"
  objs=()
  for s in $SRCS; do
    $CC $CFLAGS "$@" -w $defs -I"$src" -c "$src/$s.c" -o "$OUT/obj/$s.o" &
    objs+=("$OUT/obj/$s.o")
    while [ "$(jobs -r | wc -l)" -ge 4 ]; do wait -n; done
  done
  wait
  $CC $CFLAGS "$@" -w $defs -I"$src" -c "$repo/apps/c/realworld/doom/doomgeneric_ctk_headless.c" -o "$OUT/obj/headless.o"
  $CC $CFLAGS "$@" -o "$OUT/doom" "${objs[@]}" "$OUT/obj/headless.o" -lm
  echo "built $OUT/doom ($CC $CFLAGS $*)"
  ;;
run)
  name=$2 iwad=$3 demo=$4
  shift 4
  d=$OUT/run-$name
  rm -rf "$d" && mkdir -p "$d/root"
  ln -s "$wads/$iwad" "$d/root/$iwad"
  set +e
  (cd "$d/root" && "$OUT/doom" -iwad "$iwad" -timedemo "$demo" -nogui "$@" >"$d/stdout" 2>"$d/stderr")
  echo $? >"$d/status"
  set -e
  echo "$d: exit $(cat "$d/status"), $(grep -c '^frame ' "$d/stdout") frames; $(grep '^final' "$d/stdout"); $(grep '^timed' "$d/stderr")"
  ;;
*)
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
  ;;
esac
