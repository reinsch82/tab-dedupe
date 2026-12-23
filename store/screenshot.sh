#!/bin/sh
# Writes dist/tab-dedupe-screenshot-1280x800.png, the screenshot of the Chrome Web Store listing:
# a picture of store/screenshot.html, taken by headless Chrome. Copies it to site/screenshot.png
# for the web page.
set -eu
cd "$(dirname "$0")/.."
chrome=${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}
mkdir -p dist
png="$PWD/dist/tab-dedupe-screenshot-1280x800.png"
"$chrome" --headless --hide-scrollbars --window-size=1280,800 --force-device-scale-factor=1 \
  --screenshot="$png" "file://$PWD/store/screenshot.html" 2>/dev/null
cp "$png" site/screenshot.png
echo "$png"
