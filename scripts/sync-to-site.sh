#!/usr/bin/env bash
# The way to publish by hand, for when GitHub Actions can't. Checks the data and builds the same
# files as .github/workflows/deploy.yml, then puts everything that deploy uploads into a folder,
# laid out like /ecosystem/. You upload that folder yourself. Use a folder kept for this: files with
# the same names are overwritten, and its e/ is replaced.
#
# Usage: ./scripts/sync-to-site.sh <folder>     (run `npm ci` once first)
#
# Upload it straight to the web server's ecosystem/ directory. Don't copy it into the source of
# the-open-accelerator.com: that site's own deploy skips /ecosystem/ on purpose, so nothing would
# go live. tests/sync-to-site.spec.js checks that the folder holds what the deploy uploads.
set -euo pipefail

DEST="${1:?Usage: sync-to-site.sh <folder>}"
mkdir -p "$DEST"
DEST="$(cd "$DEST" && pwd -P)"
cd "$(dirname "$0")/.."
case "$DEST/" in "$(pwd -P)"/*)
  echo "✗ Choose a folder outside the repository, not $DEST" >&2; exit 1 ;;
esac

# Only what is committed goes live, as with the deploy, which works from a fresh checkout. A draft
# left in data/ would be public otherwise. The two built files left out here are built again below.
STRAY="$(git status --porcelain --ignored --untracked-files=all -- index.html atlas3d.html atlas-data.js \
  map-style-dark.json data credits updates kpis share scripts 2>/dev/null \
  | grep -vE '(/\.DS_Store|updates/feed\.xml|kpis/kpis\.json)$' || true)"
if [ -n "$STRAY" ]; then
  printf '✗ Nothing was copied. These files are not committed; commit them, or move them away:\n%s\n' "$STRAY" >&2
  exit 1
fi

# The deploy's checks and builds, in its order. Nothing is copied unless all of them pass.
node scripts/validate.js
node scripts/export-json.js
node scripts/export-csv.js
node scripts/export-ai.js
node scripts/build-pages.js
node scripts/build-events-page.js
node scripts/build-feed.js
node scripts/build-kpis.js

cp index.html atlas3d.html atlas-data.js map-style-dark.json atlas.json atlas.csv atlas-ai.txt site-pages/sitemap.xml "$DEST/"
mkdir -p "$DEST/events"
cp events/index.html "$DEST/events/"
rm -rf "${DEST:?}/e"      # so the page of an organization that was removed doesn't stay
cp -R site-pages/e "$DEST/e"
for dir in data credits updates kpis; do
  mkdir -p "$DEST/$dir"
  cp -R "$dir/." "$DEST/$dir/"
done
find "$DEST" -name .DS_Store -type f -delete
chmod -R go+rX "$DEST"/*      # the upload keeps permissions, and the web server has to read these

echo
echo "✓ Built from $(git describe --always --dirty 2>/dev/null || echo "this folder") and copied to $DEST"
echo "  Nothing is live yet. Upload the folder to the web server's ecosystem/ directory:"
echo "    rsync -avz \"$DEST\"/* <user>@<server>:<site folder>/ecosystem/"
echo "  Don't add --delete: the server also has events.json, which the weekly events refresh uploads."
