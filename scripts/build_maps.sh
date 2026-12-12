#!/usr/bin/env bash
# Brings the robot's map pages (controller maps, GPIO wiring) into the site as maps/: the HTML pages, and a PNG
# of every slide rendered with headless Chrome (render_slides.py, from the robot repo), which controls.html and
# setup.html show. maps/ is generated: git ignores it, never edit it here; the maps are edited in the robot repo
# (sunriseRobot/app_SunriseRobot/docs/maps).
#
# CI: the deploy workflow checks the robot repo out in _robot and runs this script before Jekyll.
# Local preview: run it (no arguments) from Git Bash, it then uses the robot repo at ROBOT_REPO below. From
# PowerShell, plain `bash` is WSL's (no Chrome there): call Git Bash, & "C:\Program Files\Git\bin\bash.exe" <this>.
set -euo pipefail

if [ -n "${WSL_DISTRO_NAME:-}" ]; then
    echo "this is WSL, which has no Chrome to render the slides: run it from Git Bash" >&2
    echo '  from PowerShell: & "C:\Program Files\Git\bin\bash.exe" scripts/build_maps.sh' >&2
    exit 1
fi

# settings
ROBOT_REPO="$HOME/GIT/yahboom_rdk_x3_robot"  # local clone, used when there is no _robot checkout
MAPS_IN_REPO="sunriseRobot/app_SunriseRobot/docs/maps"

SITE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -d "$SITE/_robot/$MAPS_IN_REPO" ]; then
    SOURCE="$SITE/_robot/$MAPS_IN_REPO"
else
    SOURCE="$ROBOT_REPO/$MAPS_IN_REPO"
fi
[ -d "$SOURCE" ] || { echo "maps not found at $SOURCE: set ROBOT_REPO in $0" >&2; exit 1; }

# Skipped when nothing changed since the last build: a fingerprint of the source files (not the PNGs that
# render_slides.py writes to rendered/) and of this script is kept in maps/. CI starts without maps/, so it
# always builds; a failed build writes no fingerprint, so the next run tries again.
FINGERPRINT_FILE="$SITE/maps/.source_fingerprint"  # a dotfile: Jekyll does not publish it
FINGERPRINT="$( { (cd "$SOURCE" && find . -type f ! -path './rendered/*' -print0 | LC_ALL=C sort -z \
    | xargs -0 sha1sum); sha1sum < "${BASH_SOURCE[0]}"; } | sha1sum | cut -d' ' -f1)"
if [ -f "$FINGERPRINT_FILE" ] && [ "$(cat "$FINGERPRINT_FILE")" = "$FINGERPRINT" ]; then
    echo "maps unchanged since the last build, skipped"
    exit 0
fi

# the first one that runs: on Windows, python3 can be the Microsoft Store stub, which only says Python is missing
PYTHON=""
for candidate in python3 python py; do
    if "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 8))' >/dev/null 2>&1; then
        PYTHON="$candidate"
        break
    fi
done
[ -n "$PYTHON" ] || { echo "no working Python 3 found (tried python3, python, py)" >&2; exit 1; }

# fails (and so stops the build) when a slide's text does not fit
"$PYTHON" "$SOURCE/render_slides.py"

rm -rf "$SITE/maps"
mkdir -p "$SITE/maps"
cp "$SOURCE"/*.html "$SOURCE"/*.js "$SOURCE"/*.css "$SITE/maps/"
cp -r "$SOURCE/images" "$SOURCE/fonts" "$SOURCE/rendered" "$SITE/maps/"
echo "$FINGERPRINT" > "$FINGERPRINT_FILE"
echo "maps copied from $SOURCE to $SITE/maps"
