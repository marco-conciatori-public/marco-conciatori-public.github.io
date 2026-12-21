#!/usr/bin/env bash
# Local preview of the site, every step in one: installs the npm dependencies when they are missing or package.json /
# package-lock.json changed since the last install, then serves the site at http://localhost:4321/ and opens it in the
# browser. Ctrl+C, or WebStorm's Stop button, stops it.
#
# Run it from Git Bash, no arguments: in WebStorm, the "Preview site" run configuration; from PowerShell,
# & "C:\Program Files\Git\bin\bash.exe" scripts/preview.sh (plain `bash` there is WSL's, whose Linux Node cannot use
# the Windows node_modules). Settings are below.
set -euo pipefail

# settings
MODE=dev            # dev: live server, pages reload on every save. build: builds dist/ and serves it, exactly what deploys
PORT=4321
OPEN_BROWSER=true   # false only prints the address

SITE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$SITE"  # npm and Astro work on the project in the current folder

if [ -n "${WSL_DISTRO_NAME:-}" ]; then
    echo "this is WSL: run it from Git Bash (see the top of scripts/preview.sh)" >&2
    exit 1
fi
if [ "$MODE" != dev ] && [ "$MODE" != build ]; then
    echo "MODE must be dev or build, not '$MODE' (settings at the top of scripts/preview.sh)" >&2
    exit 1
fi

step() { printf '\n== %s\n' "$*"; }

export NODE_OPTIONS="--use-system-ca"  # without it npm install fails here: Node does not trust the PC's HTTPS CA
INSTALLED=node_modules/.package-lock.json  # npm writes it on every install: its date is the last install's
if [ ! -f "$INSTALLED" ] || [ package.json -nt "$INSTALLED" ] || [ package-lock.json -nt "$INSTALLED" ]; then
    step "npm install"
    npm install
    touch "$INSTALLED"  # an install that changes nothing may leave it as it was, and the next run would install again
fi

ASTRO="$SITE/node_modules/.bin/astro"  # called directly, not through npm run, so Ctrl+C reaches the server at once
OPTIONS=(--port "$PORT")
if [ "$OPEN_BROWSER" = true ]; then
    OPTIONS+=(--open)
fi

if [ "$MODE" = build ]; then
    step "build, into dist/"
    "$ASTRO" build
    step "serving dist/ at http://localhost:$PORT/ (Ctrl+C stops)"
    exec "$ASTRO" preview "${OPTIONS[@]}"
else
    step "dev server at http://localhost:$PORT/, pages reload on every save (Ctrl+C stops)"
    exec "$ASTRO" dev "${OPTIONS[@]}"
fi
