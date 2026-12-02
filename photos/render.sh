#!/bin/bash
# render.sh shot w h spp [flags...]: builds the scene, traces it and writes final/<shot>.png
set -e
cd "$(dirname "$0")"
shot=$1; w=$2; h=$3; spp=$4; shift 4
name=${OUT:-$shot}
node scene.mjs "$shot" "final/$name.bin" "$w" "$h" "$spp" "$@" >/dev/null
./pt "final/$name.bin" "final/$name.ppm" 2>&1 | tail -1 | sed "s/^/$name: /"
node topng.cjs "final/$name.ppm" "final/$name.png"
rm -f "final/$name.bin" "final/$name.ppm.f32" "final/$name.ppm"
