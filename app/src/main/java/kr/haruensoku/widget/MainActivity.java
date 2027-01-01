package kr.haruensoku.widget;

import android.app.Activity;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.OutputStream;
import org.json.*;

/** 하루엔소쿠 통합 앱: 여섯 화면을 아래 메뉴 하나로 묶는다. */
public class MainActivity extends Activity {
    static final String SITE = "https://asia231109-cpu.github.io/haruensoku-live/";
    static final String[] PATHS = { "", "cost/", "marketing/", "todo/", "preview/", "trading/" };
    static final String[] NAMES = { "상황실", "원가", "마케팅", "할 일", "미리보기", "지수" };
    static final int[] ICONS = { R.drawable.tab_home, R.drawable.tab_cost, R.drawable.tab_mkt, R.drawable.tab_todo, R.drawable.tab_eye, R.drawable.tab_index };
    static final int[] COLORS = { 0xFFC81E32, 0xFF15803D, 0xFF7C3AED, 0xFF0B7A70, 0xFFB45309, 0xFF1D4ED8 };
    static final int BG = 0xFFF4F5F7, SOFT = 0xFF5F6673;

    private final WebView[] webs = new WebView[PATHS.length];
    private final boolean[] failed = new boolean[PATHS.length];
    private FrameLayout stage;
    private LinearLayout bar;
    private int now = 0;
    private ValueCallback<Uri[]> picking;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(0xFFFFFFFF);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(BG);
        stage = new FrameLayout(this);
        page.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));
        View line = new View(this);
        line.setBackgroundColor(0xFFDDE0E6);
        page.addView(line, new LinearLayout.LayoutParams(-1, 1));
        bar = new LinearLayout(this);
        bar.setBackgroundColor(0xFFFFFFFF);
        for (int i = 0; i < PATHS.length; i++) bar.addView(tab(i), new LinearLayout.LayoutParams(0, dp(58), 1));
        page.addView(bar, new LinearLayout.LayoutParams(-1, -2));
        setContentView(page);
        int start = b != null ? b.getInt("tab") : getIntent().getIntExtra("tab", RefreshJob.prefs(this).getInt("tab", 0));
        open(Math.max(0, Math.min(PATHS.length - 1, start)));
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); if (i.hasExtra("tab")) open(i.getIntExtra("tab", 0)); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putInt("tab", now); }
    @Override protected void onResume() { super.onResume(); if (webs[now] != null) webs[now].onResume(); }
    @Override protected void onPause() {
        super.onPause();
        syncToken();
        CookieManager.getInstance().flush();
        for (WebView w : webs) if (w != null) w.onPause();
    }
    @Override protected void onDestroy() { for (WebView w : webs) if (w != null) w.destroy(); super.onDestroy(); }
    @Override public void onBackPressed() {
        if (webs[now] != null && webs[now].canGoBack()) webs[now].goBack();
        else if (now != 0) open(0);
        else super.onBackPressed();
    }

    private void open(int i) {
        if (webs[i] == null) {
            webs[i] = web(i);
            stage.addView(webs[i], new FrameLayout.LayoutParams(-1, -1));
            webs[i].loadUrl(SITE + PATHS[i]);
        } else if (i == now) {
            webs[i].loadUrl(SITE + PATHS[i]); // 같은 메뉴를 다시 누르면 처음 화면으로 새로 연다
        }
        for (int k = 0; k < webs.length; k++) if (webs[k] != null && k != i) { webs[k].setVisibility(View.GONE); webs[k].onPause(); }
        webs[i].setVisibility(View.VISIBLE);
        webs[i].onResume();
        if (failed[i]) webs[i].loadUrl(SITE + PATHS[i]);
        now = i;
        RefreshJob.prefs(this).edit().putInt("tab", i).apply();
        for (int k = 0; k < bar.getChildCount(); k++) paint((LinearLayout) bar.getChildAt(k), k == i, COLORS[k]);
    }

    private LinearLayout tab(int i) {
        LinearLayout t = new LinearLayout(this);
        t.setOrientation(LinearLayout.VERTICAL);
        t.setGravity(Gravity.CENTER);
        t.setContentDescription(NAMES[i]);
        ImageView icon = new ImageView(this);
        icon.setImageResource(ICONS[i]);
        t.addView(icon, new LinearLayout.LayoutParams(dp(24), dp(24)));
        TextView name = new TextView(this);
        name.setText(NAMES[i]);
        name.setTextSize(12);
        name.setMaxLines(1);
        name.setGravity(Gravity.CENTER);
        t.addView(name, new LinearLayout.LayoutParams(-1, -2));
        t.setOnClickListener(v -> open(i));
        return t;
    }
    private void paint(LinearLayout t, boolean on, int color) {
        t.setSelected(on);
        ((ImageView) t.getChildAt(0)).setImageTintList(ColorStateList.valueOf(on ? color : SOFT));
        TextView n = (TextView) t.getChildAt(1);
        n.setTextColor(on ? color : SOFT);
        n.setTypeface(Typeface.DEFAULT, on ? Typeface.BOLD : Typeface.NORMAL);
    }

    private WebView web(int i) {
        WebView w = new WebView(this);
        w.setBackgroundColor(BG);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        w.addJavascriptInterface(new Saver(), "HaruApp");
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith(SITE)) return false;
                // 다른 사이트는 앱 안이 아니라 브라우저에서 연다
                if (r.isForMainFrame() && u.startsWith("https://"))
                    try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException e) { toast("열 수 있는 앱이 없어요"); }
                return r.isForMainFrame();
            }
            @Override public void onPageStarted(WebView v, String u, android.graphics.Bitmap f) { failed[i] = false; }
            @Override public void onPageFinished(WebView v, String u) {
                if (!u.startsWith(SITE)) return;
                v.evaluateJavascript(DOWNLOAD, null);
                v.postDelayed(MainActivity.this::syncToken, 4000);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='font:17px sans-serif;text-align:center;padding:40vh 24px 0;color:#1a1d23;background:#f4f5f7'>인터넷에 연결되지 않았어요<br>아래 메뉴를 다시 눌러 주세요", "text/html", "utf-8", null);
                v.postDelayed(() -> failed[i] = true, 500);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                for (int k = 0; k < webs.length; k++) if (webs[k] == v) { stage.removeView(v); v.destroy(); webs[k] = null; }
                if (webs[now] == null) open(now);
                return true;
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                try { startActivityForResult(p.createIntent(), 1); return true; }
                catch (ActivityNotFoundException e) { picking = null; toast("파일을 고를 수 있는 앱이 없어요"); return false; }
            }
        });
        return w;
    }

    @Override protected void onActivityResult(int q, int result, Intent data) {
        if (q != 1 || picking == null) return;
        picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picking = null;
    }

    /** 상황실에 넣은 토큰을 위젯도 쓰게 한다. 두 번 넣지 않아도 된다. */
    private void syncToken() {
        WebView w = webs[0];
        if (w == null || w.getUrl() == null || !w.getUrl().startsWith(SITE)) return;
        w.evaluateJavascript("localStorage.getItem('hs_pwa_token')||''", v -> {
            try {
                String t = new JSONArray("[" + v + "]").getString(0);
                SharedPreferences s = RefreshJob.prefs(this);
                if (t.equals(s.getString("token", ""))) return;
                s.edit().putString("token", t).apply();
                HaruWidget.draw(this);
                if (!t.isEmpty()) RefreshJob.schedule(this);
            } catch (JSONException e) { /* 다음에 다시 읽는다 */ }
        });
    }

    /** 웹 화면의 "백업 저장"(blob 내려받기)을 폰의 다운로드 폴더에 저장한다. */
    private static final String DOWNLOAD = "(function(){if(window.__haru)return;window.__haru=1;var c=HTMLAnchorElement.prototype.click;" +
        "function save(a){fetch(a.href).then(function(r){return r.blob()}).then(function(b){var f=new FileReader();f.onload=function(){HaruApp.save(a.download,b.type||'application/octet-stream',String(f.result).split(',')[1]||'')};f.readAsDataURL(b)})}" +
        "HTMLAnchorElement.prototype.click=function(){if(this.download&&this.href.indexOf('blob:')===0)save(this);else c.call(this)};" +
        "document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[download]');if(a&&a.href.indexOf('blob:')===0){e.preventDefault();save(a)}},true)})()";

    private final class Saver {
        @JavascriptInterface public void save(String name, String type, String data) {
            String msg;
            try {
                if (Build.VERSION.SDK_INT < 29) throw new UnsupportedOperationException();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name.replaceAll("[\\\\/:*?\"<>|]", "_"));
                v.put(MediaStore.MediaColumns.MIME_TYPE, type.split(";")[0]);
                Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(Base64.decode(data, Base64.DEFAULT)); }
                msg = "다운로드 폴더에 저장했어요";
            } catch (Exception e) { msg = "저장하지 못했어요"; }
            String m = msg;
            runOnUiThread(() -> toast(m));
        }
    }
    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
