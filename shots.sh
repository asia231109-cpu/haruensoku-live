mkdir -p shots
adb install app/build/outputs/apk/demo/app-demo.apk
A=kr.haruensoku.widget.demo/kr.haruensoku.widget.DemoActivity
adb shell am start -W -n kr.haruensoku.widget.demo/kr.haruensoku.widget.MainActivity; sleep 6; adb exec-out screencap -p > shots/setup.png
adb shell am start -S -W -n $A --ez early true; sleep 1
adb shell am start -S -W -n $A; sleep 4; adb exec-out screencap -p > shots/day.png
adb shell am start -S -W -n $A --ez early true; sleep 4; adb exec-out screencap -p > shots/early.png
adb shell am start -S -W -n $A --ez widget true; sleep 4; adb exec-out screencap -p > shots/widget.png
adb shell am start -S -W -n $A --ez widget true --ez early true; sleep 4; adb exec-out screencap -p > shots/widget_early.png
adb logcat -d -s AndroidRuntime:E > shots/log.txt
