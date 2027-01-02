#!/usr/bin/env bash
# Builds dist/web, dist/extension and dist/hf-space from web/ and extension/.
# Usage: ./build.sh [--bundle-models] [--model-url https://your-site/lang] [--ml-url https://your-site/models/]
set -euo pipefail
cd "$(dirname "$0")"
BUNDLE=0; MODEL_URL="https://vaultsnip.pages.dev/lang"; ML_URL="https://vaultsnip.pages.dev/models/"
while [[ $# -gt 0 ]]; do case "$1" in
  --bundle-models) BUNDLE=1; shift;;
  --model-url) MODEL_URL="$2"; shift 2;;
  --ml-url) ML_URL="$2"; shift 2;;
  *) echo "Unknown option $1"; exit 1;; esac; done

rm -rf dist && mkdir -p dist
# 1. Web app: everything, model included (served from the same site).
cp -r web dist/web

# 2. Extension: app copy without the models; they download from VaultSnip's own site on first use.
mkdir -p dist/extension
cp -r extension/. dist/extension/   # manifest, service worker, canvas redactor, offscreen OCR, wasm (npm run build:ext)
cp -r web/icons dist/extension/icons
cp -r web dist/extension/app
# Chrome reserves file names starting with "_" in extensions, and the site's headers file means nothing there
# (the extension's own Content-Security-Policy is in its manifest)
rm -f dist/extension/app/_headers
# site-only files: the search-engine pages, the sitemap and the offline cache belong to vaultsnip.pages.dev, not to a package
rm -f dist/extension/app/power-bi.html dist/extension/app/tableau.html dist/extension/app/excel.html dist/extension/app/robots.txt dist/extension/app/sitemap.xml dist/extension/app/sw.js
if [[ $BUNDLE -eq 0 ]]; then
  rm -rf dist/extension/app/lang dist/extension/app/models
  printf "window.VAULTSNIP_CONFIG = { langPath: '%s', mlModels: '%s' };\n" "$MODEL_URL" "$ML_URL" > dist/extension/app/config.js
  # this package fetches its models, so its policy names the sites they come from, and no other
  origins="$(printf '%s\n' "$MODEL_URL" "$ML_URL" | sed -E 's#^(https?://[^/]+).*#\1#' | sort -u | tr '\n' ' ')"
  sed -i.bak "s#connect-src 'self'#connect-src 'self' ${origins% }#" dist/extension/manifest.json && rm dist/extension/manifest.json.bak
  echo "NOTE: this extension downloads its models on first use. For the stores, build with --bundle-models."
else
  # Store reviewers (Edge) refuse packages that contain compressed files, so the bundled model ships uncompressed.
  gunzip dist/extension/app/lang/*.traineddata.gz dist/extension/app/models/pii-bert-small/onnx/model_quantized.onnx.gz \
    dist/extension/app/models/pp-ocrv5-det/inference.onnx.gz dist/extension/app/models/pp-ocrv5-rec-en/inference.onnx.gz
  printf "window.VAULTSNIP_CONFIG = { langPath: 'lang', langGzip: false, mlModels: 'models/', mlGzip: false };\n" > dist/extension/app/config.js
fi

# the licences of everything inside travel with the package
cp LICENSE THIRD_PARTY_NOTICES.md dist/extension/
# Libraries carry a default address on a public CDN for files we ship ourselves. It is never used (every path is set, and the
# policy above allows no other site), but a package must not name code it could fetch from elsewhere: point it at the package.
find dist/extension/app/lib dist/extension/app/ml -name '*.js' -exec sed -i.bak -e 's#https://cdn\.jsdelivr\.net/#/not-used/#g' -e 's#`https://huggingface\.co/`#`/not-used/`#g' {} +
find dist/extension -name '*.bak' -delete
if grep -rlE 'cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.' dist/extension --include='*.js' --include='*.html'; then echo "A CDN address is left in the extension package (above)"; exit 1; fi

# Chrome refuses to load an extension holding any other file or folder whose name starts with "_"
if find dist/extension -name "_*" ! -name "_locales" ! -name "_metadata" | grep -q .; then echo "Reserved _ name in the extension package:"; find dist/extension -name "_*"; exit 1; fi

# 3. Hugging Face static Space: a small page that shows the live web app, so the Space never falls behind a release.
#    (Uploading the whole app through the Hugging Face website drops its folders.)
mkdir -p dist/hf-space && cp tools/hf-space/index.html tools/hf-space/README.md dist/hf-space/

(cd dist && zip -qr vaultsnip-web.zip web && zip -qr vaultsnip-hf-space.zip hf-space)
# store packages need manifest.json at the root of the zip, not inside a folder
(cd dist/extension && zip -qrD ../vaultsnip-extension.zip .)
du -sh dist/web dist/extension dist/hf-space
echo "Built dist/. Extension model URL: $([[ $BUNDLE -eq 1 ]] && echo bundled || echo "$MODEL_URL")"
