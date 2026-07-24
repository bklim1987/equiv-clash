#!/usr/bin/env sh
set -eu

lesson_name='等值交易战-先备教学.html'

mkdir -p "dist/learning"
cp "index.html" "dist/index.html"
cp "learning/$lesson_name" "dist/learning/$lesson_name"

echo "Built dist/index.html and dist/learning/$lesson_name"
