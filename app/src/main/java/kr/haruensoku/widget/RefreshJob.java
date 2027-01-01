package kr.haruensoku.widget;

import android.app.job.*;
import android.content.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.*;
import org.json.*;

/** 15분마다 서버에서 오늘 주문을 읽어 위젯을 새로 그린다. */
public class RefreshJob extends JobService {
    static final String API = "https://script.google.com/macros/s/AKfycbyUpmKUB1PI9z4ABCTkXS71iZ_fuYEqDWVXPUo3Nfe_uRJRd1FV1g0CVDjjjY4VL7vOkg/exec";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("haru", MODE_PRIVATE); }

    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        ComponentName me = new ComponentName(c, RefreshJob.class);
        if (js.getPendingJob(1) == null)
            js.schedule(new JobInfo.Builder(1, me).setPeriodic(15 * 60000L).setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        js.schedule(new JobInfo.Builder(2, me).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setOverrideDeadline(1000).build());
    }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            try { load(this); } catch (Exception e) { prefs(this).edit().putBoolean("failed", true).apply(); }
            HaruWidget.draw(this);
            jobFinished(p, false);
        }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    /** back: 0 오늘, 1 어제 */
    static String day(int back) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
        return f.format(new Date(System.currentTimeMillis() - back * 86400000L));
    }

    static void load(Context c) throws Exception {
        SharedPreferences s = prefs(c);
        String token = s.getString("token", "");
        if (token.isEmpty()) return;
        HttpURLConnection h = (HttpURLConnection) new URL(API + "?mode=all&token=" + URLEncoder.encode(token, "UTF-8")).openConnection();
        h.setConnectTimeout(20000);
        h.setReadTimeout(60000);
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (InputStream in = h.getInputStream()) {
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n);
        } finally { h.disconnect(); }
        JSONObject o = new JSONObject(new String(buf.toByteArray(), StandardCharsets.UTF_8));
        if (!o.optBoolean("ok")) throw new IOException(o.optString("error"));

        List<String[]> files = new ArrayList<>();
        JSONArray a = o.getJSONArray("files");
        for (int i = 0; i < a.length(); i++) {
            JSONObject f = a.getJSONObject(i);
            if (f.has("content")) files.add(new String[]{ f.optString("name"), f.optString("content") });
        }
        SharedPreferences.Editor e = s.edit();
        for (int back = 0; back < 2; back++) {
            String day = day(back);
            JSONObject hall = hallOf(o.optJSONObject("hall"), day);
            long gross = 0; int count = 0;
            if (hall != null) {
                gross = Calc.num(hall.optString("gross_sales"));
                if (gross == 0) gross = Calc.num(hall.optString("net_sales"));
                count = (int) Calc.num(hall.optString("count"));
                if (count == 0) count = (int) Calc.num(hall.optString("customers"));
            }
            e.putString("day" + back, pack(day, Calc.day(files, day, gross, count)));
        }
        e.putLong("at", System.currentTimeMillis()).putBoolean("failed", false).commit();
    }

    static String pack(String day, Calc.Sum r) {
        StringBuilder b = new StringBuilder(day + "|" + r.net + "|" + r.gross + "|" + r.count);
        for (Map.Entry<String, long[]> x : r.by.entrySet())
            b.append("|").append(x.getKey()).append(":").append(x.getValue()[0]).append(":").append(x.getValue()[1]);
        return b.toString();
    }

    /** 저장된 값 중 그 날짜의 것. 없으면 null */
    static Calc.Sum saved(SharedPreferences s, int back) {
        String day = day(back);
        for (String k : new String[]{ "day0", "day1" }) {
            String[] a = s.getString(k, "").split("\\|");
            if (a.length < 4 || !a[0].equals(day)) continue;
            Calc.Sum r = new Calc.Sum();
            for (int i = 4; i < a.length; i++) {
                String[] x = a[i].split(":");
                r.by.put(x[0], new long[]{ Long.parseLong(x[1]), Long.parseLong(x[2]) });
            }
            r.net = Long.parseLong(a[1]); r.gross = Long.parseLong(a[2]); r.count = Integer.parseInt(a[3]);
            return r;
        }
        return null;
    }

    private static JSONObject hallOf(JSONObject meta, String day) {
        JSONObject d = meta == null ? null : meta.optJSONObject("data");
        if (d == null) return null;
        for (String k : new String[]{ "today", "yesterday" }) {
            JSONObject x = d.optJSONObject(k);
            if (x != null && day.equals(x.optString("date"))) return x;
        }
        JSONObject by = d.optJSONObject("hall_by_date");
        if (by != null && by.optJSONObject(day) != null) return by.optJSONObject(day);
        JSONArray hist = d.optJSONArray("daily_history");
        for (int i = 0; hist != null && i < hist.length(); i++) {
            JSONObject x = hist.optJSONObject(i);
            if (x != null && day.equals(x.optString("date"))) return x;
        }
        return null;
    }
}
