mkdir -p shots && rm -f shots/*
adb install app/build/outputs/apk/debug/app-debug.apk
A=kr.haruensoku.app/kr.haruensoku.widget.MainActivity
for i in 0 1 2 3 4 5; do adb shell am start -W -n $A --ei tab $i; sleep 12; adb exec-out screencap -p > shots/tab$i.png; done
adb shell input keyevent BACK; sleep 2; adb exec-out screencap -p > shots/back.png
adb shell input keyevent HOME; sleep 2; adb shell input swipe 540 1700 540 400; sleep 3; adb exec-out screencap -p > shots/drawer.png
adb logcat -d -s AndroidRuntime:E chromium:E > shots/log.txt
