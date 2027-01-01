package kr.haruensoku.widget;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;

public class HaruWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { draw(c); RefreshJob.schedule(c); }

    static void draw(Context c) {
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, HaruWidget.class), views(c));
    }

    /** 오늘 주문이 있으면 오늘, 아직 없으면 어제 마감 금액을 보여준다. */
    static RemoteViews views(Context c) {
        SharedPreferences s = RefreshJob.prefs(c);
        Calc.Sum today = RefreshJob.saved(s, 0), yesterday = RefreshJob.saved(s, 1);
        boolean old = (today == null || today.count == 0) && yesterday != null && yesterday.count > 0;
        Calc.Sum r = old ? yesterday : today;
        boolean late = System.currentTimeMillis() - s.getLong("at", 0) > 60 * 60000L;
        String amount = s.getString("token", "").isEmpty() ? "설정" : r != null ? Calc.label(r.net) : s.getBoolean("failed", false) ? "오류" : "확인중";
        String count = r == null ? "" : r.count + "건", label = old ? "어제 정산" : r != null && late ? "갱신 지연" : "오늘 정산";
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setTextViewText(R.id.amount, amount);
        v.setTextViewText(R.id.count, count);
        v.setTextViewText(R.id.label, label);
        v.setContentDescription(R.id.root, label + " " + amount + " " + count);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).putExtra("tab", 0), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return v;
    }
}
