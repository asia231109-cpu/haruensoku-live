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
    cash:         { name: '현금',          color: '#3f7d3a' },
    bank:         { name: '계좌이체',      color: '#6d5bd0' },
    own:          { name: '자체배달',      color: '#b7791f' },
    direct:       { name: '기타',          color: '#a8a29e' }
  };
  const HAND = { 현금: 'cash', 계좌이체: 'bank', 자체배달: 'own' }; // 직접 넣는 매출. 매장 PC 는 상세 CSV 의 결제방식으로, 폰은 hq:in:날짜|시각|종류 로 남긴다
  const YOGIYO = { adBroker: 10.9, ad: 10, plainBroker: 9.7, storeDisc: 2000, odDiscPct: 20 }; // 추천광고 주문 / 일반 주문, 영수증에 안 찍히는 가게부담 할인
  const baeminDlv = (date) => date >= '2027-01-01' ? 3400 : 3300;
  // 쿠팡 광고로 확인된 주문, 그리고 하루치 광고 주문을 모두 가려낸 날(쿠팡 광고 관리의 주문수·매출과 1원까지 일치)
  const COUPANG_DONE = new Set(['2026-12-31', '2027-01-01']);
  const COUPANG_AD = new Set(['27VVM1', 'CP-133205', '0XJJ7P', '04H9TF', '2HRTFK', '2D4V8M', '0YX5A3', '0A1M2Y', '097387', '0RM8W7', '1VN22W', '18A93N']);
  const adRate = (date) => date < '2027-01-01' ? 10 : 5; // 2026년 신규 고객 10%, 2027년 전체 5%

  /* 쿠팡 영수증의 할인에는 쿠팡이 내는 몫이 섞인다. 가게가 걸어 둔 할인(즉시 1,000 + 15,000원 이상 첫 주문 쿠폰 1,000 + 딱 1인분)보다
   * 큰 부분은 쿠팡 몫이라 입금에서 빠지지 않는다. 할인 설정을 바꾸면 이 표도 바꾼다. */
  const COUPANG_ONE = [[/냉모밀|알밥|에비텐우동/, 800], [/가라아게동/, 1000], [/로스카츠/, 1500]];
  const COUPANG_STORE_DISC = { '2C5UAE': 2900, '0A1M2Y': 1000 }; // 2026-12-31 정산서로 확인한 가게 몫
  function coupangStoreDisc(o) {
    if (COUPANG_STORE_DISC[o.no]) return COUPANG_STORE_DISC[o.no];
    if (o.date < '2027-01-01') return o.disc;
    const one = parseItems(o.items).reduce((a, x) => a + (COUPANG_ONE.find(([re]) => re.test(x.name.replace(/\(.*/, '')))?.[1] || 0) * x.qty, 0);
    return Math.min(o.disc, 1000 + (o.gross >= 15000 ? 1000 : 0) + one);
  }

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

  /** 영수증으로 계산. opt.pg = 배민 결제수수료 3%, opt.ad = 쿠팡 광고 / 요기요 추천광고로 들어온 주문인지 */
  function formula(o, opt) {
    const c = CHANNELS[o.ch], lines = [];
    const take = (name, n) => { if (n) lines.push([name, -n]); return n; };
    let net;
    if (o.ch.startsWith('baemin')) {
      const tipIn = Math.max(0, o.tipStore || 0), base = Math.max(0, o.paid - tipIn), od = o.ch === 'baemin';
      const fees = [take('중개이용료', pct(base, c.broker)), take('결제정산수수료', opt.pg ? pct(base, 3) : pct(Math.max(0, base - (od ? tipIn >> 1 : 0)), c.pg)), // 가게가 낸 배달팁 할인이 있으면 기준액이 그 절반만큼 더 낮다(정산서 2건 일치, 둘 다 1,900원)
       
        take('배달비', od ? baeminDlv(o.date) : 0), take('배달팁 할인비용', Math.floor(tipIn * 10 / 11))];
      net = o.paid - fees.reduce((a, x) => a + x, 0) - take('부가세', fees.reduce((a, x) => a + pct(x, 10), 0));
      if (o.gross > o.paid) lines.unshift(['고객할인비용', o.paid - o.gross]);
    } else if (o.ch === 'coupang') {
      const disc = coupangStoreDisc(o);
      const fees = [take('중개이용료', pct(o.gross, c.broker)), take('결제대행사 수수료', pct(Math.max(0, o.gross - disc), c.pg)),
        take('배달비', c.dlv), take('광고비', pct(o.gross, (opt.ad ?? COUPANG_AD.has(o.no)) ? adRate(o.date) : 0))].reduce((a, x) => a + x, 0);
      net = o.gross - disc - fees - take('부가세', pct(fees, 10));
      if (disc) lines.unshift(['쿠폰·즉시할인', -disc]);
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

  /** 영수증만으로 가릴 수 없는 경우의 수. 첫 번째가 화면에 보이는 계산값이다. */
  function variants(o) {
    const opts = o.ch.startsWith('baemin') ? [{}, { pg: true }] : o.ch.startsWith('yogiyo') ? (o.tip > 0 ? [{ ad: true }, { ad: false }] : [{ ad: false }, { ad: true }]) // 요기패스 주문(배달료가 찍힘)은 추천광고 요율, 아니면 일반 요율: 정산서 4건 모두 일치
      : o.ch === 'coupang' ? (COUPANG_AD.has(o.no) || COUPANG_DONE.has(o.date) ? [{}] : [{}, { ad: true }]) : [{}];
    return opts.map((x) => formula(o, x));
  }

  /** 주문 1건의 입금액. 플랫폼 정산서(actual)가 있으면 확정, 마감 합계로 좁혀졌으면(fit) 그 값, 아니면 계산값과 범위(lo~hi). */
  function settle(o, fit) {
    if (o.actual) return { ...o.actual, lo: o.actual.net, hi: o.actual.net, sure: true };
    const all = variants(o), pick = fit == null ? null : all.find((v) => v.net === fit);
    if (pick) return { ...pick, lo: fit, hi: fit, sure: false, fit: true };
    const nets = all.map((v) => v.net);
    return { ...all[0], lo: Math.min(...nets), hi: Math.max(...nets), sure: false };
  }

  const GROUPS = { baemin: '배민', coupang: '쿠팡이츠', yogiyo: '요기요', ddangyo: '땡겨요' };
  const groupOf = (ch) => Object.keys(GROUPS).find((g) => ch.startsWith(g));
  const totalKey = (date, group) => `hq:day:${date}|${group}`;

  /** 마감 맞추기: 플랫폼 하루 합계(total)와 1원까지 맞는 조합을 찾는다.
   *  모든 조합에서 값이 같은 주문만 nets 에 넣는다. 맞는 조합이 없으면 found=false(합계만 쓴다). */
  /* 쿠팡 광고 찾기: 쿠팡 '광고 관리'에 나온 그날의 광고 주문수·광고 매출(누적)로 어느 주문이 광고였는지 가린다.
   * 쿠팡 숫자는 한 시간마다 바뀌므로 LAG 분 안에 들어온 주문은 '광고 아님'으로 단정하지 않는다. */
  const AD_PREFIX = 'hq:ad:', AD_UNIT = 1e8, LAG = 75;
  const adKey = (date, time) => `${AD_PREFIX}${date}|${time}`;
  const adValue = (count, sales) => count * AD_UNIT + sales;
  const adReadings = (marks, date) => Object.entries(marks).filter(([k, v]) => k.startsWith(adKey(date, '')) && typeof v === 'number')
    .map(([k, v]) => ({ key: k, time: k.slice(-5), count: Math.floor(v / AD_UNIT), sales: v % AD_UNIT })).sort((a, b) => a.time.localeCompare(b.time));
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const adOf = (o) => COUPANG_AD.has(o.no) ? true : o.actual ? o.actual.lines.some(([n, v]) => n === '광고비' && v) : COUPANG_DONE.has(o.date) ? false : null;
  /** → {found, ads: {주문키: true|false}}. 맞는 조합이 여럿이면 모든 조합에서 같은 주문만 넣는다. */
  function findAds(orders, readings) {
    const list = orders.slice().sort((a, b) => a.time.localeCompare(b.time)), at = readings.map((r) => minutes(r.time)), ads = {};
    const goal = readings.map((r, k) => [r.count - (readings[k - 1]?.count || 0), r.sales - (readings[k - 1]?.sales || 0)]);
    if (goal.some(([n, w]) => n < 0 || w < 0)) return { found: false, ads };
    // 상태 = 확인 회차마다 아직 못 채운 [건수, 매출]. 회차 k 의 광고 주문은 그 시각 이전, 직전 확인의 LAG 분 전 이후에 들어온 것
    const steps = list.map((o) => {
      const t = minutes(o.time), known = adOf(o), ks = at.flatMap((x, k) => t <= x && (!k || t > at[k - 1] - LAG) ? [k] : []);
      const recent = t > at.at(-1) - LAG;
      return { o, known, recent, next: (s) => [...(known && !recent && ks.length ? [] : [[s, false]]), ...(known === false ? [] : ks.flatMap((k) => s[k][0] >= 1 && s[k][1] >= o.gross ? [[s.map((x, j) => j === k ? [x[0] - 1, x[1] - o.gross] : x), true]] : []))] };
    });
    const ahead = [new Map([[JSON.stringify(goal), goal]])];
    for (const st of steps) {
      const m = new Map();
      for (const s of ahead.at(-1).values()) for (const [n] of st.next(s)) m.set(JSON.stringify(n), n);
      if (m.size > 60000) return { found: true, ads };
      ahead.push(m);
    }
    let good = new Set([JSON.stringify(goal.map(() => [0, 0]))].filter((k) => ahead.at(-1).has(k)));
    if (!good.size) return { found: false, ads };
    for (let i = steps.length - 1; i >= 0; i--) {
      const st = steps[i], can = new Set(), prev = new Set();
      for (const [k, s] of ahead[i]) for (const [n, ad] of st.next(s)) if (good.has(JSON.stringify(n))) { can.add(ad); prev.add(k); }
      if (can.size === 1 && (can.has(true) || !st.recent)) ads[orderKey(st.o)] = can.has(true);
      good = prev;
    }
    return { found: true, ads };
  }

  const memo = new Map(); // 화면을 그릴 때마다 다시 풀지 않게
  function reconcile(orders, total, fits = {}) {
    const opts = orders.map((o) => o.actual ? [o.actual.net] : fits[orderKey(o)] != null ? [fits[orderKey(o)]] : [...new Set(variants(o).map((v) => v.net))]);
    const id = JSON.stringify([total, orders.map(orderKey), opts]);
    if (!memo.has(id)) memo.set(id, solve(orders, opts, total));
    return memo.get(id);
  }
  function solve(orders, opts, total) {
    const spread = (sets, list) => { for (const ns of list) sets.push(new Set([...sets.at(-1)].flatMap((s) => ns.map((n) => s + n)))); return sets; };
    const front = spread([new Set([0])], opts), back = spread([new Set([0])], opts.slice().reverse()).reverse();
    const nets = {};
    orders.forEach((o, i) => {
      const can = opts[i].filter((n) => [...front[i]].some((s) => back[i + 1].has(total - s - n)));
      if (can.length === 1) nets[orderKey(o)] = can[0];
    });
    return { found: front.at(-1).has(total), nets };
  }

  /** 메뉴 원가 합계. 원가표에 없는 메뉴가 하나라도 있으면 missing 에 적고 합계는 내지 않는다. 옵션·포장재는 들어 있지 않다. */
  const COST_ALIAS = { '치즈돈카츠': '치즈카츠', '모듬카츠': '모둠카츠', '카츠동': '돈카츠돈부리', '가라아게동': '치킨가라아게돈부리', '에비텐우동': '새우튀김우동' };
  function costOf(items, costs) {
    const list = parseItems(items), missing = [];
    let cost = 0;
    for (const x of list) {
      const base = x.name.split(' - ')[0].replace(/\((?!생선)[^)]*\)/g, '').replace(/\s+/g, '');
      const c = costs[COST_ALIAS[base] || base];
      if (c == null) missing.push(x.name); else cost += c * x.qty;
    }
    return { cost: list.length && !missing.length ? cost : null, missing };
  }
  /** 남는 돈 = 입금액에서 부가세(1/11)와 메뉴 원가를 뺀 값 */
  const marginOf = (net, cost) => Math.round(net / 1.1 - cost);

  /** settlements.csv: 플랫폼 정산서에서 온 확정 금액. 주문번호(전체)로 짝을 맞춘다. */
  function parseStatements(text) {
    return Object.fromEntries(parseCsv(text).filter((r) => r.no && num(r.net) != null).map((r) => [r.no,
      { net: num(r.net), lines: [['할인', 'disc'], ['받은 배달비', 'tip'], ['중개 수수료', 'broker'], ['결제 수수료', 'pg'], ['배달비', 'dlv'], ['배달팁 할인', 'tipdisc'], ['광고비', 'ad'], ['부가세', 'vat']].map(([n, k]) => [n, num(r[k]) || 0]).filter((x) => x[1]), payday: r.payday || '' }]));
  }

  /* 입금일: 배민은 영업일 3일 뒤(1/1 → 1/6), 요기요는 5일 뒤(12/30 → 1/7, 1/1 → 1/8). 정산서로 확인한 것만 둔다. */
  const PAY_DAYS = { baemin: 3, yogiyo: 5 };
  const HOLIDAYS = new Set(['2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-05', '2027-05-13']);
  function payday(group, date) {
    let left = PAY_DAYS[group];
    if (!left) return null;
    const d = new Date(`${date}T00:00:00Z`);
    while (left) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6 && !HOLIDAYS.has(d.toISOString().slice(0, 10))) left--; }
    return d.toISOString().slice(0, 10);
  }
  const parseDeposits = (text) => parseCsv(text).filter((r) => GROUPS[r.source] && num(r.amount) > 0).map((r) => ({ date: r.received_at.slice(0, 10), group: r.source, amount: num(r.amount) }));
  /** 그날 통장에 들어온 돈과, 그날 들어올 주문들의 계산값(lo~hi). 기록이 없는 날은 비교하지 않는다(calc=null). */
  function checkDeposits(deposits, days, marks = {}) {
    const by = {};
    for (const x of deposits) { const k = `${x.date}|${x.group}`; (by[k] ||= { ...x, amount: 0 }).amount += x.amount; }
    return Object.values(by).map((x) => {
      const from = Object.keys(days).filter((d) => payday(x.group, d) === x.date).sort(), t = { lo: 0, hi: 0, net: 0, n: 0 };
      for (const d of from) for (const o of days[d].orders || []) if (groupOf(o.ch) === x.group && marks[orderKey(o)] !== false) { const s = settle(o); t.lo += s.lo; t.hi += s.hi; t.net += s.net; t.n++; }
      return { ...x, from, calc: t.n ? t : null, gap: t.n ? x.amount - t.net : null };
    }).sort((a, b) => b.date.localeCompare(a.date));
  }

  /* 쿠팡이츠 주간 광고 리포트(카카오톡). 어느 주문인지는 안 나오지만 한 주의 광고비 합계는 정해진다. */
  function parseAdReports(text) {
    const by = {};
    for (const r of parseCsv(text)) if (/^\d{4}-\d\d-\d\d$/.test(r.from) && /^\d{4}-\d\d-\d\d$/.test(r.to) && num(r.sales) != null) by[r.from] = { from: r.from, to: r.to, orders: num(r.orders) || 0, sales: num(r.sales) };
    return Object.values(by).sort((a, b) => b.from.localeCompare(a.from));
  }
  /** fee = 그 주 광고비(부가세 포함). 광고 요율이 주중에 바뀐 주는 null. net = 그 주 주문을 모두 갖고 있을 때의 쿠팡 입금 합계 */
  function checkAds(reports, days, marks = {}) {
    const first = Object.keys(days).filter((d) => (days[d].orders || []).length).sort()[0];
    return reports.map((r) => {
      const same = adRate(r.from) === adRate(r.to), ad = pct(r.sales, adRate(r.from)), fee = same ? ad + pct(ad, 10) : null;
      const list = Object.keys(days).filter((d) => d >= r.from && d <= r.to).flatMap((d) => days[d].orders || []).filter((o) => o.ch === 'coupang' && marks[orderKey(o)] !== false);
      const full = first && first <= r.from && list.length >= r.orders && list.reduce((a, o) => a + o.gross, 0) >= r.sales;
      return { ...r, fee, count: list.length, net: same && full ? list.reduce((a, o) => a + formula(o, { ad: false }).net, 0) - fee : null };
    });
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
      if (o.ch === 'direct') o.ch = HAND[(r['결제방식'] || '').trim()] || 'direct';
      o.tipStore = tipShare(o, o.tipStore, num(r['기본배달팁']) == null ? null : num(r['배달팁할인']) || 0);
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

  /** 배민 통합할인(가게부담 2,000원)은 음식값에서 먼저 쓰고 남으면 배달팁에서 깎는다. 음식 할인이 1,000원 이하면 나머지가 배달팁 할인이다.
   *  12/30 정산(중개 47,851 · 팁할인 5,363)과 12/31 MX2G·SM7S, 1/1 J95A, 1/2 C0C9 로 확인. 1,700원처럼 어중간한 할인은 남는 돈이 없었다. */
  const STORE_DISC = 2000;
  function tipShare(o, printed, tipDisc) {
    if (printed || o.ch !== 'baemin' || o.disc > 1000) return printed || 0;
    const left = STORE_DISC - o.disc;
    return tipDisc == null ? left : Math.min(left, Math.abs(tipDisc));
  }

  /** 매출로 잡는 금액(사장님 장부 기준): 쿠팡은 할인 전 주문금액, 나머지는 가게 할인을 뺀 결제금액. 12/31·1/1·1/2 장부와 1원까지 일치 */
  const salesOf = (o) => o.ch === 'coupang' ? o.gross : o.paid;

  const orderKey = (o) => `hq:order:${o.date}|${o.no}`;

  /** 폰에서 직접 넣은 현금·계좌이체·자체배달 → 주문과 같은 모양. 지우면 값이 false 가 된다. */
  function handOrders(marks, date) {
    const out = [];
    for (const [k, v] of Object.entries(marks)) {
      const m = /^hq:in:(\d{4}-\d\d-\d\d)\|(\d{6})\|(cash|bank|own)$/.exec(k);
      if (m && m[1] === date && typeof v === 'number' && v > 0) out.push({ date, time: `${m[2].slice(0, 2)}:${m[2].slice(2, 4)}`, ch: m[3], no: `IN-${m[2]}-${m[3]}`, gross: v, paid: v, disc: 0, full: '', tip: 0, options: 0, tipStore: 0, items: '', check: false, hand: k });
    }
    return out;
  }
  const handKey = (date, time, ch) => `hq:in:${date}|${time.replace(/:/g, '')}|${ch}`;

  /** 하루 합계. marks[key] === false 인 주문은 사장님이 '빼기'로 컨펌한 것이라 제외한다. */
  function summarize(day, marks = {}, date = '') {
    const s = { count: 0, gross: 0, net: 0, sure: 0, open: 0, lo: 0, hi: 0, by: {}, hours: {}, pending: [] };
    const add = (ch, n, gross, net) => {
      const b = s.by[ch] ||= { count: 0, gross: 0, net: 0 };
      for (const t of [b, s]) { t.count += n; t.gross += gross; t.net += net; }
    };
    const groups = {};
    for (const o of day?.orders || []) if (marks[orderKey(o)] !== false && groupOf(o.ch)) (groups[groupOf(o.ch)] ||= []).push(o);
    s.fits = {}; s.totals = {};
    const day1 = groups.coupang?.[0].date, seen = day1 ? adReadings(marks, day1) : [];
    if (seen.length) {
      const r = findAds(groups.coupang, seen);
      for (const o of groups.coupang) if (!o.actual && r.ads[orderKey(o)] != null) s.fits[orderKey(o)] = formula(o, { ad: r.ads[orderKey(o)] }).net;
      s.ads = { found: r.found, fixed: groups.coupang.filter((o) => adOf(o) != null || r.ads[orderKey(o)] != null).length, count: groups.coupang.length, last: seen.at(-1) };
    }
    for (const [g, list] of Object.entries(groups)) {
      const total = marks[totalKey(list[0].date, g)];
      if (typeof total !== 'number' || total <= 0) continue;
      const r = reconcile(list, total, s.fits);
      Object.assign(s.fits, r.nets);
      s.totals[g] = { total, found: r.found, fixed: Object.keys(r.nets).length, count: list.length };
    }
    for (const o of [...(day?.orders || []), ...handOrders(marks, date)]) {
      const mark = marks[orderKey(o)];
      if (mark === false) continue;
      if (o.check && mark === undefined) s.pending.push(o);
      const t = settle(o, s.fits[orderKey(o)]), tot = s.totals[groupOf(o.ch)];
      if (tot) { const raw = settle(o); tot.calc = (tot.calc || 0) + t.net; tot.lo = (tot.lo || 0) + raw.lo; tot.hi = (tot.hi || 0) + raw.hi; }
      add(o.ch, 1, salesOf(o), t.net);
      s.lo += t.lo; s.hi += t.hi;
      if (groupOf(o.ch)) s[t.sure ? 'sure' : 'open']++;
      const h = Number(o.time.slice(0, 2));
      if (h) s.hours[h] = (s.hours[h] || 0) + 1;
    }
    for (const [g, t] of Object.entries(s.totals)) { // 합계는 플랫폼 금액이 기준이다
      const gap = t.total - t.calc, main = Object.keys(s.by).find((ch) => groupOf(ch) === g);
      s.net += gap; s.by[main].net += gap;
    }
    if (day?.hall && (day.hall.count || day.hall.gross)) {
      add('hall', day.hall.count, day.hall.gross, day.hall.net);
      s.lo += day.hall.net; s.hi += day.hall.net;
      for (const [h, n] of Object.entries(day.hall.hours || {})) s.hours[h] = (s.hours[h] || 0) + n;
    }
    return s;
  }

  return { CHANNELS, GROUPS, HAND, salesOf, handOrders, handKey, pct, formula, settle, groupOf, totalKey, adKey, adValue, adReadings, findAds, adDone: (date) => COUPANG_DONE.has(date), reconcile, costOf, marginOf, parseStatements, parseCsv, parseItems, parseOrders, parseHall, summarize, orderKey, payday, parseDeposits, checkDeposits, parseAdReports, checkAds };
})();
if (typeof module !== 'undefined') module.exports = Engine;
