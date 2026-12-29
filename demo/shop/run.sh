#!/bin/bash
# Builds the shop, puts it on the connected Android device and opens it.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
TOOLS="$SDK/build-tools/$(ls "$SDK/build-tools" | sort -V | tail -1)"
JAR="$SDK/platforms/$(ls "$SDK/platforms" | sort -V | tail -1)/android.jar"
ADB="$SDK/platform-tools/adb"
mkdir -p build/gen build/classes
"$TOOLS/aapt2" compile --dir res -o build/res.zip
"$TOOLS/aapt2" link -I "$JAR" --manifest AndroidManifest.xml --java build/gen -o build/shop.apk build/res.zip
"$JAVA_HOME/bin/javac" -nowarn -Xlint:-deprecation -Xlint:-options --release 11 -cp "$JAR" -d build/classes build/gen/com/acme/shop/R.java src/com/acme/shop/*.java
"$TOOLS/d8" --min-api 26 --lib "$JAR" --output build build/classes/com/acme/shop/*.class
(cd build && zip -q -u shop.apk classes.dex)
# One key for every worktree of this project: Android takes no update that another key signed.
KEY="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo "$PWD/build")/demo.key"
[ -f "$KEY" ] || "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEY" -storepass android -keypass android -alias demo -dname CN=demo -keyalg RSA -validity 3650 2>/dev/null
"$TOOLS/zipalign" -f 4 build/shop.apk build/aligned.apk
"$TOOLS/apksigner" sign --ks "$KEY" --ks-pass pass:android --out build/shop-signed.apk build/aligned.apk
"$ADB" install -r build/shop-signed.apk >/dev/null 2>&1 || { "$ADB" uninstall com.acme.shop >/dev/null || true; "$ADB" install build/shop-signed.apk >/dev/null; }
"$ADB" shell am start -n com.acme.shop/.Shop >/dev/null
echo "Acme Shop is open on the phone."
