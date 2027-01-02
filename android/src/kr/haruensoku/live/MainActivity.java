package kr.haruensoku.live;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.Reader;
import org.json.JSONException;
import org.json.JSONObject;

/** 하루엔소쿠 화면만 여는 전용 앱. 화면과 계산은 웹에서 받아 오므로 앱을 다시 설치하지 않아도 새 버전이 된다. */
public class MainActivity extends Activity {
    static final String HOST = "asia231109-cpu.github.io", ROOT = "/haruensoku-live/", HOME = "https://" + HOST + ROOT + "app/";
    static final int PICK = 1, SAVE = 2;
    private WebView web;
    private ValueCallback<Uri[]> picking;
    private JSONObject moving; // 브라우저에서 옮겨 온 로그인과 저장값
    private boolean failed;
    private Uri incoming;      // 브라우저가 공유로 보낸 사진 파일
    private Reader reading;
    private String saving;     // 저장 위치를 고르는 동안 들고 있는 백업 내용

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xfff7f4f0);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true); // 파일 고르기(백업 불러오기·사진)
        s.setUserAgentString(s.getUserAgentString() + " HaruensokuApp/2");
        web.addJavascriptInterface(new Bridge(), "HaruApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        setContentView(web);
        boolean got = take(getIntent());
        if (got || state == null || web.restoreState(state) == null) web.loadUrl(start());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (take(intent)) web.loadUrl(start());
    }

    private String start() { return incoming == null ? HOME : HOME + "?receive"; }

    private boolean take(Intent intent) {
        if (intent != null && Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            intent.removeExtra(Intent.EXTRA_STREAM);
            if (u == null || !"content".equals(u.getScheme())) return false; // file:// 로 앱 안의 파일을 읽히지 못하게
            incoming = u;
            return true;
        }
        String data = intent == null ? null : intent.getStringExtra("data");
        if (data == null) return false;
        intent.removeExtra("data");
        try { moving = new JSONObject(data); } catch (JSONException e) { return false; }
        return true;
    }

    static boolean ours(Uri u) {
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith(ROOT);
    }

    /** 화면(app/, cost/, todo/)이 부르는 두 가지: 받은 사진 읽기, 백업 파일 저장. */
    private final class Bridge {
        @JavascriptInterface public synchronized String next() {
            try {
                if (reading == null) {
                    if (incoming == null) return null;
                    reading = new InputStreamReader(getContentResolver().openInputStream(incoming), "UTF-8");
                }
                char[] buf = new char[1 << 18];
                int n = reading.read(buf);
                if (n > 0) return new String(buf, 0, n);
                reading.close();
            } catch (IOException | RuntimeException e) { /* 읽다 끊기면 화면 쪽에서 형식 오류로 알린다 */ }
            reading = null;
            incoming = null;
            return null;
        }

        @JavascriptInterface public void save(final String name, final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                saving = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, SAVE); } catch (ActivityNotFoundException e) { saving = null; }
            } });
        }
    }

    private final class Client extends WebViewClient {
        // 안드로이드 7부터 있는 메서드라 23 기준으로 만들 때는 @Override 를 붙일 수 없다
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (ours(r.getUrl()) || !r.isForMainFrame()) return false;
            String scheme = String.valueOf(r.getUrl().getScheme());
            if (scheme.equals("https") || scheme.equals("http") || scheme.equals("tel")) { // 다른 주소는 브라우저로 보내고 이 앱은 그대로 둔다
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException e) { /* 열 앱이 없다 */ }
            }
            return true;
        }

        @Override public void onPageFinished(WebView v, String url) {
            if (moving == null || !ours(Uri.parse(url))) return;
            // 처음 한 번만 받는다: 이미 로그인돼 있으면 다른 앱이 보낸 값이 덮어쓰지 못한다. 조회 주소는 구글 주소만 받는다
            String js = "(function(d){if(localStorage.getItem('hs_pwa_token'))return;"
                + "if(!/^https:\\/\\/script\\.google\\.com\\//.test(d.hs_pwa_api_url||''))delete d.hs_pwa_api_url;"
                + "for(var k in d)if(localStorage.getItem(k)===null)localStorage.setItem(k,String(d[k]));location.reload()})(" + moving + ")";
            moving = null;
            v.evaluateJavascript(js, null);
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (!r.isForMainFrame()) return;
            failed = true;
            v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='font-family:sans-serif;background:#f7f4f0;text-align:center;padding:38vh 24px 0'>"
                + "<b style='font-size:19px'>인터넷에 연결되지 않았어요</b><p style='color:#6b6560'>연결되면 아래를 눌러 주세요</p>"
                + "<a href='" + HOME + "' style='display:inline-block;padding:14px 30px;border-radius:11px;background:#c81e32;color:#fff;text-decoration:none;font-weight:700'>다시 열기</a>", "text/html", "utf-8", null);
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = done;
            try { startActivityForResult(p.createIntent(), PICK); } catch (ActivityNotFoundException e) { picking = null; return false; }
            return true;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == SAVE) {
            if (result == RESULT_OK && data != null && saving != null) {
                String say = "저장했어요";
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) { out.write(saving.getBytes("UTF-8")); }
                catch (IOException | RuntimeException e) { say = "저장하지 못했어요"; }
                Toast.makeText(this, say, Toast.LENGTH_LONG).show();
            }
            saving = null;
            return;
        }
        if (code != PICK || picking == null) return;
        picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picking = null;
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        if (failed) { failed = false; web.loadUrl(HOME); }
    }

    @Override protected void onPause() { web.onPause(); super.onPause(); }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }
}
