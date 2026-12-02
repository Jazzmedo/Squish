#!/bin/sh
# Copy the pinned codecs out of node_modules into vendor/, so the site serves everything itself
# (works offline, no CDN). Run after `npm ci`; the Dockerfile runs it too.
set -eu
rm -rf vendor && mkdir -p vendor/jsquash
for c in avif jpeg jxl oxipng webp qoi resize; do
  cp -r node_modules/@jsquash/$c vendor/jsquash/$c
done
find vendor -name '*.d.ts' -delete -o -name '*.md' -delete -o -name package.json -delete -o -name decode.js -path '*/avif/*' -delete
rm -rf vendor/jsquash/avif/codec/dec vendor/jsquash/jpeg/codec/dec vendor/jsquash/webp/codec/dec vendor/jsquash/jpeg/decode.js vendor/jsquash/webp/decode.js   # browsers decode these themselves
cp node_modules/wasm-feature-detect/dist/esm/index.js vendor/wasm-feature-detect.js
cp node_modules/libheif-js/libheif-wasm/libheif-bundle.js vendor/libheif.js
cp node_modules/image-q/dist/esm/image-q.mjs vendor/image-q.mjs
cp node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2 vendor/nunito.woff2
# no bundler here: point bare imports at real files
sed -i "s#from 'wasm-feature-detect'#from '../../wasm-feature-detect.js'#" vendor/jsquash/*/encode.js vendor/jsquash/oxipng/optimise.js
sed -i "s#from '../../../'#from '../../../squoosh_oxipng.js'#" vendor/jsquash/oxipng/codec/pkg-parallel/snippets/*/src/*.js
# fail the build if any import is still bare ('pkg') or points at a folder ('../')
! grep -rqE "from '([^./]|[^']*/')" vendor/jsquash --include='*.js' --include='*.mjs' || { echo 'unresolvable import left in vendor/' >&2; exit 1; }
du -sh vendor
