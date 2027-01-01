package kr.haruensoku.widget;

import java.util.*;
import java.util.regex.*;

/** 종합상황실(index.html calcFee)과 같은 계산식. 안드로이드에 의존하지 않는다. */
final class Calc {
    static final class Sum {
        long net, gross; int count;
        /** 채널 → {건수, 실입금} */
        final Map<String, long[]> by = new LinkedHashMap<>();
        void add(String ch, int n, long g, long v) {
            net += v; gross += g; count += n;
            long[] x = by.get(ch);
            if (x == null) by.put(ch, x = new long[2]);
            x[0] += n; x[1] += v;
        }
    }
    private static final Pattern DATE = Pattern.compile("(\\d{4}-\\d{2}-\\d{2})");
    private static final Pattern TIME = Pattern.compile("(\\d{1,2}:\\d{2})");

    /** files: {이름, 내용} 목록. 최신 파일이 먼저. */
    static Sum day(List<String[]> files, String day, long hallGross, int hallCount) {
        Sum s = new Sum();
        Set<String> seen = new HashSet<>();
        for (String[] f : files) {
            if (!f[0].toLowerCase(Locale.ROOT).contains("orders")) continue;
            for (Map<String, String> r : rows(f[1])) {
                String dt = pick(r, "주문일시", "order_dt", "일자");
                Matcher m = DATE.matcher(first(pick(r, "주문날짜", "date"), dt, f[0]));
                if (!m.find() || !m.group(1).equals(day)) continue;
                Matcher t = TIME.matcher(first(pick(r, "주문시각", "시각", "time"), dt));
                String time = t.find() ? t.group(1) : "";
                String ch = channel(pick(r, "채널", "channel", "플랫폼", "주문유형", "배달유형"));
                String no = pick(r, "주문번호", "전체주문번호", "order_no");
                if (!seen.add(ch + "|" + (no.isEmpty() ? time + ":" + pick(r, "실결제", "결제금액", "paid_amount") : no))) continue;
                long gross = num(pick(r, "주문금액", "order_amount", "총매출", "금액"));
                long disc = Math.abs(num(pick(r, "할인", "할인금액", "discount", "discount_amount")));
                long paid = num(pick(r, "결제금액", "실결제", "paid", "paid_amount"));
                if (paid == 0 && gross != 0) paid = Math.max(0, gross - disc);
                if (gross == 0) gross = paid;
                s.add(ch, 1, gross, net(ch, gross, disc, paid, num(pick(r, "사장님부담배달팁할인"))));
            }
        }
        if (hallGross > 0 || hallCount > 0) {
            s.add("hall", Math.max(1, hallCount), hallGross, net("hall", hallGross, 0, hallGross, 0));
        }
        return s;
    }

    /** tip: 사장님 부담 배달팁 할인(부가세 포함 금액) */
    static long net(String ch, long gross, long disc, long paid, long tip) {
        double b = 0, p = 0, ad = 0; long dlv = 0, agency = 0; boolean vat = true;
        long tipEx = tip > 0 ? (long) Math.floor(tip / 1.1) : 0;
        long bBase = Math.max(0, paid - Math.max(0, tip)), pBase = bBase;
        boolean parts = false;
        switch (ch) {
            case "baemin_od": b = 7.8; p = 2; dlv = 3300; parts = true; break;
            case "baemin_store": b = 6.8; p = 2; agency = 3000; parts = true; break;
            case "baemin_pick": b = 6.8; p = 3; break;
            case "coupang": b = 7.8; p = 3; dlv = 3300; ad = 5; bBase = gross; pBase = Math.max(0, gross - disc); break;
            case "yogiyo": b = 12.5; p = 3; agency = 3000; break;
            case "yogiyo_od": b = 9.7; p = 3; dlv = 2900; break;
            case "ddangyo": b = 2; agency = 3000; vat = false; break;
            case "hall": p = 1.5; vat = false; break;
            default: vat = false;
        }
        long broker = Math.round(bBase * b / 100), pg = Math.round(pBase * p / 100), adv = Math.round(bBase * ad / 100);
        long v = !vat ? 0 : parts
            ? Math.round(broker / 10.0) + Math.round(pg / 10.0) + Math.round(dlv / 10.0) + Math.round(tipEx / 10.0)
            : Math.round((broker + pg + dlv + adv) * 10 / 100.0);
        return paid - broker - pg - dlv - adv - v - tipEx - agency;
    }

    static String channel(String raw) {
        String s = raw.toLowerCase(Locale.ROOT);
        if (s.contains("쿠팡") || s.contains("coupang")) return "coupang";
        if (s.contains("요기")) return s.contains("요기배달") ? "yogiyo_od" : "yogiyo";
        if (s.contains("땡겨")) return "ddangyo";
        if (s.contains("배민") || s.contains("baemin"))
            return s.contains("가게") ? "baemin_store" : s.contains("포장") || s.contains("픽업") ? "baemin_pick" : "baemin_od";
        return s.contains("홀") || s.contains("hall") || s.contains("매장") ? "hall" : "direct";
    }

    static String label(long v) {
        return Math.abs(v) >= 10000 ? String.format(Locale.US, "%.1f만", v / 10000.0) : String.format(Locale.US, "%,d", v);
    }

    static long num(String v) {
        try { return Math.round(Double.parseDouble(v.replaceAll("[,\\s원]", ""))); } catch (NumberFormatException e) { return 0; }
    }
    private static String first(String... a) { for (String x : a) if (!x.isEmpty()) return x; return ""; }
    private static String pick(Map<String, String> r, String... keys) {
        for (String k : keys) { String v = r.get(k); if (v != null && !v.isEmpty()) return v; }
        return "";
    }

    static List<Map<String, String>> rows(String text) {
        List<List<String>> all = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean q = false;
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        text += "\n";
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (q) {
                if (c != '"') cur.append(c);
                else if (i + 1 < text.length() && text.charAt(i + 1) == '"') { cur.append('"'); i++; }
                else q = false;
            } else if (c == '"') q = true;
            else if (c == ',') { row.add(cur.toString()); cur.setLength(0); }
            else if (c == '\n') {
                row.add(cur.toString()); cur.setLength(0);
                for (String x : row) if (!x.isEmpty()) { all.add(row); break; }
                row = new ArrayList<>();
            } else if (c != '\r') cur.append(c);
        }
        List<Map<String, String>> out = new ArrayList<>();
        for (int i = 1; i < all.size(); i++) {
            Map<String, String> m = new HashMap<>();
            for (int k = 0; k < all.get(0).size(); k++)
                m.put(all.get(0).get(k).trim(), k < all.get(i).size() ? all.get(i).get(k).trim() : "");
            out.add(m);
        }
        return out;
    }
}
