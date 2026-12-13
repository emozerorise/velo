#!/usr/bin/env bash
# Package the isolated Apple Silicon pilot with the same dependency layout as CI.
set -euo pipefail

if [ "$(uname -sm)" != "Darwin arm64" ] || [ "$#" -ne 1 ]; then
  echo 'Usage on Apple Silicon macOS: package-support-pilot-macos.sh /absolute/output-directory' >&2
  exit 2
fi
case "$1" in
  /*) output="$1" ;;
  *) echo 'The output directory must be absolute.' >&2; exit 2 ;;
esac
for tool in dylibbundler install_name_tool otool codesign hdiutil; do
  command -v "$tool" >/dev/null
done

cd "$(dirname "$0")/.."
config=src-tauri/tauri.support-pilot.conf.json
version=$(node -p "require('./$config').version")
app="src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Velo Support Pilot.app"
dmg="$output/Velo_Support_Pilot_${version}_macOS_arm64.dmg"

# Use a local target to keep the app path deterministic.
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
npm run tauri build -- --bundles app --target aarch64-apple-darwin --config "$config"

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R "$app" "$stage/"
app="$stage/Velo Support Pilot.app"
if [ -n "${VELO_PILOT_RUNTIME_APP:-}" ]; then
  # A native library built on a newer OS can raise the minimum version of
  # every install. An existing stable Velo bundle provides its tested ABI.
  frameworks="$VELO_PILOT_RUNTIME_APP/Contents/Frameworks"
  runtime="$frameworks/libmpv.2.dylib"
  binary="$app/Contents/MacOS/velo"
  link_name=$(otool -L "$binary" | awk '/libmpv\.2\.dylib/ { print $1; exit }')
  test -n "$link_name" && test -f "$runtime"
  test "$(lipo -archs "$runtime")" = arm64
  lipo -verify_arch arm64 "$binary"
  cp -R "$frameworks" "$app/Contents/Frameworks"
  install_name_tool -change "$link_name" '@executable_path/../Frameworks/libmpv.2.dylib' "$binary"
else
  dylibbundler --overwrite-dir --bundle-deps --no-codesign \
    --fix-file "$app/Contents/MacOS/velo" \
    --dest-dir "$app/Contents/Frameworks" \
    --install-path '@executable_path/../Frameworks/'
fi

for file in "$app/Contents/MacOS/"* "$app/Contents/Frameworks/"*.dylib; do
  while duplicate=$(otool -l "$file" | grep -A2 LC_RPATH | grep 'path '       | sed 's/^ *path //;s/ (offset.*//' | sort | uniq -d | head -1)       && [ -n "$duplicate" ]; do
    install_name_tool -delete_rpath "$duplicate" "$file"
  done
  while IFS= read -r dependency; do
    test -f "$app/Contents/Frameworks/$dependency"
  done < <(otool -L "$file" | awk '/@executable_path\/\.\.\/Frameworks\// {
    sub(/^.*Frameworks\//,"",$1); print $1
  }')
  if otool -L "$file" | tail -n +2 | grep -E '/opt/homebrew|/usr/local/(opt|Cellar)'; then
    echo "Build-machine library reference in $file" >&2
    exit 1
  fi
done

# Finder must advertise the minimum needed by every binary, not just by Velo.
minimum=$(
  for file in "$app/Contents/MacOS/"* "$app/Contents/Frameworks/"*.dylib; do
    otool -arch arm64 -l "$file" | awk '/LC_BUILD_VERSION/{read_min=1} read_min && /minos/{print $2;read_min=0}'
  done | sort -t. -k1,1n -k2,2n -k3,3n | tail -1
)
test -n "$minimum"
plutil -replace LSMinimumSystemVersion -string "$minimum" "$app/Contents/Info.plist"
echo "Bundle requires macOS $minimum or later"

# Rewriting Mach-O install names invalidates the local ad hoc signature.
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
ln -s /Applications "$stage/Applications"
cp docs/support-pilot-google-meet.th.md "$stage/คู่มือเริ่มใช้งาน.md"
cp LICENSE "$stage/Velo-LICENSE.txt"
cp docs/licenses/mpv-LICENSE.GPL.txt docs/licenses/mpv-Copyright.txt "$stage/"
mkdir -p "$output"
hdiutil create -volname 'Velo Support Pilot' -srcfolder "$stage" -format UDZO -ov "$dmg"
hdiutil verify "$dmg"
shasum -a 256 "$dmg"
