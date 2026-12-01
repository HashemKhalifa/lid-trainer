#!/bin/sh
# Test, build, and publish dist/ to the gh-pages branch that GitHub Pages serves.
set -eu
cd "$(dirname "$0")/.."
pnpm test
pnpm build
# Deep links (/frage/21, /katalog) need the pages that `pnpm build` prerenders (scripts/prerender.mjs).
test -f dist/404.html && test -f dist/katalog.html && test -f dist/frage/21.html
node scripts/seo-check.mjs
touch dist/.nojekyll
remote=$(git remote get-url origin)
name=$(git config user.name)
email=$(git config user.email)
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="$name" -c user.email="$email" commit -q -m "Deploy $(git -C .. rev-parse --short HEAD)"
git push -q -f "$remote" gh-pages
rm -rf .git
echo "Deployed. Live in about a minute at https://hashemkhalifa.github.io/lid-trainer/"
