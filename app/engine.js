'use strict';
/* 하루엔소쿠 계산 엔진 — 화면과 무관한 순수 함수만 둔다.
 * 금액은 플랫폼이 가게에 입금하는 돈이다(직접 부른 배달대행비는 포함하지 않는다).
 * 수수료 표와 규칙은 매장 PC 의 autopilot.py 와 같다. 한쪽을 고치면 다른 쪽도 함께 고친다. */
const Engine = (() => {
  // 요율은 전부 부가세 별도. alt: 영수증만으로는 알 수 없어 달라질 수 있는 값, est: 정산서로 확인이 덜 된 채널
  const CHANNELS = {
    baemin:       { name: '배민',          color: '#12a8a0', broker: 7.8, pg: 2 },
    baemin_store: { name: '배민 가게배달', color: '#0b7d77', broker: 6.8, pg: 2, est: true },
    baemin_pick:  { name: '배민 포장',     color: '#6cc9c4', broker: 6.8, pg: 3, est: true },
    coupang:      { name: '쿠팡이츠',      color: '#2563eb', broker: 7.8, pg: 3, dlv: 3300 },
    yogiyo:       { name: '요기요',        color: '#db2777', pg: 3, dlv: 0 },
    yogiyo_od:    { name: '요기배달',      color: '#9d174d', pg: 2.1, dlv: 2900 },
    ddangyo:      { name: '땡겨요',        color: '#ea580c', broker: 2, pg: 3, est: true },
    hall:         { name: '홀',            color: '#78716c', pg: 1.5, est: true },
    direct:       { name: '기타',          color: '#a8a29e' }
  };
  const YOGIYO = { adBroker: 10.9, ad: 10, plainBroker: 9.7, storeDisc: 2000, odDiscPct: 20 }; // 추천광고 주문 / 일반 주문, 영수증에 안 찍히는 가게부담 할인
  const baeminDlv = (date) => date >= '2027-01-01' ? 3400 : 3300;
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

  /** 부가세를 더한 수수료(요기요는 부가세 포함 금액으로 정산한다), 반올림 */
  const pctVat = (amount, percent) => Math.floor((amount * Math.round(percent * 10) * 11 + 5000) / 10000);

  /** 영수증으로 계산. opt.pg = 배민 결제수수료 3%, opt.ad = 쿠팡 광고 주문 / 요기요 추천광고 주문 */
  function formula(o, opt) {
    const c = CHANNELS[o.ch], lines = [];
    const take = (name, n) => { if (n) lines.push([name, -n]); return n; };
    let net;
    if (o.ch.startsWith('baemin')) {
      const tipIn = Math.max(0, o.tipStore || 0), base = Math.max(0, o.paid - tipIn), od = o.ch === 'baemin';
      const fees = [take('중개이용료', pct(base, c.broker)), take('결제정산수수료', pct(base, opt.pg ? 3 : c.pg)),
        take('배달비', od ? baeminDlv(o.date) : 0), take('배달팁 할인비용', Math.floor(tipIn * 10 / 11))];
      net = o.paid - fees.reduce((a, x) => a + x, 0) - take('부가세', fees.reduce((a, x) => a + pct(x, 10), 0));
      if (o.gross > o.paid) lines.unshift(['고객할인비용', o.paid - o.gross]);
    } else if (o.ch === 'coupang') {
      const first = o.date < '2027-01-01' && COUPANG_FIRST.has(o.no);
      const fees = [take('중개이용료', pct(o.gross, c.broker)), take('결제대행사 수수료', pct(Math.max(0, o.gross - o.disc), c.pg)),
        take('배달비', c.dlv), take('광고비', first ? pct(o.gross, 10) : opt.ad ? pct(o.gross, 5) : 0)].reduce((a, x) => a + x, 0);
      net = o.paid - fees - take('부가세', pct(fees, 10));
      if (o.disc) lines.unshift(['쿠폰·즉시할인', -o.disc]);
    } else if (o.ch.startsWith('yogiyo')) {
      const od = o.ch === 'yogiyo_od', tip = od ? 0 : o.tip || 0;
      const disc = take('가게부담 할인', o.disc || (od ? pct(o.gross - (o.options || 0), YOGIYO.odDiscPct) : Math.min(YOGIYO.storeDisc, o.gross)));
      const base = o.gross - disc;
      net = base + tip - take('주문중개 이용료', pctVat(base, opt.ad ? YOGIYO.adBroker : YOGIYO.plainBroker)) - take('외부결제 이용료', pctVat(base + tip, c.pg))
        - take('추천광고 이용료', opt.ad ? pctVat(base, YOGIYO.ad) : 0) - take('배달대행 이용료', pctVat(c.dlv, 100));
      if (tip) lines.unshift(['받은 배달요금', tip]);
    } else if (o.ch === 'ddangyo') {
      const floorVat = (n, p) => { const x = Math.floor(n * p / 100); return x + Math.floor(x / 10); };
      const base = o.gross - o.disc, tip = o.tip || 0;
      net = base + tip - take('주문중개 이용료', floorVat(base, c.broker)) - take('결제정산 이용료', floorVat(base + tip, c.pg));
      if (tip) lines.unshift(['받은 배달비', tip]);
      if (o.disc) lines.unshift(['할인', -o.disc]);
    } else net = o.paid - take('결제수수료', c.pg ? pct(o.paid, c.pg) : 0);
    return { net, lines };
  }

  /** 주문 1건의 입금액. 플랫폼 정산서가 있으면 그 값이 확정이고, 없으면 계산값과 달라질 수 있는 범위(lo~hi)를 준다. */
  function settle(o) {
    if (o.actual) return { ...o.actual, lo: o.actual.net, hi: o.actual.net, sure: true };
    const yo = o.ch.startsWith('yogiyo'), main = formula(o, { ad: yo });
    const alts = [main.net];
    if (o.ch.startsWith('baemin')) alts.push(formula(o, { pg: true }).net);
    if (yo) alts.push(formula(o, { ad: false }).net);
    if (o.ch === 'coupang') alts.push(formula(o, { ad: true }).net);
    return { ...main, lo: Math.min(...alts), hi: Math.max(...alts), sure: false };
  }

  /** settlements.csv: 플랫폼 정산서에서 온 확정 금액. 주문번호(전체)로 짝을 맞춘다. */
  function parseStatements(text) {
    return Object.fromEntries(parseCsv(text).filter((r) => r.no && num(r.net) != null).map((r) => [r.no,
      { net: num(r.net), lines: [['할인', 'disc'], ['받은 배달비', 'tip'], ['중개 수수료', 'broker'], ['결제 수수료', 'pg'], ['배달비', 'dlv'], ['배달팁 할인', 'tipdisc'], ['광고비', 'ad'], ['부가세', 'vat']].map(([n, k]) => [n, num(r[k]) || 0]).filter((x) => x[1]), payday: r.payday || '' }]));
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
        full: (r['전체주문번호'] || '').trim(), tip: num(r['배달팁']) || 0,
        options: [...(r['메뉴상세'] || '').matchAll(/\+\s*([\d,]+)/g)].reduce((a, m) => a + num(m[1]), 0), tipStore: num(r['사장님부담배달팁할인']) || 0, items: r['주문내역'] || '', check: /확인/.test(r['검증'] || '') };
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
    const s = { count: 0, gross: 0, net: 0, sure: 0, open: 0, lo: 0, hi: 0, by: {}, hours: {}, pending: [] };
    const add = (ch, n, gross, net) => {
      const b = s.by[ch] ||= { count: 0, gross: 0, net: 0 };
      for (const t of [b, s]) { t.count += n; t.gross += gross; t.net += net; }
    };
    for (const o of day?.orders || []) {
      const mark = marks[orderKey(o)];
      if (mark === false) continue;
      if (o.check && mark === undefined) s.pending.push(o);
      const t = settle(o);
      add(o.ch, 1, o.gross, t.net);
      s.lo += t.lo; s.hi += t.hi;
      s[t.sure ? 'sure' : 'open']++;
      const h = Number(o.time.slice(0, 2));
      if (h) s.hours[h] = (s.hours[h] || 0) + 1;
    }
    if (day?.hall && (day.hall.count || day.hall.gross)) {
      add('hall', day.hall.count, day.hall.gross, day.hall.net);
      s.lo += day.hall.net; s.hi += day.hall.net;
      for (const [h, n] of Object.entries(day.hall.hours || {})) s.hours[h] = (s.hours[h] || 0) + n;
    }
    return s;
  }

  return { CHANNELS, pct, formula, settle, parseStatements, parseCsv, parseItems, parseOrders, parseHall, summarize, orderKey };
})();
if (typeof module !== 'undefined') module.exports = Engine;
