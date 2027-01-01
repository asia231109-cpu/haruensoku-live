package kr.haruensoku.widget;

import android.content.SharedPreferences;
import android.view.*;
import android.widget.*;

/** 지어낸 숫자로 화면과 위젯 모양만 확인한다. */
public class DemoActivity extends MainActivity {
    @Override protected void onResume() { super.onResume(); refresh(); }

    @Override protected void refresh() {
        SharedPreferences s = RefreshJob.prefs(this);
        boolean early = getIntent().getBooleanExtra("early", false), w = getIntent().getBooleanExtra("widget", false);
        Calc.Sum t = new Calc.Sum(), y = new Calc.Sum();
        if (!early) { t.add("baemin_od", 12, 250000, 171200); t.add("coupang", 3, 61000, 38900); t.add("hall", 4, 82000, 80770); }
        y.add("baemin_od", 31, 640000, 433210); y.add("coupang", 9, 180000, 120450); y.add("yogiyo", 2, 30000, 18020); y.add("hall", 21, 480000, 472800);
        s.edit().putString("token", "demo").putString("day0", RefreshJob.pack(RefreshJob.day(0), t)).putString("day1", RefreshJob.pack(RefreshJob.day(1), y)).putLong("at", System.currentTimeMillis()).commit();
        note("부평역점 · 17:30 기준");
        show();
        if (!w) return;
        LinearLayout l = new LinearLayout(this);
        l.setBackgroundColor(0xFFC9B4A0);
        l.setGravity(Gravity.CENTER);
        int[][] sizes = { { 50, 72 }, { 56, 82 }, { 72, 100 }, { 150, 90 } };
        for (int[] z : sizes) {
            View v = HaruWidget.views(this).apply(this, l);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(z[0]), dp(z[1]));
            p.setMargins(dp(5), 0, dp(5), 0);
            l.addView(v, p);
        }
        setContentView(l);
    }
}
