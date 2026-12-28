#!/bin/bash
# Compila la versione per lo store in ios/build/Slippy.xcarchive e ne controlla il contenuto.
# Non è firmata: la firma si mette al caricamento (.github/workflows/testflight.yml).
# Uso: ios/archivia.sh [numero di build]
set -eu -o pipefail
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8
command -v pod >/dev/null || brew install cocoapods
npm ci --no-audit --no-fund
npx cap sync ios
rm -rf ios/build/Slippy.xcarchive
xcodebuild archive -workspace ios/App/App.xcworkspace -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath ios/build/dd -archivePath ios/build/Slippy.xcarchive CURRENT_PROJECT_VERSION="${1:-1}" CODE_SIGNING_ALLOWED=NO 2>&1 \
  | tee /tmp/archivio.log | grep -E "error:|ARCHIVE" || { tail -40 /tmp/archivio.log; exit 1; }

app=ios/build/Slippy.xcarchive/Products/Applications/App.app
manca() { echo "ARCHIVIO NON VALIDO: $1"; exit 1; }
for file in public/index.html public/app.js public/receipt-parser.js public/privacy.html PrivacyInfo.xcprivacy Assets.car; do
  [ -f "$app/$file" ] || manca "$file"
done
[ "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = com.francescadilallo.slippy ] || manca "identificativo"
[ "$(plutil -extract CFBundleVersion raw "$app/Info.plist")" = "${1:-1}" ] || manca "numero di build"
[ "$(plutil -extract UIDeviceFamily json -o - "$app/Info.plist")" = "[1]" ] || manca "non è solo per iPhone"
# senza una di queste voci il plugin Camera rifiuta anche la libreria foto
for key in NSCameraUsageDescription NSPhotoLibraryUsageDescription NSPhotoLibraryAddUsageDescription; do
  plutil -extract "$key" raw "$app/Info.plist" >/dev/null || manca "$key"
done
if grep -qa "SLIPPY_JS" "$app/App"; then manca "codice di prova"; fi
echo "ARCHIVIO PRONTO: $(du -sh "$app" | cut -f1 | tr -d ' ')"
