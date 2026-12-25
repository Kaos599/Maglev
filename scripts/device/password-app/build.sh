#!/usr/bin/env bash
# Builds the test password app into <folder>/test-passwords.apk with the SDK's own tools, no Gradle, and a key made on
# the spot. Emulators only: see ../check-password-apps.md.
#
#   scripts/device/password-app/build.sh <empty folder>
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:?Usage: build.sh <empty folder>}
SDK=${ANDROID_HOME:?Set ANDROID_HOME}
TOOLS=$(ls -d "$SDK"/build-tools/* | sort -V | tail -n 1)
PLATFORM=$(ls -d "$SDK"/platforms/android-* | sort -V | tail -n 1)/android.jar

mkdir -p "$OUT/classes"
javac -nowarn -source 8 -target 8 -classpath "$PLATFORM" -d "$OUT/classes" "$HERE/TestPasswords.java"
"$TOOLS/d8" --lib "$PLATFORM" --min-api 26 --output "$OUT" "$OUT"/classes/com/maglev/testpasswords/*.class
"$TOOLS/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest "$HERE/AndroidManifest.xml" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code 1 --version-name 1
(cd "$OUT" && zip -q base.apk classes.dex)
"$TOOLS/zipalign" -f 4 "$OUT/base.apk" "$OUT/test-passwords.apk"
keytool -genkeypair -keystore "$OUT/key.jks" -storepass testonly -keypass testonly -alias test -keyalg RSA \
  -keysize 2048 -validity 30 -dname "CN=Maglev test" 2>/dev/null
"$TOOLS/apksigner" sign --ks "$OUT/key.jks" --ks-pass pass:testonly --key-pass pass:testonly "$OUT/test-passwords.apk"
echo "$OUT/test-passwords.apk"
