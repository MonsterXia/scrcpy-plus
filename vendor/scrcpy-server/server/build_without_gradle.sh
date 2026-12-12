#!/usr/bin/env bash
# Modified by Scrcpy Plus to isolate builds and include nested and generated classes.
# This script generates the scrcpy binary "manually" (without gradle).
#
# Adapt Android platform and build tools versions (via ANDROID_PLATFORM and
# ANDROID_BUILD_TOOLS environment variables).
#
# Then execute:
#
#     BUILD_DIR=my_build_dir ./build_without_gradle.sh

set -e

SCRCPY_DEBUG=false
SCRCPY_VERSION_NAME=3.3.3

PLATFORM=${ANDROID_PLATFORM:-35}
BUILD_TOOLS=${ANDROID_BUILD_TOOLS:-35.0.0}
PLATFORM_TOOLS="$ANDROID_HOME/platforms/android-$PLATFORM"
BUILD_TOOLS_DIR="$ANDROID_HOME/build-tools/$BUILD_TOOLS"

mkdir -p "${BUILD_DIR:-build_manual}"
BUILD_DIR="$(cd "${BUILD_DIR:-build_manual}" && pwd -P)"
STAGE="$(mktemp -d "$BUILD_DIR/.scrcpy-build.XXXXXXXX")"
trap 'rm -rf -- "$STAGE"' EXIT
CLASSES_DIR="$STAGE/classes"
GEN_DIR="$STAGE/gen"
SERVER_DIR=$(dirname "$0")
SERVER_BINARY=scrcpy-server
ANDROID_JAR="$PLATFORM_TOOLS/android.jar"
ANDROID_AIDL="$PLATFORM_TOOLS/framework.aidl"
LAMBDA_JAR="$BUILD_TOOLS_DIR/core-lambda-stubs.jar"

echo "Platform: android-$PLATFORM"
echo "Build-tools: $BUILD_TOOLS"
echo "Build dir: $BUILD_DIR"

mkdir -p "$CLASSES_DIR"
mkdir -p "$GEN_DIR/com/genymobile/scrcpy"

<< EOF cat > "$GEN_DIR/com/genymobile/scrcpy/BuildConfig.java"
package com.genymobile.scrcpy;

public final class BuildConfig {
  public static final boolean DEBUG = $SCRCPY_DEBUG;
  public static final String VERSION_NAME = "$SCRCPY_VERSION_NAME";
}
EOF

echo "Generating java from aidl..."
cd "$SERVER_DIR/src/main/aidl"
"$BUILD_TOOLS_DIR/aidl" -o"$GEN_DIR" -I. \
    android/content/IOnPrimaryClipChangedListener.aidl
"$BUILD_TOOLS_DIR/aidl" -o"$GEN_DIR" -I. -p "$ANDROID_AIDL" \
    android/view/IDisplayWindowListener.aidl

echo "Compiling java sources..."
cd ../java
SRC=()
while IFS= read -r -d '' source; do
    SRC+=("$source")
done < <(find . -name '*.java' -type f -print0)
javac -encoding UTF-8 -bootclasspath "$ANDROID_JAR" \
    -cp "$LAMBDA_JAR:$GEN_DIR" \
    -d "$CLASSES_DIR" \
    -source 1.8 -target 1.8 \
    "${SRC[@]}"

echo "Dexing..."
cd "$CLASSES_DIR"

# javac also emits nested classes and generated AIDL stubs.
jar cf "$STAGE/input.jar" .
if [[ $PLATFORM -lt 31 ]]; then
    "$BUILD_TOOLS_DIR/dx" --dex --output "$STAGE/classes.dex" "$STAGE/input.jar"
    jar cf "$STAGE/classes.zip" -C "$STAGE" classes.dex
else
    "$BUILD_TOOLS_DIR/d8" --classpath "$ANDROID_JAR" --output "$STAGE/classes.zip" "$STAGE/input.jar"
fi
mv "$STAGE/classes.zip" "$BUILD_DIR/$SERVER_BINARY"
echo "Server generated in $BUILD_DIR/$SERVER_BINARY"
