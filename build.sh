#!/bin/sh
# 시프트브릿지 — 소스 조립
set -e
cd "$(dirname "$0")"
{
  cat src/01_head.html
  cat src/02_body.html
  cat src/03_script.js
} > index.html
echo "built index.html: $(wc -c < index.html) bytes"
