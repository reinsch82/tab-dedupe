#!/bin/sh
# Writes dist/tab-dedupe-<version>.zip, the upload for the Chrome Web Store: the files of
# extension/, with manifest.json at the top.
set -eu
cd "$(dirname "$0")"
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' extension/manifest.json)
mkdir -p dist
zip="$PWD/dist/tab-dedupe-$version.zip"
rm -f "$zip"
(cd extension && zip -q -r -X "$zip" . -x '.*' -x '*/.*')
echo "$zip"
unzip -l "$zip"
