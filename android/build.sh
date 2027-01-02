#!/bin/bash
# 안드로이드 전용 앱 만들기 (apt: aapt apksigner zipalign dalvik-exchange libandroid-23-java, JDK)
# 사용: KEYSTORE=서명파일 KEYPASS=비밀번호 android/build.sh 작업폴더   ※ 서명 파일과 비밀번호는 저장소에 넣지 않는다
set -euo pipefail
cd "$(dirname "$0")"; OUT=${1:?작업폴더}; JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
mkdir -p "$OUT/classes"
aapt package -f -M AndroidManifest.xml -S res -I "$JAR" -F "$OUT/a.apk"
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$JAR" -d "$OUT/classes" src/kr/haruensoku/live/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/classes"
(cd "$OUT" && aapt add a.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/a.apk" "$OUT/b.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --out ../download/haruensoku.apk "$OUT/b.apk"
rm -f ../download/haruensoku.apk.idsig
