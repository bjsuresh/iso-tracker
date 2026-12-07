#!/usr/bin/env bash
# Build the Android APK on this Linux laptop (JDK 21 and Android SDK in ~/Android).
# Output: ISO-Tracker-<version>-debug.apk in the iso-tracker folder.
set -euo pipefail
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME_21:-$HOME/Android/jdk-21}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
# Java here times out on IPv6 when downloading; IPv4 works.
export GRADLE_OPTS="-Djava.net.preferIPv4Stack=true"

npx ng build
npx cap sync android
(cd android && ./gradlew --no-daemon -q assembleDebug)

version=$(node -p "require('./package.json').version")
out="ISO-Tracker-$version-debug.apk"
cp android/app/build/outputs/apk/debug/app-debug.apk "$out"
echo "APK: $(pwd)/$out ($(du -h "$out" | cut -f1))"
