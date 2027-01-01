package kr.haruensoku.widget;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;

public class HaruWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { draw(c); RefreshJob.schedule(c); }

    static void draw(Context c) {
        SharedPreferences s = RefreshJob.prefs(c);
        boolean now = RefreshJob.today().equals(s.getString("day", ""));
        boolean late = System.currentTimeMillis() - s.getLong("at", 0) > 60 * 60000L;
        String amount = s.getString("token", "").isEmpty() ? "설정" : now ? Calc.label(s.getLong("net", 0)) : s.getBoolean("failed", false) ? "오류" : "확인중";
        String count = now ? s.getInt("count", 0) + "건" + (late ? " 지연" : "") : "";
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setTextViewText(R.id.amount, amount);
        v.setTextViewText(R.id.count, count);
        v.setContentDescription(R.id.root, "오늘 실입금 추정 " + amount + " " + count);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, HaruWidget.class), v);
    }
}
