package kr.haruensoku.widget;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.graphics.Typeface;
import android.graphics.drawable.*;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.text.SimpleDateFormat;
import java.util.*;

/** 오늘·어제 정산을 보여준다. 처음 한 번만 토큰을 받는다. */
public class MainActivity extends Activity {
    static final String SITE = "https://asia231109-cpu.github.io/haruensoku-live/";
    static final int BG = 0xFFF4F5F7, INK = 0xFF1A1D23, SOFT = 0xFF5F6673, RED = 0xFFB3202F, LINE = 0xFFE6E8EC;
    static final String[][] NAMES = { { "baemin_od", "배민 알뜰·한집" }, { "baemin_store", "배민 가게배달" }, { "baemin_pick", "배민 포장" }, { "coupang", "쿠팡이츠" },
        { "yogiyo", "요기요" }, { "yogiyo_od", "요기배달" }, { "ddangyo", "땡겨요" }, { "hall", "홀" }, { "direct", "기타" } };
    private String note = "불러오는 중";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }
    @Override protected void onResume() {
        super.onResume();
        show();
        if (!RefreshJob.prefs(this).getString("token", "").isEmpty()) refresh();
    }

    protected void show() {
        SharedPreferences s = RefreshJob.prefs(this);
        LinearLayout page = column(null);
        page.setPadding(dp(16), dp(20), dp(16), dp(24));
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        scroll.addView(page);
        text(page, "하루 정산", 22, INK, true);
        if (s.getString("token", "").isEmpty()) setup(page, s); else board(page, s);
        setContentView(scroll);
    }

    private void board(LinearLayout page, SharedPreferences s) {
        text(page, note, 14, SOFT, false);
        Calc.Sum t = RefreshJob.saved(s, 0), y = RefreshJob.saved(s, 1);
        card(page, "오늘 실입금 추정", t, 36, "아직 들어온 주문이 없어요");
        card(page, "어제 실입금 추정", y, 26, "어제 기록이 없어요");
        button(page, "종합상황실 열기", true, () -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(SITE))));
        button(page, "새로 고침", false, this::refresh);
        if (AppWidgetManager.getInstance(this).getAppWidgetIds(new ComponentName(this, HaruWidget.class)).length == 0)
            button(page, "바탕화면에 1×1 추가", false, this::pin);
        TextView change = text(page, "토큰 바꾸기", 14, SOFT, false);
        change.setGravity(Gravity.CENTER);
        change.setPadding(0, dp(18), 0, dp(14));
        change.setOnClickListener(v -> new AlertDialog.Builder(this).setMessage("저장된 토큰을 지우고 다시 넣을까요?")
            .setPositiveButton("지우기", (d, w) -> { s.edit().clear().apply(); HaruWidget.draw(this); show(); }).setNegativeButton("취소", null).show());
    }

    private void card(LinearLayout page, String title, Calc.Sum r, int size, String empty) {
        LinearLayout c = column(page);
        c.setBackground(round(0xFFFFFFFF, 18, LINE));
        c.setPadding(dp(18), dp(16), dp(18), dp(16));
        ((LinearLayout.LayoutParams) c.getLayoutParams()).topMargin = dp(14);
        text(c, title, 15, SOFT, false);
        text(c, won(r == null ? 0 : r.net), size, RED, true);
        if (r == null || r.count == 0) { text(c, empty, 15, SOFT, false); return; }
        text(c, "총 " + r.count + "건 · 총매출 " + won(r.gross), 15, INK, false);
        View line = new View(this);
        line.setBackgroundColor(LINE);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(1));
        lp.setMargins(0, dp(12), 0, dp(4));
        c.addView(line, lp);
        for (String[] n : NAMES) {
            long[] x = r.by.get(n[0]);
            if (x == null) continue;
            LinearLayout row = new LinearLayout(this);
            row.setPadding(0, dp(7), 0, dp(7));
            TextView a = text(row, n[1] + "  " + x[0] + "건", 15, SOFT, false);
            a.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1));
            text(row, won(x[1]), 15, INK, true).setLayoutParams(new LinearLayout.LayoutParams(-2, -2));
            c.addView(row);
        }
    }

    private void setup(LinearLayout page, SharedPreferences s) {
        TextView out = text(page, "종합상황실에 쓰던 토큰을 한 번만 넣어 주세요", 16, SOFT, false);
        EditText tok = new EditText(this);
        tok.setHint("토큰 붙여넣기");
        tok.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        tok.setBackground(round(0xFFFFFFFF, 14, LINE));
        tok.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(18);
        page.addView(tok, lp);
        button(page, "연결", true, () -> {
            String t = tok.getText().toString().trim();
            if (t.isEmpty()) { out.setText("토큰을 넣어 주세요"); return; }
            s.edit().putString("token", t).apply();
            show();
            refresh();
            if (AppWidgetManager.getInstance(this).getAppWidgetIds(new ComponentName(this, HaruWidget.class)).length == 0) pin();
        });
    }

    protected void refresh() {
        note = "불러오는 중";
        show();
        new Thread(() -> {
            String n;
            try {
                RefreshJob.load(this);
                n = "부평역점 · " + new SimpleDateFormat("HH:mm", Locale.US).format(new Date()) + " 기준";
            } catch (Exception e) {
                n = "forbidden".equals(e.getMessage()) ? "토큰이 맞지 않아요. 아래에서 바꿔 주세요" : "불러오지 못했어요. 마지막 금액을 보여드려요";
            }
            HaruWidget.draw(this);
            RefreshJob.schedule(this);
            String done = n;
            runOnUiThread(() -> { note = done; if (!isDestroyed()) show(); });
        }).start();
    }
    protected void note(String n) { note = n; }

    private void pin() {
        AppWidgetManager m = getSystemService(AppWidgetManager.class);
        if (m.isRequestPinAppWidgetSupported()) m.requestPinAppWidget(new ComponentName(this, HaruWidget.class), null, null);
    }

    static String won(long v) { return String.format(Locale.US, "%,d원", v); }
    int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private LinearLayout column(LinearLayout in) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        if (in != null) in.addView(c, new LinearLayout.LayoutParams(-1, -2));
        return c;
    }
    private GradientDrawable round(int color, int r, int border) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color); g.setCornerRadius(dp(r));
        if (border != 0) g.setStroke(dp(1), border);
        return g;
    }
    private TextView text(LinearLayout in, String s, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(size); t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        t.setPadding(0, dp(2), 0, dp(2));
        in.addView(t, new LinearLayout.LayoutParams(in.getOrientation() == LinearLayout.VERTICAL ? -1 : -2, -2));
        return t;
    }
    private void button(LinearLayout in, String s, boolean main, Runnable r) {
        TextView t = text(in, s, 16, main ? 0xFFFFFFFF : INK, true);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(52));
        t.setBackground(new RippleDrawable(ColorStateList.valueOf(0x22000000), round(main ? RED : 0xFFFFFFFF, 16, main ? 0 : LINE), null));
        ((LinearLayout.LayoutParams) t.getLayoutParams()).topMargin = dp(main ? 16 : 10);
        t.setOnClickListener(v -> r.run());
    }
}
