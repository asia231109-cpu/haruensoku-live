'use strict';
/* 하루엔소쿠 계산 엔진 — 화면과 무관한 순수 함수만 둔다.
 * 수수료 표와 규칙은 매장 PC 의 autopilot.py 와 같다. 한쪽을 고치면 다른 쪽도 함께 고친다. */
const Engine = (() => {
  // 중개%, 결제%, 배달비, 대행비, 부가세%, parts: 부가세를 항목별로 반올림(배민 정산서 방식), est: 정산서로 확인하지 못한 추정
  const CHANNELS = {
    baemin:       { name: '배민',          color: '#12a8a0', broker: 7.8,  pg: 2,   dlv: 3300, agency: 0,    vat: 10, parts: true },
    baemin_store: { name: '배민 가게배달', color: '#0b7d77', broker: 6.8,  pg: 2,   dlv: 0,    agency: 3000, vat: 10, parts: true, est: true },
    baemin_pick:  { name: '배민 포장',     color: '#6cc9c4', broker: 6.8,  pg: 3,   dlv: 0,    agency: 0,    vat: 10, est: true },
    coupang:      { name: '쿠팡이츠',      color: '#2563eb', broker: 7.8,  pg: 3,   dlv: 3300, agency: 0,    vat: 10 },
    yogiyo:       { name: '요기요',        color: '#db2777', broker: 12.5, pg: 3,   dlv: 0,    agency: 3000, vat: 10, est: true },
    yogiyo_od:    { name: '요기배달',      color: '#9d174d', broker: 9.7,  pg: 3,   dlv: 2900, agency: 0,    vat: 10, est: true },
    ddangyo:      { name: '땡겨요',        color: '#ea580c', broker: 2,    pg: 0,   dlv: 0,    agency: 3000, vat: 0,  est: true },
    hall:         { name: '홀',            color: '#78716c', broker: 0,    pg: 1.5, dlv: 0,    agency: 0,    vat: 0,  est: true },
    direct:       { name: '기타',          color: '#a8a29e', broker: 0,    pg: 0,   dlv: 0,    agency: 0,    vat: 0 }
  };
  const COUPANG_ALL_AD_FROM = '2027-01-01';
  const COUPANG_FIRST = new Set(['27VVM1', 'CP-133205', '0XJJ7P', '04H9TF', '2HRTFK', '2D4V8M', '0YX5A3', '0A1M2Y', '097387', '0RM8W7', '1VN22W']);

  /** 정수 금액 × 퍼센트(소수 첫째 자리까지), 반올림 */
  const pct = (amount, percent) => Math.floor((amount * Math.round(percent * 10) + 500) / 1000);

  function num(v) {
    const s = String(v ?? '').replace(/[,원\s]/g, '');
    return s !== '' && Number.isFinite(Number(s)) ? Math.trunc(Number(s)) : null;
  }

  function channelOf(text) {
    const t = String(text || '').replace(/\s+/g, '');
    if (t.includes('요기')) return /요기배달|실속/.test(t) ? 'yogiyo_od' : 'yogiyo';
    if (t.includes('쿠팡')) return 'coupang';
    if (t.includes('땡겨')) return 'ddangyo';
    if (/기타|직접|계좌|현금|자체/.test(t)) return 'direct';
    if (/포장|픽업/.test(t)) return 'baemin_pick';
    if (t.includes('가게배달')) return 'baemin_store';
    return t.includes('배민') ? 'baemin' : 'direct';
  }

  /** 주문 1건의 예상 입금과 빠진 내역 */
  function settle(o) {
    const c = CHANNELS[o.ch];
    if (o.payout != null) return { net: o.payout - c.agency, agency: c.agency };
    const tip = Math.floor(Math.max(0, o.tipStore || 0) * 10 / 11);
    let broker, pg, ad = 0;
    if (o.ch === 'coupang') {
      broker = pct(o.gross, c.broker);
      pg = pct(Math.max(0, o.gross - o.disc), c.pg);
      if (o.date >= COUPANG_ALL_AD_FROM) ad = pct(o.gross, 5);
      else if (COUPANG_FIRST.has(o.no)) ad = pct(o.gross, 10);
    } else {
      const base = Math.max(0, o.paid - Math.max(0, o.tipStore || 0));
      broker = pct(base, c.broker);
      pg = pct(base, c.pg);
    }
    const vat = c.parts ? [broker, pg, c.dlv, tip].reduce((a, x) => a + pct(x, 10), 0) : pct(broker + pg + c.dlv + ad, c.vat);
    return { broker, pg, dlv: c.dlv, ad, vat, tip, agency: c.agency, net: o.paid - broker - pg - c.dlv - ad - vat - tip - c.agency };
  }

  function parseCsv(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], cur = '', quoted = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (quoted) {
        if (ch !== '"') cur += ch;
        else if (src[i + 1] === '"') { cur += '"'; i++; }
        else quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    const head = rows.shift() || [];
    return rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  }

  /** '로스카츠 (등심돈까스) x2, 알밥 x1' → [{name, qty}] (괄호 안 쉼표는 나누지 않는다) */
  function parseItems(text) {
    return String(text || '').split(/,(?![^()[\]]*[)\]])/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).map((s) => {
      const m = /^(.*?)\s*[x×]\s*(\d+)$/i.exec(s);
      return { name: m ? m[1] : s, qty: m ? Number(m[2]) : 1 };
    });
  }

  /** 상세 CSV → 주문 목록. 주소·요청사항은 읽지 않는다. 쿠팡은 배달비가 섞인 결제금액과 복구 중복을 걸러 낸다. */
  function parseOrders(text) {
    const out = [], seen = new Set();
    for (const r of parseCsv(text)) {
      let paid = num(r['결제금액']), gross = num(r['주문금액']);
      const disc = Math.abs(num(r['할인']) || 0), dt = r['주문일시'] || '';
      if (paid == null && gross == null || !/^\d{4}-\d\d-\d\d/.test(dt)) continue;
      paid ??= Math.max(0, gross - disc);
      gross ??= paid + disc;
      const o = { date: dt.slice(0, 10), time: dt.slice(11, 16), ch: channelOf(r['채널']), no: (r['주문번호'] || '').trim(), gross, paid, disc,
        payout: num(r['실입금']), tipStore: num(r['사장님부담배달팁할인']) || 0, items: r['주문내역'] || '', check: /확인/.test(r['검증'] || '') };
      if (o.ch === 'coupang') {
        const tip = num(r['배달팁']) || 0, due = gross - disc;
        if (paid % 100 && (tip > 0 && due === paid - tip || tip <= 0 && due >= 0 && due % 100 === 0 && paid > due && paid - due < 10000)) o.paid = due;
      }
      const key = [o.date, o.ch, o.no || dt].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ o, dt, unknown: (r['원문파일'] || '').includes('unknown_') });
    }
    const isCp = (x) => x.o.ch === 'coupang' && x.o.no.startsWith('CP-');
    const cp = new Set(out.filter(isCp).map((x) => x.dt));
    return out.filter((x) => !(x.o.ch === 'coupang' && !isCp(x) && x.unknown && cp.has(x.dt))).map((x) => x.o);
  }

  /** hall_sales.json → 날짜별 {gross, count, net, hours} */
  function parseHall(h) {
    const days = {};
    if (!h) return days;
    for (const b of [...(h.daily_history || []), h.yesterday, h.today]) {
      if (b && b.date) days[b.date] = { gross: b.gross_sales || 0, count: b.count || 0, net: (b.gross_sales || 0) - pct(b.gross_sales || 0, CHANNELS.hall.pg), hours: {} };
    }
    for (const [d, recs] of Object.entries(h.receipts_by_date || {})) {
      if (!recs || !recs.length) continue;
      const x = days[d] = { gross: 0, count: recs.length, net: 0, hours: {} };
      for (const r of recs) {
        const a = r.amount || 0, hh = Number(String(r.sale_time || r.time || '').slice(0, 2));
        x.gross += a;
        x.net += a - pct(a, CHANNELS.hall.pg);
        if (hh) x.hours[hh] = (x.hours[hh] || 0) + 1;
      }
    }
    for (const [d, menus] of Object.entries(h.menu_summary_by_date || {})) {
      if (days[d] && Array.isArray(menus)) days[d].menus = menus.map((m) => ({ name: m.name, qty: m.qty || 0 }));
    }
    return days;
  }

  const orderKey = (o) => `hq:order:${o.date}|${o.no}`;

  /** 하루 합계. marks[key] === false 인 주문은 사장님이 '빼기'로 컨펌한 것이라 제외한다. */
  function summarize(day, marks = {}) {
    const s = { count: 0, gross: 0, net: 0, by: {}, hours: {}, pending: [] };
    const add = (ch, n, gross, net) => {
      const b = s.by[ch] ||= { count: 0, gross: 0, net: 0 };
      for (const t of [b, s]) { t.count += n; t.gross += gross; t.net += net; }
    };
    for (const o of day?.orders || []) {
      const mark = marks[orderKey(o)];
      if (mark === false) continue;
      if (o.check && mark === undefined) s.pending.push(o);
      add(o.ch, 1, o.gross, settle(o).net);
      const h = Number(o.time.slice(0, 2));
      if (h) s.hours[h] = (s.hours[h] || 0) + 1;
    }
    if (day?.hall && (day.hall.count || day.hall.gross)) {
      add('hall', day.hall.count, day.hall.gross, day.hall.net);
      for (const [h, n] of Object.entries(day.hall.hours || {})) s.hours[h] = (s.hours[h] || 0) + n;
    }
    return s;
  }

  return { CHANNELS, pct, settle, parseCsv, parseItems, parseOrders, parseHall, summarize, orderKey };
})();
if (typeof module !== 'undefined') module.exports = Engine;
