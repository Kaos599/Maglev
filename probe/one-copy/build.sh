#!/usr/bin/env bash
# Builds the two probe apps with the SDK's own tools, so there is no Gradle project to keep: probe.apk asks for no more
# than Maglev does today, probe-all.apk also declares all files access. Usage: build.sh <folder for the two apks>
set -euo pipefail
OUT=$(mkdir -p "$1" && cd "$1" && pwd)
cd "$(dirname "$0")"

# The pattern leaves release candidates out.
TOOLS=$(printf '%s\n' "$ANDROID_HOME"/build-tools/*.*.[0-9] | sort -V | tail -n 1)
JAR="$ANDROID_HOME/platforms/android-36/android.jar"
NDK=$(printf '%s\n' "$ANDROID_HOME"/ndk/* | sort -V | tail -n 1)
CLANG="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/x86_64-linux-android26-clang"
W=$(mktemp -d)
mkdir -p "$W/assets" "$W/dex" "$W/stage/lib/x86_64"

# HEVC is what Android converts for apps that can't play it; H.264 is the control that it never touches.
VIDEO=(-hide_banner -loglevel error -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=4" -an -pix_fmt yuv420p)
ffmpeg "${VIDEO[@]}" -c:v libx265 -tag:v hvc1 -x265-params log-level=error -movflags +faststart "$W/assets/hevc.mp4"
ffmpeg "${VIDEO[@]}" -c:v libx264 -movflags +faststart "$W/assets/h264.mp4"
ffmpeg -hide_banner -loglevel error -f lavfi -i "sine=frequency=440:duration=4" -c:a libmp3lame "$W/assets/tone.mp3"

"$CLANG" -shared -fPIC -O2 -Wall -Wl,-z,max-page-size=16384 -o "$W/stage/lib/x86_64/libprobe.so" probe.c

kotlinc ProbeActivity.kt -classpath "$JAR" -include-runtime -jvm-target 17 -d "$W/probe.jar"
"$TOOLS/d8" --min-api 26 --lib "$JAR" --output "$W/dex" "$W/probe.jar"
cp "$W"/dex/classes*.dex "$W/stage/"

keytool -genkeypair -keystore "$W/throwaway.jks" -storepass probe-probe -keypass probe-probe -alias probe \
  -keyalg RSA -keysize 2048 -validity 30 -dname "CN=One copy probe" 2>/dev/null

pack() { # name, manifest
  "$TOOLS/aapt2" link -I "$JAR" --manifest "$2" -A "$W/assets" -o "$W/$1-base.apk"
  (cd "$W/stage" && zip -qr "$W/$1-base.apk" .)
  "$TOOLS/zipalign" -f -p 4 "$W/$1-base.apk" "$OUT/$1.apk"
  "$TOOLS/apksigner" sign --ks "$W/throwaway.jks" --ks-pass pass:probe-probe "$OUT/$1.apk"
}

sed -e 's|package="com.maglev.probe"|package="com.maglev.probe.all"|' \
  -e 's|<!-- ALL FILES -->|<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />|' \
  AndroidManifest.xml > "$W/all.xml"
grep -q MANAGE_EXTERNAL_STORAGE "$W/all.xml" && grep -q 'package="com.maglev.probe.all"' "$W/all.xml"

pack probe AndroidManifest.xml
pack probe-all "$W/all.xml"
ls -l "$OUT"
