#!/usr/bin/env bash
# Brings the robot's map pages (controller maps, GPIO wiring) into the site as maps/: the HTML pages, and a PNG
# of every slide rendered with headless Chrome (render_slides.py, from the robot repo), which controls.html and
# setup.html show. maps/ is generated: git ignores it, never edit it here; the maps are edited in the robot repo
# (sunriseRobot/app_SunriseRobot/docs/maps).
#
# CI: the deploy workflow checks the robot repo out in _robot and runs this script before Jekyll.
# Local preview: run it (no arguments), it then uses the robot repo at ROBOT_REPO below.
set -euo pipefail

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
PYTHON="$(command -v python3 || command -v python)"

# fails (and so stops the build) when a slide's text does not fit
"$PYTHON" "$SOURCE/render_slides.py"

rm -rf "$SITE/maps"
mkdir -p "$SITE/maps"
cp "$SOURCE"/*.html "$SOURCE/maps.js" "$SOURCE/maps.css" "$SITE/maps/"
cp -r "$SOURCE/images" "$SOURCE/fonts" "$SOURCE/rendered" "$SITE/maps/"
echo "maps copied from $SOURCE to $SITE/maps"
