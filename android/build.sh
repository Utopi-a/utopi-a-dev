#!/usr/bin/env bash
# 使い方:
#   ./build.sh          一時鍵で署名した検証用 APK（build/now-playing-dev.apk）
#   ./build.sh release  KEYSTORE_PATH と KEYSTORE_PASS で署名した APK（build/now-playing-release.apk）
set -euo pipefail
caller_dir="$PWD"
cd "$(dirname "$0")"
source ./sdk-env.sh

variant="${1:-dev}"
case "$variant" in
  dev) ;;
  release)
    : "${KEYSTORE_PATH:?release には KEYSTORE_PATH が必要です}"
    : "${KEYSTORE_PASS:?release には KEYSTORE_PASS が必要です}"
    export KEYSTORE_PASS
    [[ "$KEYSTORE_PATH" == /* ]] || KEYSTORE_PATH="$caller_dir/$KEYSTORE_PATH"
    ;;
  *)
    echo "usage: $0 [dev|release]" >&2
    exit 2
    ;;
esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p build "$work/gen" "$work/classes" "$work/dex"

"$BUILD_TOOLS/aapt2" compile --dir res -o "$work/res.zip"
"$BUILD_TOOLS/aapt2" link -I "$PLATFORM_JAR" --manifest AndroidManifest.xml \
  --java "$work/gen" -o "$work/unaligned.apk" "$work/res.zip"

# 端末に無い Java API の利用をコンパイル時に見つけるため、JDK ではなく android.jar を基準にする。
find src "$work/gen" -name '*.java' -print0 | xargs -0 javac -source 8 -target 8 -encoding UTF-8 \
  -Xlint:all,-options,-serial -Werror \
  -bootclasspath "$PLATFORM_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" -d "$work/classes"
find "$work/classes" -name '*.class' -print0 | xargs -0 "$BUILD_TOOLS/d8" --release \
  --min-api 28 --lib "$PLATFORM_JAR" --output "$work/dex"

(cd "$work/dex" && zip -q "$work/unaligned.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$work/unaligned.apk" "$work/aligned.apk"

if [[ "$variant" == dev ]]; then
  KEYSTORE_PATH="$work/dev.p12"
  KEYSTORE_PASS="$(openssl rand -hex 16)"
  export KEYSTORE_PASS
  keytool -genkeypair -keystore "$KEYSTORE_PATH" -storetype PKCS12 -storepass:env KEYSTORE_PASS \
    -alias dev -keyalg RSA -keysize 2048 -validity 30 -dname "CN=Temporary dev key" 2>/dev/null
fi

apk="build/now-playing-$variant.apk"
"$BUILD_TOOLS/apksigner" sign --ks "$KEYSTORE_PATH" --ks-pass env:KEYSTORE_PASS \
  --v4-signing-enabled false --out "$apk" "$work/aligned.apk"
"$BUILD_TOOLS/apksigner" verify "$apk"
echo "android/$apk"
