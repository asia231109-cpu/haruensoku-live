package kr.haruensoku.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.widget.*;
import java.util.Locale;

/** 처음 한 번 연결하고, 그 뒤에는 오늘 금액을 보여준다. 저장하면 바탕화면 추가 창을 바로 띄운다. */
public class MainActivity extends Activity {
    private TextView out;

    @Override protected void onCreate(Bundle b) { super.onCreate(b); show(); }

    private void show() {
        SharedPreferences s = RefreshJob.prefs(this);
        boolean ready = !s.getString("token", "").isEmpty();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int p = (int) (24 * getResources().getDisplayMetrics().density);
        box.setPadding(p, p, p, p);
        out = new TextView(this);
        out.setTextSize(ready ? 28 : 18);
        out.setGravity(Gravity.CENTER);
        box.addView(out);
        if (ready) {
            out.setText("불러오는 중");
            button(box, "바탕화면에 1×1 추가", this::pin);
            button(box, "연결 다시 하기", () -> { s.edit().clear().apply(); HaruWidget.draw(this); show(); });
            refresh();
        } else {
            out.setText("처음 한 번만 토큰을 넣어 주세요");
            EditText tok = field(box, "토큰", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            button(box, "연결", () -> {
                String t = tok.getText().toString().trim();
                if (t.isEmpty()) { out.setText("토큰을 넣어 주세요"); return; }
                s.edit().putString("token", t).apply();
                show();
                pin();
            });
        }
        setContentView(box);
    }

    private void refresh() {
        new Thread(() -> {
            String text;
            try {
                RefreshJob.load(this);
                SharedPreferences s = RefreshJob.prefs(this);
                text = "오늘 실입금 추정\n" + String.format(Locale.US, "%,d원", s.getLong("net", 0)) + "\n" + s.getInt("count", 0) + "건";
            } catch (Exception e) {
                text = "forbidden".equals(e.getMessage()) ? "토큰이 맞지 않아요" : "불러오지 못했어요. 인터넷을 확인하고 다시 열어 주세요";
            }
            HaruWidget.draw(this);
            RefreshJob.schedule(this);
            String t = text;
            runOnUiThread(() -> out.setText(t));
        }).start();
    }

    private void pin() {
        AppWidgetManager m = getSystemService(AppWidgetManager.class);
        if (m.isRequestPinAppWidgetSupported()) m.requestPinAppWidget(new ComponentName(this, HaruWidget.class), null, null);
    }
    private void button(LinearLayout box, String text, Runnable r) {
        Button b = new Button(this); b.setText(text); b.setOnClickListener(v -> r.run()); box.addView(b);
    }
    private EditText field(LinearLayout box, String hint, int type) {
        EditText e = new EditText(this); e.setHint(hint); e.setInputType(type); e.setSingleLine(true);
        box.addView(e, new LinearLayout.LayoutParams(-1, -2)); return e;
    }
}
