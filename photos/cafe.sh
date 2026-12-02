#!/bin/bash
# [SHOT=cafe-desk] cafe.sh name w h spp spillSpp: a café laptop (cafe-laptop unless SHOT says), traced twice (the room as it is; the room lit only by the
# screen), then developed both ways: final/<name>-off.png (screen dark) and final/<name>-on.png (screen lit)
set -e
cd "$(dirname "$0")"
name=$1; w=$2; h=$3; spp=$4; sspp=$5
node scene.mjs "${SHOT:-cafe-laptop}" "final/$name.bin" "$w" "$h" "$spp" >/dev/null
node scene.mjs "${SHOT:-cafe-laptop}" "final/$name-spill.bin" "$w" "$h" "$sspp" spill >/dev/null
rm -f "final/$name-spill-screen.json"
./pt "final/$name.bin" "final/$name-off.ppm" 2>&1 | tail -1 | sed "s/^/$name: /"
./pt "final/$name-spill.bin" "final/$name-spill.ppm" 2>&1 | tail -1 | sed "s/^/$name spill: /"
PT_RAW="final/$name-off.ppm.f32" PT_ADD="final/$name-spill.ppm.f32" ./pt "final/$name.bin" "final/$name-on.ppm" 2>&1 | tail -1 | sed "s/^/$name on: /"
node topng.cjs "final/$name-off.ppm" "final/$name-off.png"
node topng.cjs "final/$name-on.ppm" "final/$name-on.png"
rm -f final/$name.bin final/$name-spill.bin final/$name-*.ppm final/$name-*.ppm.f32
