#!/bin/bash
# Builds app/panel.js from app/src with a TandemApp checkout's node_modules (lit, vite).
#
#   TANDEMAPP=/path/to/TandemApp ./build.sh
#
# The checkout needs `npm ci` run in dashboard/. Nothing is deleted or linked: Vite resolves lit
# through the checkout by path and writes panel.js beside this script.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${TANDEMAPP:?set TANDEMAPP to a TandemApp checkout with dashboard/node_modules installed}"
NM="$TANDEMAPP/dashboard/node_modules"
[ -d "$NM/lit" ] && [ -x "$NM/.bin/vite" ] || { echo "no lit/vite in $NM: run npm ci in $TANDEMAPP/dashboard"; exit 1; }
TANDEMAPP="$TANDEMAPP" "$NM/.bin/vite" build --config "$HERE/vite.config.mjs" "$HERE"
ls -l "$HERE/panel.js" | awk '{print $5, $9}'
gzip -c "$HERE/panel.js" | wc -c | awk '{print $1, "bytes gzip"}'
