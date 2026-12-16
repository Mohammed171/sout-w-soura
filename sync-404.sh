#!/bin/sh
# GitHub Pages serves 404.html for any path that has no file behind it, which
# is how /room/<id> and /work/<id> reach the app. 404.html is a copy of
# index.html with a <base> so that the assets still load from the site root.
# Run this after every change to index.html.
set -e
cd "$(dirname "$0")"
base="${1:-/sout-w-soura/}"
sed "s|<head>|<head>\n<base href=\"$base\" />|" index.html > 404.html
echo "404.html written with base $base"
