#!/usr/bin/env sh
set -eu

lesson_name='等值交易战-先备教学.html'

node "tools/build-game.mjs"

mkdir -p "dist/explore"
cp "index.html" "dist/index.html"
cp "learning/$lesson_name" "dist/explore/index.html"

echo "Built dist/index.html and dist/explore/index.html"
