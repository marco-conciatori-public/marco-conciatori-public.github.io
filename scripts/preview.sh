#!/usr/bin/env bash
# Local preview of the site, every step in one: regenerates maps/ from the robot repo (build_maps.sh), installs
# the npm and Ruby dependencies when they are missing, builds the Tailwind CSS and rebuilds it on every save, and
# serves the site with Jekyll (in WSL, where Ruby lives) at http://localhost:4000/. Ctrl+C, or WebStorm's Stop
# button, stops it all.
#
# Run it from Git Bash, no arguments: in WebStorm, the "Preview site" run configuration; from PowerShell,
# & "C:\Program Files\Git\bin\bash.exe" scripts/preview.sh (plain `bash` there is WSL's, which cannot render the
# maps). Settings are below.
set -euo pipefail

# settings
BUILD_MAPS=true     # build_maps.sh rebuilds only when the maps changed; false skips it (e.g. no robot clone here)
WATCH_CSS=true      # false builds the CSS once, with no rebuild on save
PORT=4000
FORCE_POLLING=true  # WSL does not see saves made by Windows programs under /mnt/c, so Jekyll polls for them

SITE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$SITE"  # npm runs package.json's scripts, whose paths are relative, from here

if [ -n "${WSL_DISTRO_NAME:-}" ]; then
    echo "this is WSL: run it from Git Bash (see the top of scripts/preview.sh)" >&2
    exit 1
fi

step() { printf '\n== %s\n' "$*"; }

if [ "$BUILD_MAPS" = true ]; then
    step "maps, from the robot repo"
    "$BASH" "$SITE/scripts/build_maps.sh"
fi

export NODE_OPTIONS="--use-system-ca"  # without it npm install fails here: Node does not trust the PC's HTTPS CA
if [ ! -d node_modules ]; then
    step "npm install"
    npm install
fi

if [ "$WATCH_CSS" = true ]; then
    step "CSS, rebuilt on every save"
    # The watcher stops when its stdin closes. Its stdin is this script's fd 3, which closes when the script ends,
    # however it ends, so the watcher never outlives the preview.
    exec 3> >(npm run --silent watch:css)
else
    step "CSS"
    npm run --silent build:css
fi

step "Jekyll, in WSL: open http://localhost:$PORT/ (Ctrl+C stops)"
WSL_SITE="$(wsl wslpath -a "$(cygpath -m "$SITE")")"  # C:/... form: wsl's shell would eat the backslashes of C:\...
JEKYLL_OPTIONS="--port $PORT"
if [ "$FORCE_POLLING" = true ]; then
    JEKYLL_OPTIONS+=" --force_polling"
fi
# bash -i: the gems (bundler, Jekyll) are on the PATH set in .bashrc, which a login shell (-l) does not read
wsl bash -ic "cd '$WSL_SITE' && { bundle check >/dev/null || bundle install; } && bundle exec jekyll serve $JEKYLL_OPTIONS"
