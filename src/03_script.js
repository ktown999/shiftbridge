<script>
'use strict';
(function () {
  /* ============================================================
     시프트브릿지 ShiftBridge — 브라우저 로컬 근무표·급여·임금명세서
     COREBRIDGE (bridgeco31@gmail.com)
     ============================================================ */
  var CFG = {
    KEY: 'shiftbridge.v1',
    CHECKOUT_URL: '',                     /* 결제 링크가 나오면 여기에 연결 */
    EMAIL: 'bridgeco31@gmail.com',
    FREE_EMPLOYEES: 5,
    FREE_STORES: 1,
    PRO_PRICE: 9900,
    TRIAL_DAYS: 30,
    /* 2026년 근로자 부담 요율 */
    RATE: { pension: 0.0475, health: 0.03595, ltcOfHealth: 0.1314, employ: 0.009 },
    /* 사업주 부담(참고) */
    ER: { pension: 0.0475, health: 0.03595, ltcOfHealth: 0.1314, employ: 0.0115, severance: 1 / 12 }
  };
  var DAYS = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------------- utils ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) {
    if (!s) return null;
    var p = String(s).split('-');
    if (p.length !== 3) return null;
    var y = +p[0], m = +p[1], d = +p[2];
    if (!y || !m || !d) return null;
    var dt = new Date(y, m - 1, d);
    return isNaN(dt.getTime()) ? null : dt;
  }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function sameDay(a, b) { return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function tmin(t) { if (!t) return null; var p = String(t).split(':'); if (p.length < 2) return null; var h = +p[0], m = +p[1]; if (isNaN(h) || isNaN(m)) return null; return h * 60 + m; }
  function durMin(s, e) { var a = tmin(s), b = tmin(e); if (a == null || b == null) return 0; if (b <= a) b += 1440; return b - a; }
  function nightMin(s, e) {
    var a = tmin(s), b = tmin(e);
    if (a == null || b == null) return 0;
    if (b <= a) b += 1440;
    var wins = [[-120, 360], [1320, 1800], [2760, 3240]], total = 0;
    for (var i = 0; i < wins.length; i++) {
      var lo = Math.max(a, wins[i][0]), hi = Math.min(b, wins[i][1]);
      if (hi > lo) total += hi - lo;
    }
    return total;
  }
  function won(n) { return Math.round(n || 0).toLocaleString('ko-KR'); }
  function hLabel(mins) {
    var h = mins / 60;
    return (Math.round(h * 10) / 10).toLocaleString('ko-KR');
  }
  function uid() { return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function r10(n) { return Math.floor(n / 10) * 10; }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var toastT;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  /* ---------------- state ---------------- */
  function defaultShift(offDays) {
    var s = {};
    for (var w = 0; w < 7; w++) {
      var off = offDays.indexOf(w) >= 0;
      s[w] = { off: off, start: '09:00', end: '18:00', breakMin: 60 };
    }
    return s;
  }
  function defaultShop() {
    return {
      name: '', owner: '', bizNo: '', size5: true, holiday: 0, weekStart: 1,
      payDay: '매월 10일', payMethod: '근로자 명의 계좌 이체', minWage: 10700
    };
  }
  /* 한 매장 = 사업장 정보 + 직원 + 근무 기록 + 직접 입력 소득세 */
  function newStore() {
    return {
      id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      shop: defaultShop(), employees: [], records: {}, tax: {}
    };
  }
  function defaultState() {
    var now = new Date();
    var st = newStore();
    return {
      v: 1,
      shop: st.shop,
      employees: st.employees,
      records: st.records,   /* 'empId|YYYY-MM-DD' -> { plan:{off,start,end,breakMin}, act:{status,start,end,breakMin} } */
      tax: st.tax,           /* 'empId|YYYY-MM' -> 소득세 직접 입력값 */
      stores: [st],
      storeId: st.id,
      trialStart: null,
      ui: { view: 'emp', weekStart: ymd(startOfWeek(now)), month: now.getFullYear() + '-' + pad(now.getMonth() + 1) }
    };
  }
  var state = defaultState();

  /* 위쪽 shop·employees·records·tax 는 늘 '지금 보고 있는 매장'의 자료를 가리킨다. */
  function activeStore() {
    var list = state.stores || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === state.storeId) return list[i];
    return list[0] || null;
  }
  function syncStore() {
    var st = activeStore();
    if (!st) return;
    st.shop = state.shop; st.employees = state.employees; st.records = state.records; st.tax = state.tax;
  }
  function useStore(id) {
    syncStore();
    var list = state.stores || [];
    var st = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) st = list[i];
    if (!st) return false;
    state.storeId = st.id;
    state.shop = st.shop; state.employees = st.employees; state.records = st.records; state.tax = st.tax;
    return true;
  }

  function storeFrom(raw) {
    var st = newStore();
    if (!raw || typeof raw !== 'object') return st;
    if (raw.id) st.id = String(raw.id);
    if (raw.shop) for (var k in st.shop) if (Object.prototype.hasOwnProperty.call(raw.shop, k)) st.shop[k] = raw.shop[k];
    st.employees = Array.isArray(raw.employees) ? raw.employees : [];
    st.records = raw.records && typeof raw.records === 'object' ? raw.records : {};
    st.tax = raw.tax && typeof raw.tax === 'object' ? raw.tax : {};
    return st;
  }
  function migrate(o) {
    var s = defaultState();
    if (!o || typeof o !== 'object') return s;
    var list = [];
    if (Array.isArray(o.stores) && o.stores.length) {
      o.stores.forEach(function (raw) { list.push(storeFrom(raw)); });
    }
    if (!list.length) {
      /* 예전 형식(매장 하나) 백업 파일도 그대로 살린다 */
      list.push(storeFrom({ shop: o.shop, employees: o.employees, records: o.records, tax: o.tax }));
    }
    var use = list[0];
    if (o.storeId) list.forEach(function (st) { if (st.id === o.storeId) use = st; });
    s.stores = list;
    s.storeId = use.id;
    s.shop = use.shop; s.employees = use.employees; s.records = use.records; s.tax = use.tax;
    s.stores.forEach(function (st) {
      st.employees.forEach(function (e) {
        e.id = e.id || uid();
        e.wage = +e.wage || 0;
        e.dependents = +e.dependents || 1;
        if (!e.shift || typeof e.shift !== 'object') e.shift = defaultShift([0, 6]);
        for (var w = 0; w < 7; w++) {
          if (!e.shift[w]) e.shift[w] = { off: true, start: '09:00', end: '18:00', breakMin: 60 };
          e.shift[w].breakMin = +e.shift[w].breakMin || 0;
        }
        if (!Array.isArray(e.allowances)) e.allowances = [];
        if (!e.weekly) e.weekly = 'auto';
        if (!e.payType) e.payType = 'insurance';
      });
    });
    s.trialStart = o.trialStart || null;
    if (o.ui && o.ui.month) s.ui.month = o.ui.month;
    if (o.ui && o.ui.view) s.ui.view = o.ui.view;
    return s;
  }
  function save() {
    syncStore();
    try { localStorage.setItem(CFG.KEY, JSON.stringify(state)); }
    catch (err) { toast('저장 공간이 부족합니다. 백업 후 초기화해 주세요.'); }
  }
  function load() {
    try {
      var raw = localStorage.getItem(CFG.KEY);
      if (raw) state = migrate(JSON.parse(raw));
    } catch (err) { state = defaultState(); }
  }

  /* ---------------- pro / trial ---------------- */
  function trialLeftMs() {
    if (!state.trialStart) return 0;
    var t = Date.parse(state.trialStart);
    if (isNaN(t)) return 0;
    return (t + CFG.TRIAL_DAYS * 86400000) - Date.now();
  }
  function isPro() { return trialLeftMs() > 0; }
  function trialDaysLeft() { return Math.max(0, Math.ceil(trialLeftMs() / 86400000)); }

  /* ---------------- 핵심 계산 ---------------- */
  function weekStartDay() {
    return (state && state.shop && state.shop.weekStart != null) ? +state.shop.weekStart : 1;
  }
  function startOfWeek(d) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var diff = (x.getDay() - weekStartDay() + 7) % 7;
    return addDays(x, -diff);
  }
  function recKey(empId, d) { return empId + '|' + ymd(d); }
  function getRec(empId, d) { return state.records[recKey(empId, d)] || null; }

  function shiftOf(emp, wd) {
    var s = emp.shift[wd] || { off: true };
    return { off: !!s.off, start: s.start || '09:00', end: s.end || '18:00', breakMin: +s.breakMin || 0 };
  }
  function planMins(s) { return s.off ? 0 : Math.max(0, durMin(s.start, s.end) - s.breakMin); }

  function plannedFor(emp, d) {
    var s = shiftOf(emp, d.getDay());
    var rec = getRec(emp.id, d);
    if (rec && rec.plan) {
      s = { off: !!rec.plan.off, start: rec.plan.start || s.start, end: rec.plan.end || s.end, breakMin: rec.plan.breakMin == null ? s.breakMin : +rec.plan.breakMin };
    }
    s.mins = planMins(s);
    return s;
  }
  function actFor(emp, d) {
    var rec = getRec(emp.id, d);
    return rec && rec.act ? rec.act : null;
  }
  function actMins(a) {
    if (!a || a.status === 'absent') return 0;
    return Math.max(0, durMin(a.start, a.end) - (+a.breakMin || 0));
  }
  function weeklyMins(emp) {
    var t = 0;
    for (var w = 0; w < 7; w++) t += planMins(shiftOf(emp, w));
    return t;
  }
  function weeklyHolidayMins(emp) {
    if (emp.weekly === 'off') return 0;
    var wk = weeklyMins(emp);
    if (emp.weekly === 'auto' && wk < 15 * 60) return 0;
    if (wk <= 0) return 0;
    return Math.min(480, wk / (40 * 60) * 480);
  }
  function worksOn(emp, wd) { return !shiftOf(emp, wd).off; }
  /* 그 주에 그 직원이 실제로 쉬는 주휴일 */
  function holidayWeekdayFor(emp, d) {
    var base = +state.shop.holiday || 0;
    var inWeek = addDays(startOfWeek(d), 0);
    /* 그 주에 이 날짜만 휴무가 된 경우도 반영 */
    var offs = {};
    for (var i = 0; i < 7; i++) {
      var dd = addDays(inWeek, i);
      offs[dd.getDay()] = plannedFor(emp, dd).off;
    }
    if (offs[base]) return base;
    for (var j = 1; j <= 6; j++) { var w = (base + j) % 7; if (offs[w]) return w; }
    return base;
  }
  function weekAbsent(emp, wkStart) {
    for (var i = 0; i < 7; i++) {
      var a = actFor(emp, addDays(wkStart, i));
      if (a && a.status === 'absent') return true;
    }
    return false;
  }

  /* 소득세(근로소득 간이세액표 산정 방식 추정) */
  function laborIncomeDeduction(gross) {
    if (gross <= 5000000) return Math.min(3300000, gross * 0.7);
    if (gross <= 15000000) return 3500000 + (gross - 5000000) * 0.4;
    if (gross <= 45000000) return 7500000 + (gross - 15000000) * 0.15;
    if (gross <= 100000000) return 12000000 + (gross - 45000000) * 0.05;
    return Math.min(20000000, 14750000 + (gross - 100000000) * 0.02);
  }
  function taxByBracket(base) {
    if (base <= 0) return 0;
    if (base <= 14000000) return base * 0.06;
    if (base <= 50000000) return base * 0.15 - 1260000;
    if (base <= 88000000) return base * 0.24 - 5760000;
    if (base <= 150000000) return base * 0.35 - 15440000;
    if (base <= 300000000) return base * 0.38 - 19940000;
    if (base <= 500000000) return base * 0.40 - 25940000;
    if (base <= 1000000000) return base * 0.42 - 35940000;
    return base * 0.45 - 65940000;
  }
  function laborTaxCredit(grossAnnual, calc) {
    var lim = grossAnnual <= 33000000 ? 740000 : grossAnnual <= 70000000 ? 660000 : grossAnnual <= 120000000 ? 500000 : 200000;
    var low = Math.min(calc, lim);
    return low * 0.55 + Math.max(0, calc - lim) * 0.30;
  }
  function incomeTaxMonthly(monthlyTaxable, deps, pensionMonthly) {
    var annual = Math.max(0, monthlyTaxable) * 12;
    if (annual <= 0) return 0;
    var laborIncome = Math.max(0, annual - laborIncomeDeduction(annual));
    var personal = 1500000 * clamp(+deps || 1, 1, 10);
    var pensionAnnual = Math.max(0, pensionMonthly || 0) * 12;
    var taxBase = Math.max(0, laborIncome - personal - pensionAnnual - 130000);
    var calc = taxByBracket(taxBase);
    var tax = Math.max(0, calc - laborTaxCredit(annual, calc));
    return r10(Math.floor(tax / 12));
  }

  var PAYTYPE_LABEL = { insurance: '4대보험', freelance: '3.3%', none: '공제없음' };

  function payroll(emp, month) {
    var y = +month.slice(0, 4), m = +month.slice(5, 7) - 1;
    var hire = parseYmd(emp.hireDate);
    var days = [];
    var cur = new Date(y, m, 1);
    while (cur.getMonth() === m) { days.push(new Date(cur)); cur = addDays(cur, 1); }
    var res = {
      emp: emp, month: month, basicMins: 0, holidayMins: 0, holidayWeeks: 0, holidayPerWeek: weeklyHolidayMins(emp),
      otMins: 0, nightMins: 0, holWorkMins: 0, holWorkOtMins: 0, workDays: 0, absentDays: 0,
      items: [], deducts: [], allowTotal: 0, allowTaxFree: 0, gross: 0, deductTotal: 0, net: 0, employer: 0, wage: +emp.wage || 0
    };
    var weeklyHolidayCount = {};

    days.forEach(function (d) {
      if (hire && d < hire) return;
      var plan = plannedFor(emp, d);
      var hw = holidayWeekdayFor(emp, d);
      if (d.getDay() === hw && plan.off) {
        var wk = ymd(startOfWeek(d));
        if (!weeklyHolidayCount[wk] && !weekAbsent(emp, startOfWeek(d))) {
          var hm = weeklyHolidayMins(emp);
          if (hm > 0) { weeklyHolidayCount[wk] = true; res.holidayMins += hm; res.holidayWeeks++; }
        }
        return;
      }
      var act = actFor(emp, d);
      if (act && act.status === 'absent') { res.absentDays++; return; }
      var am = act ? actMins(act) : null;
      if (plan.mins > 0) res.workDays++;
      res.basicMins += (am == null ? plan.mins : Math.min(plan.mins, am));
      if (act && act.status !== 'absent') {
        var nm = nightMin(act.start, act.end);
        if (plan.mins === 0) {
          res.holWorkMins += Math.min(am, 480);
          res.holWorkOtMins += Math.max(0, am - 480);
          res.nightMins += nm;
        } else {
          var extra = am - plan.mins;
          if (extra > 0) res.otMins += extra;
          res.nightMins += nm;
        }
      }
    });

    var w = res.wage;
    var size5 = !!state.shop.size5;
    var basic = Math.floor(res.basicMins / 60 * w);
    var holPay = Math.floor(res.holidayMins / 60 * w);
    var otPay = Math.floor(res.otMins / 60 * w * (size5 ? 1.5 : 1));
    var nightPay = size5 ? Math.floor(res.nightMins / 60 * w * 0.5) : 0;
    var holWorkPay = size5
      ? Math.floor(res.holWorkMins / 60 * w * 1.5 + res.holWorkOtMins / 60 * w * 2)
      : Math.floor((res.holWorkMins + res.holWorkOtMins) / 60 * w);

    res.items.push({ k: 'basic', label: '기본급', calc: '소정근로 ' + hLabel(res.basicMins) + '시간 × ' + won(w) + '원', amount: basic });
    if (res.holidayMins > 0) res.items.push({ k: 'holiday', label: '주휴수당', calc: '주휴 ' + hLabel(res.holidayMins) + '시간 × ' + won(w) + '원 (주 ' + hLabel(res.holidayPerWeek) + '시간 × ' + res.holidayWeeks + '회)', amount: holPay });
    if (res.otMins > 0) res.items.push({ k: 'ot', label: size5 ? '연장근로수당' : '연장근로(가산 없음)', calc: '연장 ' + hLabel(res.otMins) + '시간 × ' + won(w) + '원 × ' + (size5 ? '1.5' : '1.0'), amount: otPay });
    if (res.holWorkMins + res.holWorkOtMins > 0) res.items.push({ k: 'holwork', label: '휴일근로수당', calc: '휴일 ' + hLabel(res.holWorkMins + res.holWorkOtMins) + '시간 × ' + won(w) + '원 × ' + (size5 ? '1.5(8시간 초과 2.0)' : '1.0'), amount: holWorkPay });
    if (res.nightMins > 0 && size5) res.items.push({ k: 'night', label: '야간근로수당', calc: '야간 ' + hLabel(res.nightMins) + '시간 × ' + won(w) + '원 × 0.5', amount: nightPay });

    (emp.allowances || []).forEach(function (a) {
      var amt = Math.max(0, Math.round(+a.amount || 0));
      if (!amt) return;
      res.allowTotal += amt;
      if (a.taxFree) res.allowTaxFree += amt;
      res.items.push({ k: 'allow', label: a.label || '수당', calc: a.taxFree ? '고정 수당 · 비과세' : '고정 수당 · 과세', amount: amt });
    });

    res.gross = res.items.reduce(function (s, it) { return s + it.amount; }, 0);
    var base = Math.max(0, res.gross - res.allowTaxFree);
    res.taxBase = base;

    var taxKey = emp.id + '|' + month;
    var manualTax = state.tax[taxKey];

    if (emp.payType === 'insurance') {
      var pension = r10(Math.floor(base * CFG.RATE.pension));
      var health = r10(Math.floor(base * CFG.RATE.health));
      var ltc = r10(Math.floor(health * CFG.RATE.ltcOfHealth));
      var employ = r10(Math.floor(base * CFG.RATE.employ));
      var itax = (manualTax == null || manualTax === '') ? incomeTaxMonthly(base, emp.dependents, pension) : Math.max(0, Math.round(+manualTax) || 0);
      var ltax = r10(Math.floor(itax * 0.1));
      res.deducts = [
        { label: '국민연금', calc: '보수월액 ' + won(base) + '원 × 4.75%', amount: pension },
        { label: '건강보험', calc: '보수월액 ' + won(base) + '원 × 3.595%', amount: health },
        { label: '장기요양보험', calc: '건강보험료 ' + won(health) + '원 × 13.14%', amount: ltc },
        { label: '고용보험', calc: '보수월액 ' + won(base) + '원 × 0.9%', amount: employ },
        { label: '소득세', calc: (manualTax == null || manualTax === '') ? '근로소득 간이세액표 방식 추정 (부양 ' + clamp(+emp.dependents || 1, 1, 10) + '명)' : '직접 입력', amount: itax },
        { label: '지방소득세', calc: '소득세의 10%', amount: ltax }
      ];
      var erBase = base;
      res.employer = Math.floor(erBase * (CFG.ER.pension + CFG.ER.health + CFG.ER.health * CFG.ER.ltcOfHealth + CFG.ER.employ + 0.0096)) + Math.floor(res.gross * CFG.ER.severance);
    } else if (emp.payType === 'freelance') {
      var itax2 = (manualTax == null || manualTax === '') ? r10(Math.floor(base * 0.03)) : Math.max(0, Math.round(+manualTax) || 0);
      var ltax2 = r10(Math.floor(itax2 * 0.1));
      res.deducts = [
        { label: '소득세', calc: '지급액 ' + won(base) + '원 × 3%', amount: itax2 },
        { label: '지방소득세', calc: '소득세의 10%', amount: ltax2 }
      ];
    } else {
      res.deducts = [];
    }
    res.deductTotal = res.deducts.reduce(function (s, d) { return s + d.amount; }, 0);
    res.net = res.gross - res.deductTotal;
    res.totalCost = res.gross + res.employer;
    return res;
  }

  function payrollAll(month) {
    return state.employees.map(function (e) { return payroll(e, month); });
  }

  /* ---------------- plan modal ---------------- */
  var planReason = 'manual';
  var PLAN_COPY = {
    employee: { title: '직원 6명부터는 Pro입니다', sub: '지금 추가하려는 직원은 아직 저장되지 않았습니다', lead: 'Starter는 직원 5명까지 무료입니다. Pro로 올리면 직원 수 제한 없이 근무표·급여·명세서를 관리할 수 있습니다. 30일 체험으로 먼저 확인해 보세요.' },
    bulk: { title: '임금명세서 일괄 출력', sub: 'Pro 기능입니다', lead: '직원 전원의 명세서를 한 번에 인쇄·PDF로 저장하는 기능입니다. Pro에서 사용할 수 있고, 30일 체험으로 그대로 써볼 수 있습니다.' },
    backup: { title: '백업 · 복원', sub: 'Pro 기능입니다', lead: 'JSON/CSV 백업으로 다른 기기에서도 같은 자료를 이어 쓸 수 있습니다. Pro에 포함된 기능입니다.' },
    csv: { title: 'CSV 내보내기', sub: 'Pro 기능입니다', lead: '이 달 급여 계산 결과를 엑셀에서 열 수 있는 CSV로 내보냅니다. Pro에 포함된 기능입니다.' },
    store: { title: '매장 추가는 Pro입니다', sub: 'Starter는 매장 1개까지 쓸 수 있습니다', lead: 'Pro로 올리면 매장을 여러 개 관리할 수 있습니다. 매장마다 직원·근무표·급여가 따로 저장되고, 명세서도 매장별로 인쇄됩니다. 30일 체험으로 먼저 확인해 보세요.' },
    manual: { title: 'Pro 플랜', sub: '직원 무제한 · 매장 여러 개', lead: '직원 6명 이상, 매장 여러 개 관리, 명세서 일괄 출력, CSV·JSON 백업까지. 결제 없이 30일 체험으로 먼저 써보세요.' }
  };
  function openPlan(reason) {
    planReason = reason || 'manual';
    var c = PLAN_COPY[planReason] || PLAN_COPY.manual;
    $('#planTitle').textContent = c.title;
    $('#planSub').textContent = c.sub;
    $('#planLead').textContent = c.lead;
    $('#planPrice').textContent = '월 ' + won(CFG.PRO_PRICE) + '원';
    var slot = $('#checkoutSlot');
    slot.innerHTML = '';
    if (CFG.CHECKOUT_URL) {
      var a = document.createElement('a');
      a.className = 'btn btn-primary btn-block';
      a.href = CFG.CHECKOUT_URL;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = '결제하고 Pro 시작';
      slot.appendChild(a);
    } else {
      slot.innerHTML = '<p style="margin:0 0 10px;font-size:13px;font-weight:600;color:#64748b">결제 연결 준비 중 · 지금은 이메일 신청 또는 30일 무료 체험으로 시작합니다.</p>';
    }
    var trialBtn = $('#trialBtn');
    trialBtn.hidden = isPro();
    if (isPro()) {
      $('#trialCallout').innerHTML = '<div><b>체험 중입니다.</b> ' + trialDaysLeft() + '일 남았습니다. 체험이 끝나면 Starter로 돌아가며 자료는 그대로 남습니다.</div>';
    }
    openModal('planModal');
  }
  function startTrial() {
    state.trialStart = new Date().toISOString();
    save();
    closeModal('planModal');
    renderAll();
    toast('30일 체험을 시작했습니다. Pro 기능을 모두 쓸 수 있습니다.');
  }

  /* ---------------- modal helpers ---------------- */
  var lastFocus = null;
  function openModal(id) {
    lastFocus = document.activeElement;
    $('#' + id).classList.add('open');
    document.body.style.overflow = 'hidden';
    var f = $('#' + id).querySelector('input, select, button');
    if (f && id === 'empModal') setTimeout(function () { $('#mName').focus(); }, 60);
  }
  function closeModal(id) {
    $('#' + id).classList.remove('open');
    if (!$$('.modal.open').length) document.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
  }
  var cfCb = null;
  function confirmBox(title, body, okLabel, cb) {
    $('#cfTitle').textContent = title;
    $('#cfSub').textContent = '';
    $('#cfBody').textContent = body;
    $('#cfOk').textContent = okLabel || '확인';
    cfCb = cb;
    openModal('confirmModal');
  }

  /* ---------------- view switching ---------------- */
  function setView(v) {
    state.ui.view = v;
    save();
    $$('.tab').forEach(function (t) { t.setAttribute('aria-selected', String(t.dataset.view === v)); });
    ['emp', 'shift', 'pay', 'doc', 'set'].forEach(function (k) {
      var el = $('#view-' + k);
      if (el) el.hidden = k !== v;
    });
    if (v === 'doc') renderDoc();
    if (v === 'shift') renderShift();
  }

  function renderAll() {
    renderShopFields();
    renderStores();
    renderPlanPill();
    renderEmpList();
    renderShift();
    renderPay();
    renderDoc();
    $('#tabEmpCount').textContent = state.employees.length;
  }

  /* ---------------- stores (다매장) ---------------- */
  function storeName(st) { return (st && st.shop && st.shop.name) ? st.shop.name : '이름 없는 매장'; }
  function renderStores() {
    syncStore();
    var active = activeStore();
    if ($('#storeActiveName')) $('#storeActiveName').textContent = active ? storeName(active) : '—';
    var list = $('#storeList');
    if (list) {
      list.innerHTML = '';
      state.stores.forEach(function (st) {
        var on = st.id === state.storeId;
        var row = document.createElement('div');
        row.className = 'store-row' + (on ? ' on' : '');
        row.innerHTML = '<span class="nm">' + esc(storeName(st)) + '</span>' +
          '<span class="mt">직원 ' + (st.employees || []).length + '명' + (on ? ' · 보고 있는 매장' : '') + '</span>' +
          (on ? '' : '<button class="btn btn-outline btn-sm" type="button" data-store="' + esc(st.id) + '">이 매장으로</button>') +
          ((on && state.stores.length > 1) ? '<button class="btn btn-outline btn-sm" type="button" data-store-del="' + esc(st.id) + '" style="color:var(--danger)">삭제</button>' : '');
        list.appendChild(row);
      });
    }
    var picker = $('#storePicker');
    if (picker) {
      picker.innerHTML = '';
      state.stores.forEach(function (st) {
        var o = document.createElement('option');
        o.value = st.id;
        o.textContent = storeName(st);
        if (st.id === state.storeId) o.selected = true;
        picker.appendChild(o);
      });
      picker.hidden = state.stores.length < 2;
      var nameInput = $('#shopNameInput');
      if (nameInput) nameInput.hidden = state.stores.length >= 2;
    }
  }
  function addStore() {
    if (!isPro() && state.stores.length >= CFG.FREE_STORES) { openPlan('store'); return; }
    syncStore();
    var st = newStore();
    state.stores.push(st);
    state.storeId = st.id;
    state.shop = st.shop; state.employees = st.employees; state.records = st.records; state.tax = st.tax;
    save();
    renderAll();
    setView('set');
    toast('매장을 추가했습니다. 매장 이름부터 넣어 주세요.');
  }
  function switchStore(id) {
    if (!useStore(id)) return;
    save();
    renderAll();
    setView('emp');
    toast(storeName(activeStore()) + ' 매장으로 바꿨습니다.');
  }
  function removeStore(id) {
    if (state.stores.length < 2) return;
    confirmBox('매장 삭제', '이 매장의 직원·근무표·급여 자료가 함께 지워집니다. 되돌릴 수 없습니다.', '삭제', function () {
      syncStore();
      var rest = state.stores.filter(function (st) { return st.id !== id; });
      if (!rest.length) return;
      state.stores = rest;
      if (state.storeId === id) {
        state.storeId = rest[0].id;
        state.shop = rest[0].shop; state.employees = rest[0].employees; state.records = rest[0].records; state.tax = rest[0].tax;
      }
      save();
      renderAll();
      toast('매장을 삭제했습니다.');
    });
  }

  function renderPlanPill() {
    var pill = $('#planPill'), txt = $('#planPillText'), btn = $('#planPillBtn');
    if (isPro()) {
      pill.classList.add('pro');
      txt.textContent = 'Pro 체험 · ' + trialDaysLeft() + '일 남음';
      btn.textContent = '해지';
    } else {
      pill.classList.remove('pro');
      txt.textContent = 'Starter · 무료 (' + state.employees.length + '/' + CFG.FREE_EMPLOYEES + '명)';
      btn.textContent = 'Pro 보기';
    }
  }

  /* ---------------- shop fields ---------------- */
  function renderShopFields() {
    $('#shopNameInput').value = state.shop.name || '';
    $('#setShopName').value = state.shop.name || '';
    $('#setOwner').value = state.shop.owner || '';
    $('#setBizNo').value = state.shop.bizNo || '';
    $('#setPayDay').value = state.shop.payDay || '';
    $('#setPayMethod').value = state.shop.payMethod || '';
    $('#setSize5').value = state.shop.size5 ? '1' : '0';
    $('#setHoliday').value = String(state.shop.holiday == null ? 0 : state.shop.holiday);
    $('#setMinWage').value = String(state.shop.minWage || 10700);
  }

  /* ---------------- employee list ---------------- */
  function minWageFor(emp) {
    var mw = +state.shop.minWage || 10700;
    if (emp.probation) return Math.floor(mw * 0.9);
    return mw;
  }
  function renderEmpList() {
    var list = $('#empList');
    list.innerHTML = '';
    var n = state.employees.length;
    $('#empCountText').textContent = n + '명';
    $('#empLimitNote').innerHTML = isPro()
      ? 'Pro 체험 중 — 직원 수 제한이 없습니다.'
      : 'Starter는 직원 <b>5명</b>까지 무료입니다. 6명째부터 Pro(또는 30일 체험)가 필요합니다.';

    if (!n) {
      var emp = document.createElement('div');
      emp.className = 'empty';
      emp.innerHTML = '<b>아직 등록된 직원이 없습니다</b>직원을 추가하고 요일별 근무시간만 넣으면 급여와 명세서까지 자동으로 나옵니다.<div style="margin-top:12px"><button class="btn btn-primary btn-sm" type="button" data-act="add">+ 첫 직원 추가</button> <button class="btn btn-outline btn-sm" type="button" data-act="sample">예시로 둘러보기</button></div>';
      list.appendChild(emp);
    }

    var totalHours = 0, totalHol = 0, totalPay = 0;
    var month = state.ui.month;
    state.employees.forEach(function (emp) {
      var wk = weeklyMins(emp), hh = weeklyHolidayMins(emp);
      totalHours += wk; totalHol += hh;
      var pr = payroll(emp, month);
      totalPay += pr.gross;
      var tagParts = [];
      tagParts.push('<span class="tag ' + (isPro() ? 'on' : '') + '">' + PAYTYPE_LABEL[emp.payType] + '</span>');
      if (emp.weekly === 'off') tagParts.push('<span class="tag off">주휴 없음</span>');
      else if (hh > 0) tagParts.push('<span class="tag on">주휴 ' + hLabel(hh) + '시간</span>');
      else tagParts.push('<span class="tag amber">주휴 미해당</span>');
      if (emp.probation) tagParts.push('<span class="tag amber">수습</span>');
      if (emp.wage < minWageFor(emp)) tagParts.push('<span class="tag" style="background:var(--danger-l);color:var(--danger);border-color:#f0d5cd">최저임금 미달</span>');

      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'emp';
      b.dataset.emp = emp.id;
      b.innerHTML =
        '<span class="av" style="background:' + avatarColor(emp.id) + '">' + esc((emp.name || '?').slice(0, 1)) + '</span>' +
        '<span class="info"><span class="nm">' + esc(emp.name || '이름 없음') + '</span>' +
        '<span class="mt"><span>시급 ' + won(emp.wage) + '원</span><span>주 ' + hLabel(wk) + '시간</span><span>' + tagParts.join(' ') + '</span></span></span>' +
        '<span class="pay"><b>' + won(pr.gross) + '</b><span>' + month.slice(5) + '월 예상</span></span>';
      list.appendChild(b);
    });

    $('#kpiEmps').innerHTML = n + '<small>명</small>';
    $('#kpiHours').innerHTML = hLabel(totalHours) + '<small>시간</small>';
    $('#kpiHoliday').innerHTML = hLabel(totalHol) + '<small>시간</small>';
    $('#kpiPay').innerHTML = won(totalPay) + '<small>원</small>';

    $('#btnAddEmp').disabled = false;
    $('#btnAddEmp').textContent = n === 0 ? '+ 직원 추가' : '+ 직원 추가';
  }
  function avatarColor(id) {
    var palette = ['#2f4a42', '#3f5b6b', '#5d6a4a', '#6b5340', '#4a4a6b', '#5b4a5f'];
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
    return palette[h % palette.length];
  }

  /* ---------------- shift view ---------------- */
  function weekDates() {
    var base = parseYmd(state.ui.weekStart) || startOfWeek(new Date());
    var arr = [];
    for (var i = 0; i < 7; i++) arr.push(addDays(base, i));
    return arr;
  }
  function renderShift() {
    var grid = $('#shiftGrid');
    var dates = weekDates();
    var first = dates[0], last = dates[6];
    $('#wkRange').textContent = (first.getMonth() + 1) + '/' + first.getDate() + '(' + DAYS[first.getDay()] + ') ~ ' +
      (last.getMonth() + 1) + '/' + last.getDate() + '(' + DAYS[last.getDay()] + ')';
    grid.innerHTML = '';
    var sg = document.createElement('div');
    sg.className = 'sg';
    grid.appendChild(sg);

    var head = '<div class="sg-h first">직원</div>';
    dates.forEach(function (d) {
      var cls = 'sg-h' + (d.getDay() === 0 ? ' sun' : '');
      head += '<div class="' + cls + '">' + DAYS[d.getDay()] + '<span class="d">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span></div>';
    });
    sg.insertAdjacentHTML('beforeend', head);

    if (!state.employees.length) {
      sg.insertAdjacentHTML('beforeend', '<div class="sg-n">직원 없음</div><div class="sg-c" style="grid-column:span 7; padding:18px; text-align:center; color:var(--muted); font-size:13px">직원을 먼저 추가해 주세요.</div>');
    }

    var totalMins = 0, totalPay = 0, totalHol = 0, totalExtra = 0, overWarn = [];
    state.employees.forEach(function (emp) {
      var wkMins = 0, wkExtra = 0;
      sg.insertAdjacentHTML('beforeend', '<div class="sg-n">' + esc(emp.name || '이름 없음') + '<small>주 ' + hLabel(weeklyMins(emp)) + 'h · ' + won(emp.wage) + '원</small></div>');
      dates.forEach(function (d) {
        var plan = plannedFor(emp, d);
        var act = actFor(emp, d);
        totalMins += plan.mins; wkMins += plan.mins;
        var cls = 'cell' + (plan.off ? ' off' : '') + (act ? ' act' : '');
        var label = plan.off ? '휴무' : (plan.start + '~' + plan.end);
        var sub = plan.off ? '' : hLabel(plan.mins) + 'h';
        if (act && act.status === 'absent') { label = '결근'; sub = '기록'; }
        else if (act && plan.mins > 0 && actMins(act) > plan.mins) {
          var ex = actMins(act) - plan.mins;
          wkExtra += ex;
          sub = hLabel(plan.mins) + 'h +' + hLabel(ex) + 'h';
        }
        sg.insertAdjacentHTML('beforeend',
          '<div class="sg-c"><button type="button" class="' + cls + '" data-cell="' + emp.id + '|' + ymd(d) + '" aria-label="' + esc(emp.name) + ' ' + (d.getMonth() + 1) + '월' + d.getDate() + '일 근무 수정">' +
          esc(label) + (act ? '<span class="dot-act" aria-hidden="true"></span>' : '') + '<span class="b">' + esc(sub) + '</span></button></div>');
      });
      var extraPay = Math.floor(wkExtra / 60 * emp.wage * (state.shop.size5 ? 1.5 : 1));
      totalExtra += extraPay;
      if (wkExtra > 12 * 60) overWarn.push(emp.name || '직원');
    });

    var hol = state.employees.reduce(function (s, e) { return s + weeklyHolidayMins(e); }, 0);
    totalHol = hol;
    var pay = state.employees.reduce(function (s, e) { return s + (weeklyMins(e) + weeklyHolidayMins(e)) / 60 * (+e.wage || 0); }, 0);
    $('#skTotalHours').innerHTML = hLabel(totalMins) + '<small>시간</small>';
    $('#skHoliday').innerHTML = hLabel(hol) + '<small>시간</small>';
    $('#skPay').innerHTML = won(Math.floor(pay)) + '<small>원</small>';
    $('#skExtra').innerHTML = '+' + won(totalExtra) + '<small>원</small>';

    var note = $('#shiftNote');
    if (overWarn.length) {
      note.innerHTML = '<span style="color:var(--danger); font-weight:700">⚠ ' + esc(overWarn.join(', ')) + ' 님의 이 주 연장근로가 12시간을 넘습니다.</span> 근로기준법상 연장근로는 1주 12시간이 한도입니다(합의해도 초과분은 위법).';
    } else {
      note.innerHTML = '근무 시간은 <b>출근~퇴근 − 휴게시간</b>으로 계산합니다. 자정을 넘기는 근무(예: 22:00~06:00)도 그대로 입력하세요.';
    }
    renderPlanPill();
  }

  /* ---------------- pay view ---------------- */
  function monthsAround(center, back, fwd) {
    var y = +center.slice(0, 4), m = +center.slice(5, 7) - 1;
    var out = [];
    for (var i = -back; i <= fwd; i++) {
      var d = new Date(y, m + i, 1);
      out.push(d.getFullYear() + '-' + pad(d.getMonth() + 1));
    }
    return out;
  }
  function renderPay() {
    var month = state.ui.month;
    $('#payMonthLabel').textContent = month.slice(0, 4) + '년 ' + (+month.slice(5, 7)) + '월';
    var pills = $('#monthPills');
    pills.innerHTML = '';
    monthsAround(month, 2, 2).forEach(function (mm) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'pill'; b.dataset.month = mm;
      b.setAttribute('aria-pressed', String(mm === month));
      b.textContent = (+mm.slice(5, 7)) + '월';
      pills.appendChild(b);
    });

    var body = $('#payBody'), foot = $('#payFoot');
    body.innerHTML = ''; foot.innerHTML = '';
    var rows = payrollAll(month);
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="8" style="padding:22px; text-align:center; color:var(--muted)">직원을 추가하면 급여가 계산됩니다.</td></tr>';
      ['#payGross', '#payDeduct', '#payNet', '#payTotalCost'].forEach(function (id) { $(id).innerHTML = '0<small>원</small>'; });
      return;
    }
    var g = 0, dt = 0, nt = 0, cost = 0;
    rows.forEach(function (r) {
      g += r.gross; dt += r.deductTotal; nt += r.net; cost += r.totalCost;
      var tr = document.createElement('tr');
      tr.dataset.det = r.emp.id;
      tr.innerHTML =
        '<td><b>' + esc(r.emp.name || '이름 없음') + '</b><div style="font-size:11.5px;color:var(--muted)">' + PAYTYPE_LABEL[r.emp.payType] + ' · 시급 ' + won(r.wage) + '</div></td>' +
        '<td class="num">' + hLabel(r.basicMins) + 'h</td>' +
        '<td class="num">' + hLabel(r.holidayMins) + 'h</td>' +
        '<td class="num">' + hLabel(r.otMins + r.holWorkMins + r.holWorkOtMins) + 'h</td>' +
        '<td class="num">' + won(r.allowTotal) + '</td>' +
        '<td class="num"><b>' + won(r.gross) + '</b></td>' +
        '<td class="num" style="color:var(--danger)">-' + won(r.deductTotal) + '</td>' +
        '<td class="num"><b>' + won(r.net) + '</b></td>';
      tr.style.cursor = 'pointer';
      body.appendChild(tr);

      var det = document.createElement('tr');
      det.id = 'det-' + r.emp.id;
      det.hidden = true;
      var lines = r.items.map(function (it) { return '<div style="display:flex;gap:10px;justify-content:space-between"><span>' + esc(it.label) + ' <span style="color:var(--muted);font-size:12px">' + esc(it.calc) + '</span></span><b style="white-space:nowrap">' + won(it.amount) + '</b></div>'; }).join('');
      var dlines = r.deducts.length ? r.deducts.map(function (d) { return '<div style="display:flex;gap:10px;justify-content:space-between"><span>' + esc(d.label) + ' <span style="color:var(--muted);font-size:12px">' + esc(d.calc) + '</span></span><b style="white-space:nowrap">-' + won(d.amount) + '</b></div>'; }).join('') : '<div style="color:var(--muted)">공제 없음</div>';
      det.innerHTML = '<td colspan="8" style="background:#fbfcfb; padding:12px 14px"><div style="display:grid; gap:14px" class="row2"><div style="display:grid; gap:4px; font-size:13px">' + lines + '</div><div style="display:grid; gap:4px; font-size:13px">' + dlines +
        '<div style="margin-top:6px; padding-top:6px; border-top:1px dashed var(--line); display:flex; justify-content:space-between"><span>실수령액</span><b>' + won(r.net) + '원</b></div>' +
        '<div style="display:flex; justify-content:space-between; color:var(--muted)"><span>사업주 부담(참고)</span><span>+' + won(r.employer) + '원</span></div></div></div></td>';
      body.appendChild(det);
    });
    foot.innerHTML = '<tr class="tot"><td>합계</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">' + won(g) + '</td><td class="num">-' + won(dt) + '</td><td class="num">' + won(nt) + '</td></tr>';
    $('#payGross').innerHTML = won(g) + '<small>원</small>';
    $('#payDeduct').innerHTML = won(dt) + '<small>원</small>';
    $('#payNet').innerHTML = won(nt) + '<small>원</small>';
    $('#payTotalCost').innerHTML = won(cost) + '<small>원</small>';
    $('#payNote').innerHTML = (state.shop.size5
      ? '상시 5명 이상 기준으로 연장·야간·휴일 가산을 적용했습니다. '
      : '<b>상시 5명 미만</b>으로 설정되어 있어 연장·야간·휴일 가산은 적용하지 않았습니다(주휴수당은 적용). ') +
      '사업주 부담은 4대보험 사업주분(국민연금 4.75%·건강보험 3.595%·장기요양 0.4724%·고용보험 1.15%·산재 0.96%)과 퇴직금 충당 8.33%를 더한 참고 금액입니다. 산재보험 요율은 업종에 따라 다릅니다.';
  }

  /* ---------------- document ---------------- */
  function docEmployee() {
    var id = $('#docEmpSelect').value;
    return state.employees.filter(function (e) { return e.id === id; })[0] || state.employees[0] || null;
  }
  function renderDocSelect() {
    var sel = $('#docEmpSelect');
    var cur = sel.value;
    sel.innerHTML = '';
    if (!state.employees.length) { sel.innerHTML = '<option>직원 없음</option>'; return; }
    state.employees.forEach(function (e) {
      var o = document.createElement('option');
      o.value = e.id;
      o.textContent = (e.name || '이름 없음') + ' · ' + state.ui.month.slice(5) + '월';
      sel.appendChild(o);
    });
    if (cur && state.employees.some(function (e) { return e.id === cur; })) sel.value = cur;
  }
  function payDateText(month) {
    var y = +month.slice(0, 4), m = +month.slice(5, 7);
    var raw = (state.shop.payDay || '').trim() || '매월 10일';
    var shift = /당월/.test(raw) ? 0 : 1;
    var ny = y, nm = m + shift;
    while (nm > 12) { nm -= 12; ny += 1; }
    if (/말일|마지막/.test(raw)) {
      var lastDay = new Date(ny, nm, 0).getDate();
      return ny + '년 ' + nm + '월 ' + lastDay + '일';
    }
    var mm = raw.match(/\d{1,2}/);
    var num = mm ? (+mm[0]) : 10;
    return ny + '년 ' + nm + '월 ' + num + '일';
  }
  function statementHTML(r) {
    var emp = r.emp, shop = state.shop;
    var month = state.ui.month;
    var y = +month.slice(0, 4), m = +month.slice(5, 7);
    var lastDay = new Date(y, m, 0).getDate();
    var period = y + '년 ' + m + '월 1일 ~ ' + y + '년 ' + m + '월 ' + lastDay + '일';
    var coName = shop.name || '사업장명 미입력';
    var payDay = payDateText(month);

    var payRows = r.items.map(function (it) {
      return '<tr><td class="c">' + esc(it.label) + '</td><td class="calc">' + esc(it.calc) + '</td><td class="num">' + won(it.amount) + '</td></tr>';
    }).join('');

    var dedRows = r.deducts.length ? r.deducts.map(function (d) {
      return '<tr><td class="c">' + esc(d.label) + '</td><td class="calc">' + esc(d.calc) + '</td><td class="num">' + won(d.amount) + '</td></tr>';
    }).join('') : '<tr><td colspan="3" class="c" style="color:#666">공제 항목 없음</td></tr>';

    var taxNote = r.emp.payType === 'insurance'
      ? '4대보험 근로자 부담분(2026년 요율)과 소득세를 공제했습니다. 소득세는 근로소득 간이세액표 산정 방식으로 추정한 금액이며, 연말정산에서 정산됩니다.'
      : r.emp.payType === 'freelance'
        ? '사업소득 3.3%(소득세 3% + 지방소득세 0.3%)로 원천징수했습니다. 4대보험은 적용되지 않습니다.'
        : '약정에 따라 공제 항목 없이 지급합니다.';

    return '' +
      '<div class="paper sta-page">' +
      '<div class="d-head">' +
      '<div><h1>임금명세서</h1><div class="d-sub">근로기준법 제48조② · 시행령 제27조의2 기재사항 반영</div></div>' +
      '<div class="co"><b>' + esc(coName) + '</b><br>' + (shop.bizNo ? '사업자등록번호 ' + esc(shop.bizNo) + '<br>' : '') + (shop.owner ? '대표 ' + esc(shop.owner) + '<br>' : '') + 'bridgeco31@gmail.com</div>' +
      '</div>' +
      '<div class="d-meta">' +
      '<div><span class="k">성명</span><span class="v">' + esc(emp.name || '') + '</span></div>' +
      '<div><span class="k">생년월일</span><span class="v">' + (emp.birth ? esc(emp.birth.replace(/-/g, '.')) : '—') + '</span></div>' +
      '<div><span class="k">사번</span><span class="v">' + (emp.empNo ? esc(emp.empNo) : '—') + '</span></div>' +
      '<div><span class="k">직종</span><span class="v">' + (emp.job ? esc(emp.job) : '—') + '</span></div>' +
      '<div><span class="k">근로계약</span><span class="v">' + (emp.hireDate ? esc(emp.hireDate.replace(/-/g, '.')) + ' 체결' : '—') + '</span></div>' +
      '<div><span class="k">지급일</span><span class="v">' + esc(payDay) + '</span></div>' +
      '<div><span class="k">산정기간</span><span class="v">' + esc(period) + '</span></div>' +
      '<div><span class="k">지급방법</span><span class="v">' + esc(shop.payMethod || '계좌 이체') + '</span></div>' +
      '</div>' +
      '<div class="d-body">' +
      '<table class="d-tbl"><thead><tr><th style="width:24%">지급 항목</th><th>산출방법 / 산출내역</th><th style="width:22%">금액(원)</th></tr></thead><tbody>' +
      payRows +
      '<tr class="sum"><td class="c">지급 합계</td><td class="calc">' + (r.allowTaxFree ? '비과세 ' + won(r.allowTaxFree) + '원 포함' : '') + '</td><td class="num">' + won(r.gross) + '</td></tr>' +
      '</tbody></table>' +
      '<table class="d-tbl"><thead><tr><th style="width:24%">공제 항목</th><th>산출방법 / 산출내역</th><th style="width:22%">금액(원)</th></tr></thead><tbody>' +
      dedRows +
      '<tr class="sum"><td class="c">공제 합계</td><td class="calc">' + (r.emp.payType === 'insurance' ? '4대보험 및 소득세' : r.emp.payType === 'freelance' ? '3.3% 원천징수' : '공제 없음') + '</td><td class="num">' + won(r.deductTotal) + '</td></tr>' +
      '<tr class="net"><td class="c">실수령액</td><td class="calc" style="color:#ddd">' + esc(shop.payMethod || '계좌 이체') + '</td><td class="num">' + won(r.net) + '</td></tr>' +
      '</tbody></table>' +
      '</div>' +
      '<table class="d-tbl d-mini"><thead><tr><th>소정근로</th><th>주휴</th><th>연장</th><th>야간</th><th>휴일근로</th><th>결근</th><th>시급</th></tr></thead><tbody><tr>' +
      '<td class="num c">' + hLabel(r.basicMins) + '시간</td>' +
      '<td class="num c">' + hLabel(r.holidayMins) + '시간</td>' +
      '<td class="num c">' + hLabel(r.otMins) + '시간</td>' +
      '<td class="num c">' + hLabel(r.nightMins) + '시간</td>' +
      '<td class="num c">' + hLabel(r.holWorkMins + r.holWorkOtMins) + '시간</td>' +
      '<td class="num c">' + r.absentDays + '일</td>' +
      '<td class="num c">' + won(r.wage) + '원</td>' +
      '</tr></tbody></table>' +
      '<div class="d-foot">' +
      '<div>· ' + esc(taxNote) + '</div>' +
      '<div>· 주휴수당은 근로기준법 제55조·시행령 제30조에 따라 1주 소정근로 15시간 이상·개근 시 (1주 소정근로 ÷ 40) × 8시간 × 시급으로 산정했습니다.</div>' +
      '<div>· 연장·야간·휴일 가산은 근로기준법 제56조에 따라 ' + (state.shop.size5 ? '상시 5명 이상 사업장 기준(연장·야간 50%, 휴일 8시간 초과 100%)' : '상시 5명 미만으로 가산 미적용') + '입니다.</div>' +
      '<div>· 본 명세서는 시프트브릿지(코어브릿지 COREBRIDGE)에서 발행했습니다. 문의 bridgeco31@gmail.com</div>' +
      '</div>' +
      '<div class="d-sign">' +
      '<div class="box"><span>작성자(사업주)</span><span class="ln"></span><span>' + esc(shop.owner || '') + ' (인)</span></div>' +
      '<div class="box"><span class="d-badge">근로자 확인</span><span class="ln"></span><span>' + esc(emp.name || '') + ' (인)</span></div>' +
      '</div>' +
      '</div>';
  }
  function renderDoc() {
    renderDocSelect();
    var stage = $('#docStage');
    if (!state.employees.length) {
      stage.innerHTML = '<div class="empty" style="background:#fff"><b>명세서를 만들 직원이 없습니다</b>직원 탭에서 직원과 근무표를 먼저 등록해 주세요.</div>';
      return;
    }
    var emp = docEmployee();
    if (!emp) { stage.innerHTML = ''; return; }
    var r = payroll(emp, state.ui.month);
    stage.innerHTML = statementHTML(r);
    var taxKey = emp.id + '|' + state.ui.month;
    var mt = state.tax[taxKey];
    var inp = $('#docTaxInput');
    if (inp) inp.value = (mt == null || mt === '') ? '' : mt;
  }

  /* ---------------- employee modal ---------------- */
  var editId = null;
  var draft = null;

  function newDraft(emp) {
    if (emp) return JSON.parse(JSON.stringify(emp));
    return {
      id: uid(), name: '', job: '', birth: '', empNo: '', hireDate: ymd(new Date()),
      wage: +state.shop.minWage || 10700, probation: false, probationEnd: '', weekly: 'auto',
      payType: 'insurance', dependents: 1,
      allowances: [{ label: '식대', amount: 200000, taxFree: true }],
      shift: defaultShift([0, 6])
    };
  }
  function openEmpModal(emp) {
    editId = emp ? emp.id : null;
    draft = newDraft(emp);
    $('#empTitle').textContent = emp ? '직원 수정' : '직원 추가';
    $('#empSub').textContent = emp ? (emp.name || '') + ' 님의 계약 조건' : '계약 조건과 기본 근무표를 넣어주세요';
    $('#mName').value = draft.name || '';
    $('#mJob').value = draft.job || '';
    $('#mWage').value = draft.wage || '';
    $('#mHireDate').value = draft.hireDate || '';
    $('#mBirth').value = draft.birth || '';
    $('#mEmpNo').value = draft.empNo || '';
    $('#mPayType').value = draft.payType || 'insurance';
    $('#mDependents').value = draft.dependents || 1;
    $('#mWeekly').value = draft.weekly || 'auto';
    $('#mProbation').checked = !!draft.probation;
    $('#mProbationEnd').value = draft.probationEnd || '';
    renderAllowRows();
    renderShiftRows();
    updateWageHint();
    openModal('empModal');
  }
  function renderAllowRows() {
    var box = $('#mAllowList');
    box.innerHTML = '';
    (draft.allowances || []).forEach(function (a, i) {
      var row = document.createElement('div');
      row.style.cssText = 'display:grid; grid-template-columns:1fr 130px auto auto; gap:7px; align-items:center';
      row.innerHTML =
        '<input class="inp sm" data-allow="label" data-i="' + i + '" type="text" maxlength="12" value="' + esc(a.label || '') + '" placeholder="항목명" aria-label="수당 이름">' +
        '<input class="inp sm" data-allow="amount" data-i="' + i + '" type="number" min="0" step="1000" value="' + (+a.amount || 0) + '" placeholder="0" aria-label="수당 금액">' +
        '<label class="check" style="font-size:12px; white-space:nowrap"><input type="checkbox" data-allow="taxFree" data-i="' + i + '"' + (a.taxFree ? ' checked' : '') + '> 비과세</label>' +
        '<button class="x-btn" type="button" data-allow="del" data-i="' + i + '" aria-label="삭제" style="width:28px;height:28px">✕</button>';
      box.appendChild(row);
    });
    if (!(draft.allowances || []).length) {
      box.innerHTML = '<div class="hint">고정 수당이 없으면 비워 두세요.</div>';
    }
  }
  function renderShiftRows() {
    var box = $('#mShiftRows');
    box.innerHTML = '';
    var order = [1, 2, 3, 4, 5, 6, 0];
    order.forEach(function (w) {
      var s = draft.shift[w] || { off: true, start: '09:00', end: '18:00', breakMin: 60 };
      var row = document.createElement('div');
      row.className = 'sh-row' + (s.off ? ' off' : '');
      row.dataset.w = w;
      row.innerHTML =
        '<span class="dn">' + DAYS[w] + '</span>' +
        '<button class="sw" type="button" role="switch" aria-checked="' + (!s.off) + '" data-w="' + w + '" aria-label="' + DAYS[w] + '요일 근무"></button>' +
        '<span class="tm"><input class="inp sm" type="time" data-sh="start" data-w="' + w + '" value="' + (s.start || '09:00') + '" aria-label="' + DAYS[w] + ' 출근"></span>' +
        '<span class="tm"><input class="inp sm" type="time" data-sh="end" data-w="' + w + '" value="' + (s.end || '18:00') + '" aria-label="' + DAYS[w] + ' 퇴근"></span>' +
        '<span class="tm"><input class="inp sm" type="number" min="0" max="240" step="10" data-sh="breakMin" data-w="' + w + '" value="' + (+s.breakMin || 0) + '" aria-label="' + DAYS[w] + ' 휴게 분"></span>';
      box.appendChild(row);
    });
    updateWeekHours();
  }
  function updateWeekHours() {
    var t = 0;
    for (var w = 0; w < 7; w++) t += planMins(draft.shift[w] || { off: true });
    var hol = 0;
    if (draft.weekly !== 'off' && (draft.weekly === 'on' || t >= 900)) hol = Math.min(480, t / 2400 * 480);
    $('#mWeekHours').textContent = hLabel(t) + '시간';
    $('#mWeekHoliday').textContent = hLabel(hol) + '시간';
  }
  function updateWageHint() {
    var mw = +state.shop.minWage || 10700;
    var wage = +$('#mWage').value || 0;
    var floor = $('#mProbation').checked ? Math.floor(mw * 0.9) : mw;
    var el = $('#wageHint');
    if (!wage) { el.textContent = '2027년 최저임금 ' + won(mw) + '원'; el.style.color = 'var(--muted)'; return; }
    if (wage < floor) {
      el.textContent = '⚠ 최저임금(' + won(floor) + '원' + ($('#mProbation').checked ? ' · 수습 90%' : '') + ')보다 낮습니다';
      el.style.color = 'var(--danger)';
    } else {
      el.textContent = '기준 ' + won(floor) + '원 이상';
      el.style.color = 'var(--ok)';
    }
  }
  function saveEmp() {
    var name = $('#mName').value.trim();
    var wage = Math.round(+$('#mWage').value || 0);
    if (!name) { toast('직원 이름을 입력해 주세요.'); $('#mName').focus(); return; }
    if (!wage) { toast('시급을 입력해 주세요.'); $('#mWage').focus(); return; }
    /* 비과세 식대 한도 안내 */
    draft.name = name;
    draft.job = $('#mJob').value.trim();
    draft.wage = wage;
    draft.hireDate = $('#mHireDate').value || '';
    draft.birth = $('#mBirth').value || '';
    draft.empNo = $('#mEmpNo').value.trim();
    draft.payType = $('#mPayType').value;
    draft.dependents = clamp(+$('#mDependents').value || 1, 1, 10);
    draft.weekly = $('#mWeekly').value;
    draft.probation = $('#mProbation').checked;
    draft.probationEnd = $('#mProbationEnd').value || '';

    if (editId) {
      var idx = state.employees.map(function (e) { return e.id; }).indexOf(editId);
      if (idx >= 0) state.employees[idx] = draft;
    } else {
      if (!isPro() && state.employees.length >= CFG.FREE_EMPLOYEES) {
        closeModal('empModal');
        openPlan('employee');
        return;
      }
      state.employees.push(draft);
    }
    save();
    closeModal('empModal');
    renderAll();
    toast(editId ? '직원 정보를 수정했습니다.' : (draft.name + ' 님을 추가했습니다.'));
    editId = null; draft = null;
  }

  /* ---------------- cell modal ---------------- */
  var cellTarget = null, cellScope = 'template', cellActStatus = 'work';
  function openCell(empId, dateStr) {
    var emp = state.employees.filter(function (e) { return e.id === empId; })[0];
    if (!emp) return;
    var d = parseYmd(dateStr);
    if (!d) return;
    cellTarget = { empId: empId, date: dateStr };
    cellScope = 'template';
    var rec = getRec(empId, d);
    var plan = plannedFor(emp, d);
    $('#cellTitle').textContent = (emp.name || '') + ' · ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + DAYS[d.getDay()] + ')';
    $('#cellSub').textContent = '계획 근무를 바꾸고, 실제 출퇴근이 다르면 함께 기록하세요';
    $('#cmOff').checked = !!plan.off;
    $('#cmStart').value = plan.start || '09:00';
    $('#cmEnd').value = plan.end || '18:00';
    $('#cmBreak').value = (+plan.breakMin || 0);
    var act = rec && rec.act ? rec.act : null;
    $('#cmActOn').checked = !!act;
    $('#cmActBox').hidden = !act;
    cellActStatus = act && act.status === 'absent' ? 'absent' : 'work';
    $('#cmActStart').value = act ? (act.start || plan.start) : plan.start;
    $('#cmActEnd').value = act ? (act.end || plan.end) : plan.end;
    $('#cmActBreak').value = act ? (+act.breakMin || 0) : (+plan.breakMin || 0);
    setScope('template');
    setActStatus(cellActStatus);
    toggleCellOff();
    openModal('cellModal');
  }
  function setScope(s) {
    cellScope = s;
    $$('#cmScope button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.scope === s)); });
  }
  function setActStatus(s) {
    cellActStatus = s;
    $$('#cmActStatus button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.act === s)); });
    var absent = s === 'absent';
    ['#cmActStart', '#cmActEnd', '#cmActBreak'].forEach(function (id) { $(id).disabled = absent; });
  }
  function toggleCellOff() {
    var off = $('#cmOff').checked;
    ['#cmStart', '#cmEnd', '#cmBreak'].forEach(function (id) { $(id).disabled = off; });
  }
  function saveCell() {
    if (!cellTarget) return;
    var emp = state.employees.filter(function (e) { return e.id === cellTarget.empId; })[0];
    var d = parseYmd(cellTarget.date);
    if (!emp || !d) return;
    var off = $('#cmOff').checked;
    var plan = { off: off, start: $('#cmStart').value || '09:00', end: $('#cmEnd').value || '18:00', breakMin: Math.max(0, +$('#cmBreak').value || 0) };
    if (!off && durMin(plan.start, plan.end) - plan.breakMin <= 0) { toast('근무 시간이 0분입니다. 시간을 확인해 주세요.'); return; }
    var key = recKey(emp.id, d);
    var rec = state.records[key] || {};
    if (cellScope === 'template') {
      emp.shift[d.getDay()] = { off: plan.off, start: plan.start, end: plan.end, breakMin: plan.breakMin };
      if (rec.plan) delete rec.plan;
    } else {
      rec.plan = { off: plan.off, start: plan.start, end: plan.end, breakMin: plan.breakMin };
    }
    if ($('#cmActOn').checked) {
      rec.act = {
        status: cellActStatus,
        start: $('#cmActStart').value || plan.start,
        end: $('#cmActEnd').value || plan.end,
        breakMin: Math.max(0, +$('#cmActBreak').value || 0)
      };
    } else if (rec.act) {
      delete rec.act;
    }
    if (Object.keys(rec).length) state.records[key] = rec; else delete state.records[key];
    save();
    closeModal('cellModal');
    renderAll();
    if ($('#cmActOn').checked) toast(cellActStatus === 'absent' ? '결근으로 기록했습니다.' : '실근무를 기록했습니다.');
    else toast(cellScope === 'template' ? '매주 반복 근무로 저장했습니다.' : '이 날짜만 적용했습니다.');
  }
  function resetCell() {
    if (!cellTarget) return;
    delete state.records[cellTarget.empId + '|' + cellTarget.date];
    save();
    closeModal('cellModal');
    renderAll();
    toast('이 날짜에 따로 지정한 내용을 지웠습니다.');
  }

  /* ---------------- kakao copy ---------------- */
  function shiftText() {
    var dates = weekDates();
    var f = dates[0], l = dates[6];
    var shop = state.shop.name || '우리 가게';
    var out = '📋 [' + shop + '] ' + (f.getMonth() + 1) + '/' + f.getDate() + '(' + DAYS[f.getDay()] + ') ~ ' +
      (l.getMonth() + 1) + '/' + l.getDate() + '(' + DAYS[l.getDay()] + ') 근무표';
    if (!state.employees.length) return out + '\n\n등록된 직원이 없습니다.';
    state.employees.forEach(function (emp) {
      out += '\n\n▪ ' + (emp.name || '직원') + ' — 주 ' + hLabel(weeklyMins(emp)) + '시간';
      var anyWork = false;
      dates.forEach(function (d) {
        var p = plannedFor(emp, d);
        if (p.off) return;
        anyWork = true;
        out += '\n   ' + DAYS[d.getDay()] + ' ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p.start + '~' + p.end;
        if (p.breakMin > 0) out += ' (휴게 ' + (p.breakMin >= 60 ? (p.breakMin / 60) + '시간' : p.breakMin + '분') + ')';
      });
      if (!anyWork) out += '\n   이번 주 휴무';
    });
    out += '\n\n— 근무 변경은 미리 알려주세요. 감사합니다.';
    return out;
  }
  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast(okMsg || '복사했습니다.'); }
      catch (e) { toast('복사가 안 되면 화면에서 직접 선택해 주세요.'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg || '복사했습니다.'); }, fallback);
    } else fallback();
  }

  /* ---------------- backup ---------------- */
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function exportJson() {
    if (!isPro()) { openPlan('backup'); return; }
    download('shiftbridge-backup-' + ymd(new Date()) + '.json', JSON.stringify(state, null, 2), 'application/json');
    toast('백업 파일을 내려받았습니다.');
  }
  function exportCsv() {
    if (!isPro()) { openPlan('csv'); return; }
    var month = state.ui.month;
    var rows = payrollAll(month);
    var head = ['직원', '임금형태', '시급', '소정근로(시간)', '주휴(시간)', '연장(시간)', '야간(시간)', '휴일(시간)', '기본급', '주휴수당', '연장수당', '야간수당', '휴일수당', '수당', '지급합계', '공제합계', '실수령'];
    var lines = [head.join(',')];
    rows.forEach(function (r) {
      var find = function (k) { var it = r.items.filter(function (x) { return x.k === k; })[0]; return it ? it.amount : 0; };
      lines.push([
        r.emp.name, PAYTYPE_LABEL[r.emp.payType], r.wage,
        hLabel(r.basicMins), hLabel(r.holidayMins), hLabel(r.otMins), hLabel(r.nightMins), hLabel(r.holWorkMins + r.holWorkOtMins),
        find('basic'), find('holiday'), find('ot'), find('night'), find('holwork'), r.allowTotal, r.gross, r.deductTotal, r.net
      ].map(function (v) { return typeof v === 'string' && /[,"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','));
    });
    download('shiftbridge-' + month + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    toast(month + ' 급여를 CSV로 내려받았습니다.');
  }
  function importJson(file) {
    if (!isPro()) { openPlan('backup'); return; }
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var o = JSON.parse(String(fr.result));
        if (!o || !Array.isArray(o.employees)) throw new Error('형식');
        confirmBox('백업 복원', '지금 화면의 자료를 백업 파일 내용으로 바꿉니다. 계속할까요?', '복원', function () {
          state = migrate(o);
          save();
          renderAll();
          setView(state.ui.view || 'emp');
          toast('백업을 복원했습니다.');
        });
      } catch (e) { toast('백업 파일을 읽을 수 없습니다.'); }
    };
    fr.readAsText(file);
  }

  /* ---------------- sample ---------------- */
  function fillSample() {
    var monday = startOfWeek(new Date());
    var e1 = {
      id: uid(), name: '김민기', job: '바리스타', birth: '1995-03-12', empNo: '001', hireDate: '2024-03-02',
      wage: 12000, probation: false, probationEnd: '', weekly: 'auto', payType: 'insurance', dependents: 1,
      allowances: [{ label: '식대', amount: 200000, taxFree: true }],
      shift: defaultShift([0, 6])
    };
    var e2 = {
      id: uid(), name: '이기덕', job: '오전 알바', birth: '2002-08-21', empNo: '002', hireDate: '2026-11-02',
      wage: 11500, probation: false, probationEnd: '', weekly: 'auto', payType: 'freelance', dependents: 1,
      allowances: [],
      shift: (function () {
        var s = {};
        for (var w = 0; w < 7; w++) s[w] = { off: true, start: '08:00', end: '13:00', breakMin: 0 };
        [1, 2, 4, 5].forEach(function (w) { s[w] = { off: false, start: '08:00', end: '13:00', breakMin: 0 }; });
        s[6] = { off: false, start: '10:00', end: '15:00', breakMin: 0 };
        return s;
      })()
    };
    state.employees = [e1, e2];
    if (!state.shop.name) state.shop.name = '스타커피 황금점';
    if (!state.shop.owner) state.shop.owner = '';
    /* 이번 주 실제 근무 예시: 김민기 목요일 연장 + 야간 */
    var thu = addDays(monday, 3);
    state.records[recKey(e1.id, thu)] = { act: { status: 'work', start: '09:00', end: '22:30', breakMin: 60 } };
    state.ui.weekStart = ymd(monday);
    save();
    renderAll();
    toast('예시 직원 2명을 채웠습니다. 근무표·급여를 확인해 보세요.');
  }

  /* ---------------- events ---------------- */
  function bind() {
    /* tabs */
    $$('.tab').forEach(function (t) { t.addEventListener('click', function () { setView(t.dataset.view); }); });

    /* modals close */
    document.addEventListener('click', function (e) {
      var c = e.target.closest('[data-close]');
      if (c) closeModal(c.getAttribute('data-close'));
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var open = $$('.modal.open');
        if (open.length) closeModal(open[open.length - 1].id);
      }
    });

    /* shop name */
    $('#shopNameInput').addEventListener('input', function () {
      state.shop.name = this.value;
      $('#setShopName').value = this.value;
      save(); renderPlanPill(); renderDoc(); renderStores();
    });
    $('#setShopName').addEventListener('input', function () { state.shop.name = this.value; $('#shopNameInput').value = this.value; save(); renderDoc(); renderStores(); });
    $('#setOwner').addEventListener('input', function () { state.shop.owner = this.value; save(); renderDoc(); });
    $('#setBizNo').addEventListener('input', function () { state.shop.bizNo = this.value; save(); renderDoc(); });
    $('#setPayDay').addEventListener('input', function () { state.shop.payDay = this.value; save(); renderDoc(); });
    $('#setPayMethod').addEventListener('input', function () { state.shop.payMethod = this.value; save(); renderDoc(); });
    $('#setSize5').addEventListener('change', function () { state.shop.size5 = this.value === '1'; save(); renderPay(); renderDoc(); renderShift(); });
    $('#setHoliday').addEventListener('change', function () { state.shop.holiday = +this.value; save(); renderPay(); renderDoc(); renderShift(); });
    $('#setMinWage').addEventListener('change', function () { state.shop.minWage = +this.value; save(); renderEmpList(); if (draft) updateWageHint(); });

    /* stores */
    $('#btnAddStore').addEventListener('click', addStore);
    $('#storeList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-store]');
      if (b) { switchStore(b.dataset.store); return; }
      var d = e.target.closest('[data-store-del]');
      if (d) removeStore(d.dataset.storeDel);
    });
    $('#storePicker').addEventListener('change', function () { switchStore(this.value); });

    /* employee add */
    $('#btnAddEmp').addEventListener('click', function () {
      if (!isPro() && state.employees.length >= CFG.FREE_EMPLOYEES) { openPlan('employee'); return; }
      openEmpModal(null);
    });
    $('#empList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-emp]');
      if (b) {
        var emp = state.employees.filter(function (x) { return x.id === b.dataset.emp; })[0];
        if (emp) openEmpModal(emp);
        return;
      }
      var act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'add') {
        if (!isPro() && state.employees.length >= CFG.FREE_EMPLOYEES) { openPlan('employee'); return; }
        openEmpModal(null);
      }
      if (act && act.dataset.act === 'sample') fillSample();
    });
    $('#btnSample').addEventListener('click', function () {
      if (state.employees.length) {
        confirmBox('예시 채우기', '지금 등록된 직원을 예시 직원 2명으로 바꿉니다. 계속할까요?', '바꾸기', fillSample);
      } else fillSample();
    });
    $('#btnSample2').addEventListener('click', function () {
      if (state.employees.length) confirmBox('예시 채우기', '지금 등록된 직원을 예시 직원 2명으로 바꿉니다. 계속할까요?', '바꾸기', fillSample);
      else fillSample();
    });

    /* employee modal interactions */
    $('#mWage').addEventListener('input', updateWageHint);
    $('#mProbation').addEventListener('change', function () { draft.probation = this.checked; updateWageHint(); });
    $('#mWeekly').addEventListener('change', function () { draft.weekly = this.value; updateWeekHours(); });
    $('#empSave').addEventListener('click', saveEmp);
    $('#mAllowList').addEventListener('input', function (e) {
      var t = e.target;
      if (!t.dataset.allow) return;
      var i = +t.dataset.i, a = draft.allowances[i];
      if (!a) return;
      if (t.dataset.allow === 'label') a.label = t.value;
      if (t.dataset.allow === 'amount') a.amount = Math.max(0, +t.value || 0);
      if (t.dataset.allow === 'taxFree') a.taxFree = t.checked;
    });
    $('#mAllowList').addEventListener('click', function (e) {
      var t = e.target.closest('[data-allow="del"]');
      if (!t) return;
      draft.allowances.splice(+t.dataset.i, 1);
      renderAllowRows();
    });
    $('#btnAddAllow').addEventListener('click', function () {
      draft.allowances.push({ label: '', amount: 0, taxFree: false });
      renderAllowRows();
      var box = $('#mAllowList');
      var last = box.querySelectorAll('input[data-allow="label"]');
      if (last.length) last[last.length - 1].focus();
    });
    $('#mShiftRows').addEventListener('click', function (e) {
      var sw = e.target.closest('.sw');
      if (!sw) return;
      var w = +sw.dataset.w;
      var s = draft.shift[w];
      s.off = !s.off;
      sw.setAttribute('aria-checked', String(!s.off));
      sw.closest('.sh-row').classList.toggle('off', s.off);
      updateWeekHours();
    });
    $('#mShiftRows').addEventListener('input', function (e) {
      var t = e.target;
      if (!t.dataset.sh) return;
      var w = +t.dataset.w, k = t.dataset.sh;
      draft.shift[w][k] = k === 'breakMin' ? Math.max(0, +t.value || 0) : t.value;
      updateWeekHours();
    });

    /* shift grid */
    $('#shiftGrid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cell]');
      if (!b) return;
      var p = b.dataset.cell.split('|');
      openCell(p[0], p[1]);
    });
    $('#btnPrevWeek').addEventListener('click', function () { state.ui.weekStart = ymd(addDays(weekDates()[0], -7)); save(); renderShift(); });
    $('#btnNextWeek').addEventListener('click', function () { state.ui.weekStart = ymd(addDays(weekDates()[0], 7)); save(); renderShift(); });
    $('#btnThisWeek').addEventListener('click', function () { state.ui.weekStart = ymd(startOfWeek(new Date())); save(); renderShift(); });
    $('#btnCopyShift').addEventListener('click', function () { copyText(shiftText(), '근무표를 복사했습니다. 카톡에 붙여넣으세요.'); });

    /* cell modal */
    $('#cmOff').addEventListener('change', toggleCellOff);
    $('#cmScope').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) setScope(b.dataset.scope);
    });
    $('#cmActStatus').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) setActStatus(b.dataset.act);
    });
    $('#cmActOn').addEventListener('change', function () { $('#cmActBox').hidden = !this.checked; });
    $('#cmSave').addEventListener('click', saveCell);
    $('#cmReset').addEventListener('click', resetCell);

    /* pay */
    $('#monthPills').addEventListener('click', function (e) {
      var b = e.target.closest('[data-month]');
      if (!b) return;
      state.ui.month = b.dataset.month;
      save(); renderPay(); renderDoc(); renderEmpList();
    });
    $('#payBody').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-det]');
      if (!tr) return;
      var det = document.getElementById('det-' + tr.dataset.det);
      if (det) det.hidden = !det.hidden;
    });
    $('#btnExportCsv').addEventListener('click', exportCsv);

    /* doc */
    $('#docEmpSelect').addEventListener('change', renderDoc);
    $('#btnPrintDoc').addEventListener('click', function () { window.print(); });
    $('#btnPrintAll').addEventListener('click', function () {
      if (!isPro()) { openPlan('bulk'); return; }
      printAll();
    });
    $('#btnTaxAuto').addEventListener('click', function () {
      var emp = docEmployee();
      if (!emp) return;
      delete state.tax[emp.id + '|' + state.ui.month];
      save(); renderDoc(); renderPay();
      toast('소득세를 자동 추정으로 되돌렸습니다.');
    });
    $('#docTaxInput').addEventListener('change', function () {
      var emp = docEmployee();
      if (!emp) return;
      var v = this.value.trim();
      var k = emp.id + '|' + state.ui.month;
      if (v === '') delete state.tax[k]; else state.tax[k] = Math.max(0, Math.round(+v) || 0);
      save(); renderDoc(); renderPay();
    });

    /* plan */
    $('#btnGoPro').addEventListener('click', function () { openPlan('manual'); });
    $('#planPillBtn').addEventListener('click', function () {
      if (isPro()) {
        confirmBox('체험 해지', '체험을 지금 끝내면 Starter(직원 5명·매장 1개·명세서 1명씩)로 돌아갑니다. 저장된 자료는 남습니다.', '해지', function () {
          state.trialStart = null;
          save(); renderAll(); toast('체험을 종료했습니다.');
        });
      } else openPlan('manual');
    });
    $('#trialBtn').addEventListener('click', startTrial);
    $('#mailtoBtn').addEventListener('click', function () {
      var sub = encodeURIComponent('[시프트브릿지] Pro 도입 문의');
      var body = encodeURIComponent('안녕하세요. 시프트브릿지 Pro를 문의합니다.\n\n- 매장명:\n- 직원 수:\n- 쓰고 계신 급여 방식(4대보험 / 3.3%):\n');
      window.location.href = 'mailto:' + CFG.EMAIL + '?subject=' + sub + '&body=' + body;
    });
    $('#cfOk').addEventListener('click', function () {
      closeModal('confirmModal');
      if (cfCb) { var f = cfCb; cfCb = null; f(); }
    });

    /* backup */
    $('#btnExportJson').addEventListener('click', exportJson);
    $('#btnImportJson').addEventListener('click', function () {
      if (!isPro()) { openPlan('backup'); return; }
      $('#fileImport').click();
    });
    $('#fileImport').addEventListener('change', function () {
      if (this.files && this.files[0]) importJson(this.files[0]);
      this.value = '';
    });
    $('#btnReset').addEventListener('click', function () {
      confirmBox('전체 초기화', '이 브라우저에 저장된 직원·근무표·급여 자료를 모두 지웁니다. 되돌릴 수 없습니다.', '지우기', function () {
        state = defaultState();
        save(); renderAll(); setView('emp');
        toast('초기화했습니다.');
      });
    });
  }

  function printAll() {
    var rows = payrollAll(state.ui.month);
    if (!rows.length) { toast('출력할 직원이 없습니다.'); return; }
    $('#docStage').innerHTML = rows.map(statementHTML).join('');
    window.print();
    setTimeout(renderDoc, 600);
  }

  /* ---------------- boot ---------------- */
  load();
  bind();
  renderAll();
  setView(state.ui.view || 'emp');
  if (!state.employees.length) renderEmpList();

  /* 진단용 (자동 검증 스크립트에서 사용) */
  window.ShiftBridge = {
    state: function () { return state; },
    payroll: payroll,
    payrollAll: payrollAll,
    weeklyMins: weeklyMins,
    weeklyHolidayMins: weeklyHolidayMins,
    shiftText: shiftText,
    nightMin: nightMin,
    durMin: durMin,
    payDateText: payDateText,
    isPro: isPro,
    statement: function (id) {
      var emp = state.employees.filter(function (e) { return e.id === id; })[0] || state.employees[0];
      return emp ? statementHTML(payroll(emp, state.ui.month)) : '';
    },
    fillSample: fillSample,
    openPlan: openPlan,
    activeStore: activeStore,
    addStore: addStore,
    switchStore: switchStore
  };
})();
</script>
<!-- COREBRIDGE 크몽 링크 자동 교체 — 승인된 gig만 live:true로 바꾸면 전체 버튼이 /gig/{id}로 바뀐다 -->
<script id="cb-cta-link">
window.CB_KMONG = {
  profile: "https://kmong.com/@%EC%BD%94%EC%96%B4%EB%B8%8C%EB%A6%BF%EC%A7%80",
  gigs: {
    "933024": { live: true,  name: "1인사업자 장부/세금/인보이스 엑셀 + HTML 앱" },
    "934341": { live: true,  name: "스마트스토어 쿠팡 정산 마진 엑셀 + 오프라인 계산기" },
    "934348": { live: true,  name: "배달 메뉴 원가 정산 엑셀 + 3사 실수령 계산기" },
    "941859": { live: true,  name: "숙소 안내문 하우스룰 명부 5개 언어" },
    "941899": { live: true,  name: "배달 원가 진단 적정가 해석 리포트" }
  }
};
(function(){
  var cfg = window.CB_KMONG;
  function sync(){
    document.querySelectorAll('a[data-kmong-id]').forEach(function(a){
      var id = a.getAttribute('data-kmong-id');
      var g = cfg.gigs[id];
      a.href = (g && g.live) ? ('https://kmong.com/gig/' + id) : cfg.profile;
    });
  }
  sync();
  if (window.MutationObserver && document.documentElement) {
    new MutationObserver(sync).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
</script>
</body>
</html>
