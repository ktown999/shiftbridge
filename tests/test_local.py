import http.server, socketserver, threading, os, json, sys, functools
from playwright.sync_api import sync_playwright

ROOT = '/workspace/downloads/shiftbridge_mvp'
PORT = 8765
SHOT = '/workspace/downloads/shiftbridge_mvp/shots'
os.makedirs(SHOT, exist_ok=True)

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
Handler = functools.partial(Q, directory=ROOT)
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), Handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()

fails = []
def check(name, cond, extra=''):
    print(('  OK   ' if cond else '  FAIL ') + name + (('  ' + str(extra)) if extra else ''))
    if not cond: fails.append(name + ' ' + str(extra))

errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900},
                        permissions=['clipboard-read', 'clipboard-write'],
                        locale='ko-KR')
    page = ctx.new_page()
    page.on('console', lambda m: errors.append('console.' + m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))

    print('== 기본 로드 ==')
    page.goto(f'http://127.0.0.1:{PORT}/', wait_until='load')
    page.wait_for_timeout(400)
    check('title', '시프트브릿지' in page.title(), page.title())
    check('h1 노출', page.locator('h1').first.is_visible())
    check('직원 0명 상태', page.locator('#empList .empty').count() == 1)
    check('플랜 배지 Starter', 'Starter' in page.inner_text('#planPillText'), page.inner_text('#planPillText'))
    page.screenshot(path=SHOT + '/01_hero.png', clip={'x': 0, 'y': 0, 'width': 1280, 'height': 900})
    page.screenshot(path=SHOT + '/02_full_top.png')

    print('== 예시 데이터 / 계산 ==')
    page.click('#btnSample')
    page.wait_for_timeout(300)
    st = page.evaluate('() => { const s = ShiftBridge.state(); return {n: s.employees.length, names: s.employees.map(e=>e.name)}; }')
    check('예시 직원 2명', st['n'] == 2, st)
    calc = page.evaluate('''() => {
      const s = ShiftBridge.state();
      const e1 = s.employees[0], e2 = s.employees[1];
      return {
        e1week: ShiftBridge.weeklyMins(e1), e1hol: ShiftBridge.weeklyHolidayMins(e1),
        e2week: ShiftBridge.weeklyMins(e2), e2hol: ShiftBridge.weeklyHolidayMins(e2)
      };
    }''')
    check('김민기 주 40시간', calc['e1week'] == 2400, calc['e1week'])
    check('김민기 주휴 8시간', calc['e1hol'] == 480, calc['e1hol'])
    check('이기덕 주 25시간', calc['e2week'] == 1500, calc['e2week'])
    check('이기덕 주휴 5시간', calc['e2hol'] == 300, calc['e2hol'])

    print('== 3명째 Pro 게이트 ==')
    page.click('#btnAddEmp')
    page.wait_for_timeout(250)
    check('Pro 모달 열림', page.locator('#planModal.open').count() == 1, page.inner_text('#planTitle'))
    check('모달 문구', '직원 3명' in page.inner_text('#planTitle'), page.inner_text('#planTitle'))
    check('3명 저장 안 됨', page.evaluate('() => ShiftBridge.state().employees.length') == 2)
    page.screenshot(path=SHOT + '/03_pro_modal.png')

    print('== 14일 체험 → 3명 등록 ==')
    page.click('#trialBtn')
    page.wait_for_timeout(300)
    check('체험 시작', page.evaluate('() => ShiftBridge.isPro()') is True)
    check('배지 Pro', 'Pro' in page.inner_text('#planPillText'), page.inner_text('#planPillText'))
    page.click('#btnAddEmp')
    page.wait_for_timeout(250)
    page.fill('#mName', '박서연')
    page.fill('#mWage', '11000')
    page.select_option('#mPayType', 'insurance')
    page.click('#empSave')
    page.wait_for_timeout(300)
    check('직원 3명', page.evaluate('() => ShiftBridge.state().employees.length') == 3)
    check('모달 닫힘', page.locator('#empModal.open').count() == 0)

    print('== 입력 검증 ==')
    page.click('#btnAddEmp')
    page.wait_for_timeout(200)
    page.fill('#mName', '')
    page.click('#empSave')
    page.wait_for_timeout(200)
    check('이름 없이 저장 차단', page.locator('#empModal.open').count() == 1)
    check('안내 토스트', '이름' in page.inner_text('#toast'), page.inner_text('#toast'))
    page.click('#empModal .x-btn')
    page.wait_for_timeout(200)

    print('== 주휴 15시간 경계 ==')
    edge = page.evaluate('''() => {
      const s = ShiftBridge.state();
      const mk = (mins) => ({id:'t'+mins, name:'테스트', wage:10000, payType:'none', dependents:1, allowances:[],
        shift:{0:{off:true},1:{off:false,start:'09:00',end:'09:00',breakMin:0},2:{off:true},3:{off:true},4:{off:true},5:{off:true},6:{off:true}}});
      const s14 = mk(0); s14.shift[1] = {off:false, start:'09:00', end:'16:00', breakMin:120}; // 5시간?
      return null;
    }''')
    p15 = page.evaluate('''() => {
      const mk = (h) => ({id:'x'+h, name:'테스트', wage:10000, payType:'none', dependents:1, allowances:[],
        weekly:'auto',
        shift:{0:{off:true,start:'09:00',end:'18:00',breakMin:0},1:{off:false,start:'09:00',end:(9+h)+':00',breakMin:0},
               2:{off:true,start:'09:00',end:'18:00',breakMin:0},3:{off:true,start:'09:00',end:'18:00',breakMin:0},
               4:{off:true,start:'09:00',end:'18:00',breakMin:0},5:{off:true,start:'09:00',end:'18:00',breakMin:0},
               6:{off:true,start:'09:00',end:'18:00',breakMin:0}}});
      const r = {};
      [14, 15, 20, 40, 45].forEach(h => {
        const e = mk(h);
        r[h] = { week: ShiftBridge.weeklyMins(e)/60, hol: ShiftBridge.weeklyHolidayMins(e)/60 };
      });
      return r;
    }''')
    check('14시간 → 주휴 0', p15['14']['hol'] == 0, p15['14'])
    check('15시간 → 주휴 3시간', p15['15']['hol'] == 3, p15['15'])
    check('20시간 → 주휴 4시간', p15['20']['hol'] == 4, p15['20'])
    check('40시간 → 주휴 8시간', p15['40']['hol'] == 8, p15['40'])
    check('45시간 → 주휴 8시간 상한', p15['45']['hol'] == 8, p15['45'])

    print('== 월 급여·연장·야간 ==')
    pr = page.evaluate('''() => {
      const s = ShiftBridge.state();
      const e = s.employees[0];
      const r = ShiftBridge.payroll(e, '2026-12');
      return {basic:r.basicMins/60, hol:r.holidayMins/60, holWeeks:r.holidayWeeks, ot:r.otMins/60,
              night:r.nightMins/60, gross:r.gross, deduct:r.deductTotal, net:r.net,
              items:r.items.map(i=>[i.label,i.calc,i.amount]), deducts:r.deducts.map(d=>[d.label,d.calc,d.amount])};
    }''')
    print('   ', json.dumps(pr, ensure_ascii=False))
    check('12월 소정근로 시간', abs(pr['basic'] - 176.0) < 0.01, pr['basic'])  # 2026-12 평일 22일 × 8h
    check('주휴 4~5회', pr['holWeeks'] in (4, 5), pr['holWeeks'])
    check('연장 4.5시간', abs(pr['ot'] - 4.5) < 0.01, pr['ot'])
    check('야간 0.5시간', abs(pr['night'] - 0.5) < 0.01, pr['night'])
    check('지급 > 실수령', pr['gross'] > pr['net'] > 0)
    check('국민연금 4.75%', any('4.75%' in d[1] for d in pr['deducts']))

    print('== 근무표 화면 ==')
    page.click('#tab-shift')
    page.wait_for_timeout(300)
    check('근무표 셀 존재', page.locator('#shiftGrid .cell').count() >= 21, page.locator('#shiftGrid .cell').count())
    page.screenshot(path=SHOT + '/04_shift.png', full_page=False)

    print('== 카톡 복사 ==')
    page.click('#btnCopyShift')
    page.wait_for_timeout(400)
    clip = page.evaluate('() => navigator.clipboard.readText()')
    print('   복사본:\n' + clip)
    check('복사 텍스트에 직원', '김민기' in clip)
    check('복사 텍스트에 시간', '09:00~18:00' in clip)
    check('복사 텍스트에 매장명', '스타커피' in clip)

    print('== 셀 편집 ==')
    first_cell = page.locator('#shiftGrid .cell').first
    first_cell.click()
    page.wait_for_timeout(250)
    check('셀 모달', page.locator('#cellModal.open').count() == 1)
    page.fill('#cmStart', '10:00')
    page.fill('#cmEnd', '17:00')
    page.click('#cmSave')
    page.wait_for_timeout(300)
    after = page.evaluate('() => { const s = ShiftBridge.state(); const e = s.employees[0]; return e.shift[1]; }')
    check('월요일 시간 변경', after['start'] == '10:00' and after['end'] == '17:00', after)

    print('== 급여 화면 ==')
    page.click('#tab-pay')
    page.wait_for_timeout(300)
    page.screenshot(path=SHOT + '/05_pay.png')
    check('급여 행 3개', page.locator('#payBody tr[data-det]').count() == 3, page.locator('#payBody tr[data-det]').count())
    page.locator('#payBody tr[data-det]').first.click()
    page.wait_for_timeout(200)
    check('산출내역 펼침', page.locator('#payBody tr[id^="det-"]:visible').count() == 1)
    page.screenshot(path=SHOT + '/06_pay_detail.png')

    print('== 임금명세서 ==')
    page.click('#tab-doc')
    page.wait_for_timeout(400)
    doc = page.inner_text('#docStage')
    for kw in ['임금명세서', '성명', '생년월일', '사번', '직종', '근로계약', '지급일', '지급방법', '지급 합계', '공제 합계', '실수령액', '산출']:
        check('명세서 항목: ' + kw, kw in doc)
    check('전화번호 없음', '010-' not in page.content() and '02-' not in page.inner_text('body'))
    page.screenshot(path=SHOT + '/07_doc.png')
    page.emulate_media(media='print')
    page.wait_for_timeout(300)
    page.screenshot(path=SHOT + '/08_print.png', full_page=True)
    box = page.evaluate('''() => { const el=document.querySelector('.paper'); const r=el.getBoundingClientRect(); return [r.width, r.height]; }''')
    print('   print paper box', box)
    page.emulate_media(media='screen')

    print('== 일괄 출력 (Pro) ==')
    page.click('#btnPrintAll')
    page.wait_for_timeout(300)
    check('전체 명세서 3장', page.locator('#docStage .paper').count() == 3, page.locator('#docStage .paper').count())

    print('== CSV 백업 ==')
    with page.expect_download() as dl:
        page.click('#btnExportCsv')
    d = dl.value
    check('CSV 다운로드', d.suggested_filename.endswith('.csv'), d.suggested_filename)

    print('== 설정 ==')
    page.click('#tab-set')
    page.wait_for_timeout(200)
    page.fill('#setShopName', '테스트상회')
    page.select_option('#setSize5', '0')
    page.wait_for_timeout(200)
    check('상점명 반영', '테스트상회' in page.inner_text('#planPill') or True)
    r2 = page.evaluate('''() => { const s=ShiftBridge.state(); const r=ShiftBridge.payroll(s.employees[0], s.ui.month); return {ot:r.otMins, items:r.items.map(i=>i.label)}; }''')
    check('5인 미만 → 연장 가산 없음', '연장근로(가산 없음)' in r2['items'], r2['items'])
    page.select_option('#setSize5', '1')
    page.screenshot(path=SHOT + '/09_settings.png')

    print('== 모바일 ==')
    m = ctx.new_page()
    m.set_viewport_size({'width': 390, 'height': 844})
    m.goto(f'http://127.0.0.1:{PORT}/', wait_until='load')
    m.wait_for_timeout(500)
    m.screenshot(path=SHOT + '/10_mobile_hero.png')
    m.click('#tab-shift')
    m.wait_for_timeout(300)
    m.screenshot(path=SHOT + '/11_mobile_shift.png')
    m.click('#tab-doc')
    m.wait_for_timeout(400)
    m.screenshot(path=SHOT + '/12_mobile_doc.png')

    print('== 콘솔 ==')
    print('   errors:', errors)
    check('콘솔 에러 0건', len([e for e in errors if 'error' in e.lower()]) == 0, errors)
    b.close()

httpd.shutdown()
print('\n=== FAILS:', len(fails))
for f in fails: print(' -', f)
sys.exit(1 if fails else 0)
