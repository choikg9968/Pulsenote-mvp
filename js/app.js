/*
 * PulseNote — UI controller (vanilla JS, no dependencies).
 * Views: 홈 / 측정 / 추세 / 설정. All data stays in localStorage.
 */
(function () {
  'use strict';

  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  const esc = Store.esc;
  /* 순수 코어(core-engine.js)의 계산 모듈 — UI와 분리되어 있음 */
  const Engine = PulseCore.Engine;
  const PPG = PulseCore.PPG;

  /* v1.1.1 실기기 물리 측정용 신호 세기(perf) 1줄 — 숫자일 때만 toFixed(4), 없으면 미표시 */
  function perfText(perf) {
    if (typeof perf !== 'number' || !isFinite(perf)) return '';
    return '신호 세기(perf) ' + perf.toFixed(4) + ' · 기준 ≥ 0.005';
  }

  /* ---------- state ---------- */
  let S = Store.load();
  if (!S) {
    S = Store.createInitialState();
    Store.save(S);
  } else if (Store.rolloverToday(S)) {
    Store.save(S);
  }

  const UI = {
    tab: 'home',
    period: 7,
    demoSpeed: 1,
    pendingDeleteId: null,
    resetConfirm: false,
    homeAnimated: false,
    sheetDraft: null
  };

  const BAND = {
    calm:    { from: '#86F5D6', to: '#22B596', glow: 'rgba(95,227,192,.35)' },
    fair:    { from: '#FFE29A', to: '#FFB03B', glow: 'rgba(255,186,80,.32)' },
    recover: { from: '#FFB0A3', to: '#FF6A6A', glow: 'rgba(255,120,120,.32)' },
    none:    { from: '#4A5568', to: '#27313D', glow: 'rgba(255,255,255,.05)' }
  };

  const TAG_PHRASE = {
    '카페인': '카페인을 마신 날',
    '음주': '음주한 날',
    '야근': '야근한 날',
    '운동': '운동한 날'
  };

  function persist() { Store.save(S); }

  function signed(n, suffix) {
    n = Math.round(n);
    const s = n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '±0';
    return s + (suffix || '');
  }

  /* 평소 대비 변화율(%) — 소수 첫째 자리, 음수는 −(U+2212) 표기 */
  function signedPct(p) {
    if (p == null) return '—';
    const r = Math.round(p * 10) / 10;
    const s = r > 0 ? '+' + r.toFixed(1) : r < 0 ? '−' + Math.abs(r).toFixed(1) : '±0.0';
    return s + '%';
  }

  /* ---------- v1.1 개인 기준선(기기별 정규화) ---------- */
  function baselineContext() {
    const B = PulseCore.Baseline;
    const today = Store.todayStr();
    const src = B.normalizeSource(S.settings.deviceSource);
    const changedAt = S.settings.deviceChangedAt;
    const recal = !!(changedAt && today >= changedAt && today <= PulseCore.date.addDays(changedAt, B.RECALIBRATION_DAYS));
    const base = B.computePersonalBaseline(S.records, src, {
      today: today,
      windowDays: recal ? B.RECALIBRATION_DAYS : B.BASELINE_WINDOW_DAYS
    });
    const rec = Store.todayRecord(S);
    const cmp = rec ? B.compareToBaseline({
      bpm: rec.bpm, rmssd: rec.rmssd,
      device: B.recordSource(rec), hrvMetric: rec.hrvMetric || B.HRV_DEFAULT_METRIC
    }, base, { recalibrationBaseline: B.recalibrationBaseline(S.records, src, { today: today }) }) : null;
    return { base: base, cmp: cmp, recal: recal, rec: rec };
  }

  function truncate(str, len) {
    str = String(str || '');
    return str.length > len ? str.slice(0, len) + '…' : str;
  }

  /* =========================================================
   * Navigation
   * ========================================================= */
  function setTab(tab) {
    if (M.phase === 'running') cancelCapture(true);
    UI.tab = tab;
    UI.pendingDeleteId = null;
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    $$('.view').forEach(function (v) { v.hidden = v.dataset.view !== UI.tab; });
    $$('.tab').forEach(function (b) {
      const on = b.dataset.tab === UI.tab;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (UI.tab === 'home') renderHome();
    else if (UI.tab === 'trends') renderTrends();
    else if (UI.tab === 'settings') renderSettings();
    else if (UI.tab === 'measure') renderMeasureIdle();
  }

  /* =========================================================
   * HOME
   * ========================================================= */
  function renderHome() {
    const el = $('#view-home');
    const today = Store.todayStr();
    const rec = Store.todayRecord(S);
    const base = rec ? Store.baselineFor(S, today) : null;
    const score = rec ? rec.score : null;
    const st = Engine.statusFor(score);
    const delta = (rec && base.score != null) ? Math.round(rec.score - base.score) : null;
    const hour = new Date().getHours();
    const act = Engine.actionFor({ score: score, tags: S.today.tags, hour: hour, sleep: S.today.sleep });
    const colors = BAND[st.id] || BAND.none;

    const C = 2 * Math.PI * 82;
    const target = score == null ? C : C * (1 - score / 100);
    const animate = !UI.homeAnimated && score != null;
    const startOff = animate ? C : target;

    /* source badge */
    let srcChip = '<span class="chip chip-plain">오늘 측정 전</span>';
    if (rec) {
      if (rec.isSample) srcChip = '<span class="chip chip-sample">샘플 데이터</span>';
      else if (rec.source === 'demo') srcChip = '<span class="chip chip-demo">데모 측정</span>';
      else srcChip = '<span class="chip chip-cam">카메라 측정</span>';
    }

    /* delta line */
    let deltaHtml;
    if (rec && delta != null) {
      const cls = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
      const arrow = delta > 0 ? '▲' : delta < 0 ? '▼' : '–';
      deltaHtml = '<div class="delta ' + cls + '">' +
        '<span class="delta-main">' + arrow + ' 7일 기준선 대비 ' + signed(delta, '점') + '</span>' +
        '<span class="delta-sub">기준선 ' + Math.round(base.score) + '점 · 최근 ' + base.days + '일 평균</span></div>';
    } else if (rec) {
      deltaHtml = '<div class="delta flat"><span class="delta-main">기준선 형성 중</span>' +
        '<span class="delta-sub">기록이 3일 쌓이면 개인 기준선이 만들어져요</span></div>';
    } else {
      deltaHtml = '<div class="delta flat"><span class="delta-main">오늘은 아직 측정 전</span>' +
        '<span class="delta-sub">30초 체크로 오늘의 점수를 만들어요</span></div>';
    }

    /* why chips */
    let whyChips = '';
    if (rec && base) {
      const hrvPct = rec.rmssd ? Math.round((rec.rmssd / base.rmssd - 1) * 100) : 0;
      const hrDiff = Math.round(rec.bpm - base.bpm);
      whyChips += '<span class="why-chip">HRV 기준선 ' + esc(signed(hrvPct, '%')) + '</span>';
      whyChips += '<span class="why-chip">심박 기준선 ' + esc(signed(hrDiff)) + '</span>';
      whyChips += '<span class="why-chip">수면 ' + esc(Engine.sleepLabel(S.today.sleep)) + '</span>';
      if (S.today.tags.length) whyChips += '<span class="why-chip why-tag">태그 ' + esc(S.today.tags.join(' · ')) + '</span>';
    }

    /* metrics */
    let hrVal = '--', hrvVal = '--', hrSub = '측정 전', hrvSub = '측정 전', hrCls = '', hrvCls = '';
    if (rec) {
      const hrDiff = Math.round(rec.bpm - base.bpm);
      const hrvPct = rec.rmssd ? Math.round((rec.rmssd / base.rmssd - 1) * 100) : null;
      hrVal = esc(rec.bpm);
      hrSub = '기준선 ' + esc(signed(hrDiff));
      hrCls = hrDiff < 0 ? 'good' : hrDiff > 0 ? 'warn' : '';
      hrvVal = rec.rmssd ? esc(rec.rmssd) : '—';
      if (hrvPct == null) { hrvSub = '기준선 —'; } else { hrvSub = '기준선 ' + esc(signed(hrvPct, '%')); hrvCls = hrvPct > 0 ? 'good' : hrvPct < 0 ? 'warn' : ''; }
    }
    const sleepLabel = Engine.sleepLabel(S.today.sleep);
    const memoText = S.today.memo ? truncate(S.today.memo, 9) : '메모 추가';
    const sleepCls = S.today.sleep === 'good' ? 'good' : S.today.sleep === 'short' ? 'warn' : '';

    /* tags */
    let tagBtns = '';
    Engine.TAGS.forEach(function (t) {
      const on = S.today.tags.indexOf(t.id) !== -1;
      tagBtns += '<button type="button" class="tag-btn ' + t.cls + (on ? ' active' : '') + '" data-action="toggle-tag" data-tag="' + esc(t.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="t-emoji" aria-hidden="true">' + t.emoji + '</span>' + esc(t.label) + '</button>';
    });

    const dash = 515.22;

    /* v1.1 내 기준선 카드 — 선택 기기(source) 기준 보정 상태 / 평소 대비 % */
    const bc = baselineContext();
    const bb = bc.base;
    const bcmp = bc.cmp;
    let bBadge, bBadgeCls, bMain, bSub;
    const calWord = bc.recal ? '재보정 중 ' : '보정 중 ';
    if (bcmp && !bcmp.calibrating) {
      bBadge = bcmp.label; bBadgeCls = bcmp.status;
      bMain = '평소 대비 BPM ' + signedPct(bcmp.deltaPct) + ' · HRV ' + signedPct(bcmp.hrvDeltaPct);
      bSub = '같은 기기 최근 ' + bb.windowDays + '일 평균(' + Math.round(bb.bpm.mean) + ' BPM · ' +
        (bb.hrv.mean != null ? Math.round(bb.hrv.mean) + ' ms ' + bb.hrvMetric : '—') + ') · 표본 ' + bb.n + '회';
    } else if (bcmp) {
      bBadgeCls = 'calibrating';
      const isRecal = bcmp.status === 'recalibrating';
      bBadge = (isRecal ? '재보정 중 ' : '보정 중 ') + bcmp.progress + '회';
      bMain = isRecal ? '기기가 바뀌어 새 기준선을 다시 맞추는 중이에요' : '기준선을 만드는 중이에요';
      bSub = '같은 기기(' + bb.sourceLabel + ')로 ' + bcmp.remaining + '회 더 재면 평소 대비(%)가 보여요';
    } else if (bb.state === 'ready') {
      bBadge = '기준선 준비 완료'; bBadgeCls = 'normal';
      bMain = '기준선 표본 ' + bb.n + '회 · 평균 ' + Math.round(bb.bpm.mean) + ' BPM';
      bSub = 'HRV ' + (bb.hrv.mean != null ? Math.round(bb.hrv.mean) + ' ms (' + bb.hrvMetric + ')' : '—') + ' · 최근 ' + bb.windowDays + '일 · 오늘 측정 전';
    } else {
      bBadgeCls = 'calibrating';
      bBadge = calWord + bb.progress + '회';
      bMain = '기준선을 만드는 중이에요';
      bSub = '같은 기기로 ' + bb.remaining + '회 더 재면 기준선이 만들어져요';
    }
    const baselineCard =
      '<section class="card baseline-card" id="home-baseline-card" aria-label="내 기준선">' +
        '<div class="base-head">' +
          '<span class="eyebrow">내 기준선 · <span id="base-device-label">' + esc(bb.sourceLabel) + '</span></span>' +
          '<span class="base-badge bb-' + bBadgeCls + '" id="base-badge">' + esc(bBadge) + '</span>' +
        '</div>' +
        '<div class="base-main" id="base-main">' + esc(bMain) + '</div>' +
        '<div class="base-sub tiny" id="base-sub">' + esc(bSub) + '</div>' +
      '</section>';

    /* v1.2 14일 기준선 보정 온보딩 — 접이식(details) 2~3줄 설명 */
    const onboardingHtml =
      '<details class="card onboard-card" id="onboarding-14d">' +
        '<summary class="onboard-summary">' +
          '<span class="eyebrow">왜 14일 기준선이 필요할까요?</span>' +
          '<span class="onboard-chev" aria-hidden="true">▾</span>' +
        '</summary>' +
        '<div class="onboard-body">' +
          '<p>워치·링·폰은 <b>기기마다 심박·HRV 절대값이 달라요</b>. 그래서 기기별 절대값 대신 <b>같은 기기 최근 14일 내 평균 대비 변화(%)</b>로 오늘을 봐요.</p>' +
          '<p>같은 기기로 <b>3회 이상</b> 재면 내 기준선이 만들어지고, 기기를 바꾸면 <b>7일</b> 동안 새 기기에 맞춰 자동으로 다시 보정해요.</p>' +
        '</div>' +
      '</details>';

    el.innerHTML =
      '<div class="home-top">' +
        '<div class="home-date">' + esc(Store.fmtKoDate(today)) + '</div>' +
        '<div class="home-chips">' + srcChip + '</div>' +
      '</div>' +

      '<section class="card gauge-card band-' + st.id + '" aria-label="오늘의 컨디션 점수">' +
        '<div class="gauge-head">' +
          '<span class="eyebrow">오늘의 컨디션</span>' +
          '<span class="status-pill band-' + st.id + '"><i></i>' + esc(st.label) + '</span>' +
        '</div>' +
        '<div class="gauge-wrap">' +
          '<svg class="gauge" viewBox="0 0 200 200" width="160" height="160" role="img" aria-label="' + (score == null ? '측정 전' : '컨디션 점수 ' + score + '점') + '">' +
            '<defs><linearGradient id="gGrad" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0" stop-color="' + colors.from + '"/><stop offset="1" stop-color="' + colors.to + '"/>' +
            '</linearGradient></defs>' +
            '<circle cx="100" cy="100" r="82" class="gauge-track" stroke-width="13" fill="none"/>' +
            '<circle cx="100" cy="100" r="82" class="gauge-arc' + (animate ? ' animate' : '') + '" stroke-width="13" fill="none" stroke-linecap="round" stroke="url(#gGrad)" ' +
              'stroke-dasharray="' + C.toFixed(2) + '" stroke-dashoffset="' + startOff.toFixed(2) + '" data-target="' + target.toFixed(2) + '" transform="rotate(-90 100 100)"/>' +
          '</svg>' +
          '<div class="gauge-center">' +
            '<div class="gauge-num' + (score == null ? ' none' : '') + '">' + (score == null ? '–' : esc(score)) + '</div>' +
            '<div class="gauge-cap">컨디션 점수 <span>/ 100</span></div>' +
          '</div>' +
        '</div>' +
        deltaHtml +
      '</section>' +

      baselineCard +

      onboardingHtml +

      '<section class="card action-card band-' + act.band + '" aria-label="오늘의 1줄 행동">' +
        '<div class="action-head">' +
          '<span class="eyebrow"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" fill="currentColor"/></svg> 오늘의 1줄 행동</span>' +
          '<span class="rule-chip">' + esc(act.rule) + '</span>' +
        '</div>' +
        '<p class="action-text" id="action-text">' + esc(act.text) + '</p>' +
        (whyChips ? '<div class="why-row">' + whyChips + '</div>' : '') +
      '</section>' +

      '<div class="block-head"><span>오늘의 컨디션 태그</span><span class="hint">탭하면 1줄 행동이 바로 바뀌어요</span></div>' +
      '<div class="tag-row" role="group" aria-label="오늘의 컨디션 태그">' + tagBtns + '</div>' +

      '<div class="metrics">' +
        '<div class="metric">' +
          '<div class="m-label"><span class="m-dot dot-hr"></span>심박</div>' +
          '<div class="m-val">' + hrVal + '<small>BPM</small></div>' +
          '<div class="m-sub ' + hrCls + '">' + hrSub + '</div>' +
        '</div>' +
        '<div class="metric">' +
          '<div class="m-label"><span class="m-dot dot-hrv"></span>HRV<small class="m-label-sub">RMSSD</small></div>' +
          '<div class="m-val">' + hrvVal + '<small>ms</small></div>' +
          '<div class="m-sub ' + hrvCls + '">' + hrvSub + '</div>' +
        '</div>' +
        '<button type="button" class="metric metric-btn" data-action="open-memo" aria-label="수면과 회복 메모 편집">' +
          '<div class="m-label"><span class="m-dot dot-sleep"></span>수면·회복</div>' +
          '<div class="m-val m-val-sm ' + sleepCls + '">' + esc(sleepLabel) + '</div>' +
          '<div class="m-sub ' + (S.today.memo ? 'memo' : '') + '">' + esc(memoText) + ' <span class="m-edit">›</span></div>' +
        '</button>' +
      '</div>' +

      '<button type="button" class="cta" data-action="go-measure" id="btn-cta-measure">' +
        '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M2 12h4l2.2-6 3.2 12 2.6-9 1.6 3H22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '30초 측정 시작' +
      '</button>' +

      '<p class="home-foot tiny">비의료 웰니스 참고용 수치예요 · 모든 기록은 이 기기에만 저장돼요</p>';

    if (animate) {
      const arc = el.querySelector('.gauge-arc');
      if (arc) {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { arc.style.strokeDashoffset = String(target); });
        });
      }
    }
    UI.homeAnimated = true;
  }

  function toggleTag(id) {
    const arr = S.today.tags;
    const i = arr.indexOf(id);
    if (i === -1) arr.push(id); else arr.splice(i, 1);
    const rec = Store.todayRecord(S);
    if (rec) {
      rec.tags = arr.slice();
      Store.recomputeAllScores(S);
    }
    persist();
    renderHome();
  }

  /* ---------- memo bottom sheet ---------- */
  function openMemoSheet() {
    UI.sheetDraft = { sleep: S.today.sleep, memo: S.today.memo || '' };
    $('#memo-input').value = UI.sheetDraft.memo;
    updateSheetUI();
    $('#sheet').hidden = false;
    document.body.classList.add('no-scroll');
  }
  function updateSheetUI() {
    $$('#sheet [data-action="draft-sleep"]').forEach(function (b) {
      const on = b.dataset.sleep === UI.sheetDraft.sleep;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function closeSheet() {
    $('#sheet').hidden = true;
    document.body.classList.remove('no-scroll');
    UI.sheetDraft = null;
  }
  function saveSheet() {
    if (!UI.sheetDraft) return;
    const memo = String($('#memo-input').value || '').trim().slice(0, 80);
    S.today.sleep = UI.sheetDraft.sleep;
    S.today.memo = memo;
    const rec = Store.todayRecord(S);
    if (rec) {
      rec.sleep = S.today.sleep;
      rec.memo = memo;
      Store.recomputeAllScores(S);
    }
    persist();
    closeSheet();
    renderHome();
    toast('수면·회복 메모를 오늘 기록에 반영했어요');
  }

  /* =========================================================
   * MEASURE — camera PPG + demo waveform
   * ========================================================= */
  const M = {
    phase: 'idle',       // idle | running | result
    mode: null,          // camera | demo
    speed: 1,
    seconds: 30,         // v1.2 측정 모드: 30초 간이(기본) / 60초 정밀(HRV 권장)
    samples: [],
    simT: 0,
    realStart: 0,
    timerId: null,
    rafId: null,
    stream: null,
    track: null,
    torchSupported: null,
    analysis: null,
    lastAnalyzeReal: 0,
    lastDrawReal: 0,
    result: null,
    lastLog: null,       // v1.2 최근 측정 원시 {t, r} 로그(로컬 생성 전용)
    lastAttempt: null,   // v1.2 다시 측정하기용 최근 시도 모드
    demoAll: null,
    demoIdx: 0,
    off: null,
    offCtx: null,
    busy: false
  };

  /* ---------- v1.2 측정 모드(30초 간이 기본 / 60초 정밀 HRV 권장) ---------- */
  function measureSeconds() {
    return S.settings.measureSeconds === 60 ? 60 : 30;
  }

  function applyMeasureModeUI() {
    const sec = measureSeconds();
    $$('#m-idle [data-action="measure-seconds"]').forEach(function (b) {
      const on = Number(b.dataset.seconds) === sec;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const title = $('#measure-title');
    const sub = $('#measure-sub');
    if (title) title.textContent = sec === 60 ? '60초 정밀 체크' : '30초 체크';
    if (sub) sub.textContent = sec === 60
      ? '손가락을 후면 카메라·플래시에 60초 대고 있으면 돼요. HRV(간이 RMSSD 추정) 변동을 더 길게 봐요.'
      : '손가락을 후면 카메라·플래시에 30초만 대고 있으면 돼요.';
    const note = $('#measure-mode-note');
    if (note) note.textContent = sec === 60 ? '60초 정밀 · HRV 권장' : '30초 간이 · 기본';
    const desc = $('#measure-mode-desc');
    if (desc) desc.textContent = sec === 60
      ? '60초 (HRV 권장) 모드예요. 심박 간격 변동(간이 RMSSD 추정)을 60초 동안 모아요 — 같은 자세로 매일 재면 변화(%)를 더 안정적으로 봐요.'
      : '30초 간이 모드예요. 60초 (HRV 권장) 모드는 심박 간격 변동(간이 RMSSD 추정)을 더 길게 모아요.';
    const norm = $('#demo-speed-norm');
    const fast = $('#demo-speed-fast');
    if (norm) norm.textContent = '정상 ' + sec + '초';
    if (fast) fast.textContent = '빠르게 ' + (sec === 60 ? '6초' : '3초');
  }

  function setMeasureSeconds(v) {
    const sec = Number(v) === 60 ? 60 : 30;
    if (S.settings.measureSeconds === sec) return;
    S.settings.measureSeconds = sec;
    persist();
    applyMeasureModeUI();
    toast(sec === 60 ? '60초 (HRV 권장) 모드로 바꿨어요' : '30초 (기본) 모드로 바꿨어요');
  }

  function cameraAvailable() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext !== false);
  }

  function renderMeasureIdle() {
    applyMeasureModeUI();
    updateMeasurePanels();
    const note = $('#camera-support-note');
    const btn = $('#btn-start-camera');
    if (!cameraAvailable()) {
      note.textContent = '이 브라우저·환경에서는 카메라를 열 수 없어요 — 아래 데모 파형으로 체험해 보세요.';
      btn.disabled = true;
    } else {
      note.textContent = '카메라 권한을 허용하면 후면 카메라와 플래시를 켜요. 실기기 Android Chrome 권장.';
      btn.disabled = false;
    }
    $$('#m-idle [data-action="demo-speed"]').forEach(function (b) {
      const on = Number(b.dataset.speed) === UI.demoSpeed;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function updateMeasurePanels() {
    $('#m-idle').hidden = M.phase !== 'idle';
    $('#m-live').hidden = M.phase !== 'running';
    $('#m-result').hidden = M.phase !== 'result';
  }

  function showMeasureError(msg) {
    const box = $('#m-error');
    box.textContent = msg;
    box.hidden = false;
  }
  function hideMeasureError() {
    const box = $('#m-error');
    box.hidden = true;
    box.textContent = '';
    box.innerHTML = '';
  }

  function setDemoSpeed(v) {
    UI.demoSpeed = v === 10 ? 10 : 1;
    $$('#m-idle [data-action="demo-speed"]').forEach(function (b) {
      const on = Number(b.dataset.speed) === UI.demoSpeed;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function stopStream() {
    if (M.stream) {
      try { M.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
      M.stream = null;
      M.track = null;
    }
    const v = $('#m-video');
    if (v) {
      try { v.pause(); } catch (e) { /* ignore */ }
      v.srcObject = null;
    }
  }

  function stopTimers() {
    if (M.timerId) { clearInterval(M.timerId); M.timerId = null; }
    if (M.rafId) { cancelAnimationFrame(M.rafId); M.rafId = null; }
  }

  function beginRun(mode, speed) {
    stopTimers();
    M.phase = 'running';
    M.mode = mode;
    M.speed = speed;
    M.seconds = measureSeconds();
    M.lastAttempt = { mode: mode, seconds: M.seconds };
    M.samples = [];
    M.simT = 0;
    M.analysis = null;
    M.result = null;
    M.realStart = performance.now();
    M.lastAnalyzeReal = 0;
    M.lastDrawReal = 0;
    M.demoIdx = 0;

    hideMeasureError();
    updateMeasurePanels();

    const chip = $('#m-source-chip');
    if (mode === 'demo') {
      chip.textContent = '데모 파형 · 실제 카메라 아님';
      chip.className = 'chip chip-demo';
    } else {
      chip.textContent = '후면 카메라 · 실측';
      chip.className = 'chip chip-cam';
    }
    $('#m-video-wrap').hidden = mode !== 'camera';
    $('#m-wave-right').textContent = mode === 'demo' ? '데모 파형 · 0.7–3.5 Hz' : '실측 맥파 · 0.7–3.5 Hz';
    $('#m-torch-note').textContent = mode === 'demo'
      ? '데모 모드예요 — 카메라를 쓰지 않고 내장 파형으로 같은 계산을 해요.'
      : (M.torchSupported ? '후면 플래시가 켜졌어요. 손가락으로 렌즈와 플래시를 함께 부드럽게 덮어 주세요.' : '이 기기는 웹에서 플래시 제어(torch)를 지원하지 않아요 — 밝은 곳에서 손가락으로 렌즈를 덮거나 데모로 체험해 보세요.');
    setQuality('check', mode === 'demo' ? '신호 잡는 중' : PPG.QUALITY_LABEL.check);
    $('#m-live-bpm').textContent = '--';
    $('#m-live-hrv').textContent = '--';
    $('#m-count').textContent = String(M.seconds);
    $('#m-progress').style.width = '0%';
    $('#m-wave-right').textContent = (mode === 'demo' ? '데모 파형 · ' : '실측 맥파 · ') + M.seconds + '초 · 0.7–3.5 Hz';
    $('#m-live-hint').textContent = mode === 'demo' ? '데모 파형을 만드는 중…' : '맥파 신호를 잡는 중…';
    const perfEl = $('#m-live-perf');
    if (perfEl) { perfEl.hidden = true; perfEl.textContent = ''; }
    drawWave(null);

    if (mode === 'demo') {
      M.demoAll = PPG.generateDemo({ seconds: M.seconds, seed: 20261230 });
      M.timerId = setInterval(demoTick, 50);
    }
  }

  function setQuality(q, text) {
    const pill = $('#m-quality');
    pill.dataset.q = q;
    $('#m-quality-text').textContent = text || PPG.QUALITY_LABEL[q];
  }

  function applyLiveAnalysis(a) {
    if (!a) return;
    setQuality(a.quality, (M.mode === 'demo' && a.quality === 'check') ? '신호 잡는 중' : PPG.QUALITY_LABEL[a.quality]);
    if (a.ok && a.bpm) $('#m-live-bpm').textContent = String(a.bpm);
    else $('#m-live-bpm').textContent = '--';
    if (a.rmssdOk) $('#m-live-hrv').textContent = String(a.rmssd);
    else $('#m-live-hrv').textContent = '--';
    let hint;
    if (a.quality === 'stable') hint = '안정적으로 측정 중이에요 — 그대로 유지해 주세요';
    else if (a.quality === 'measuring') hint = '맥박 신호를 잡고 있어요 — 손가락 힘을 빼고 그대로 유지해 주세요';
    else if (a.quality === 'unstable') hint = '신호가 불안정해요 — 손가락을 고정하고 다시 측정해 주세요';
    else if (M.mode === 'demo') hint = '데모 파형에서 맥박을 찾는 중…';
    else if (a.reason === 'too_dark') hint = '화면이 너무 어두워요 — 손가락으로 렌즈를 부드럽게 덮어 주세요';
    else hint = '손가락으로 렌즈와 플래시를 은은하게 덮어 주세요';
    $('#m-live-hint').textContent = hint;
    /* v1.1.1 측정 중 하단 메타 영역 — 신호 세기(perf) 1줄(작고 은은하게) */
    const perfEl = $('#m-live-perf');
    if (perfEl) {
      const pTxt = perfText(a.perf);
      perfEl.textContent = pTxt;
      perfEl.hidden = !pTxt;
    }
    drawWave(a.filtered);
  }

  function drawWave(filtered) {
    const c = $('#m-wave');
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = c.clientWidth || 326;
    const cssH = c.clientHeight || 116;
    if (c.width !== Math.round(cssW * dpr) || c.height !== Math.round(cssH * dpr)) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = Math.round((cssH / 4) * i) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke();
    }
    if (!filtered || filtered.length < 10) return;

    const total = filtered.length;
    const show = Math.min(total, 180); /* last 6 s at 30 Hz */
    const start = total - show;
    let maxAbs = 1e-9;
    for (let i = start; i < total; i++) maxAbs = Math.max(maxAbs, Math.abs(filtered[i]));
    const pad = 12;
    ctx.beginPath();
    for (let i = start; i < total; i++) {
      const x = ((i - start) / (show - 1)) * cssW;
      const y = cssH / 2 - (filtered[i] / maxAbs) * (cssH / 2 - pad);
      if (i === start) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    const grad = ctx.createLinearGradient(0, 0, cssW, 0);
    grad.addColorStop(0, 'rgba(95,227,192,0.35)');
    grad.addColorStop(0.55, '#5FE3C0');
    grad.addColorStop(1, '#8C9EFF');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(95,227,192,0.5)';
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function demoTick() {
    if (M.phase !== 'running' || M.mode !== 'demo') return;
    const sec = M.seconds || 30;
    const totalMs = sec * 1000;
    M.simT += 50 * M.speed;
    while (M.demoIdx < M.demoAll.length && M.demoAll[M.demoIdx].t <= M.simT) {
      M.samples.push(M.demoAll[M.demoIdx]);
      M.demoIdx++;
    }
    const elapsed = Math.min(M.simT, totalMs);
    const remaining = Math.max(0, sec - elapsed / 1000);
    $('#m-count').textContent = String(Math.ceil(remaining));
    $('#m-progress').style.width = Math.min(100, elapsed / (totalMs / 100)).toFixed(1) + '%';
    const a = PPG.analyze(M.samples, { windowMs: Math.min(14000, totalMs), endT: elapsed });
    M.analysis = a;
    applyLiveAnalysis(a);
    if (M.simT >= totalMs) finishCapture();
  }

  function cameraLoop(now) {
    if (M.phase !== 'running' || M.mode !== 'camera') return;
    const video = $('#m-video');
    const sec = M.seconds || 30;
    const totalMs = sec * 1000;
    const elapsed = now - M.realStart;

    if (now - M.lastDrawReal >= 32 && video.readyState >= 2 && video.videoWidth > 0) {
      M.lastDrawReal = now;
      const ctx = M.offCtx;
      ctx.drawImage(video, 0, 0, 48, 48);
      const data = ctx.getImageData(0, 0, 48, 48).data;
      let r = 0, g = 0, b = 0, cnt = 0;
      for (let y = 14; y < 34; y++) {
        for (let x = 14; x < 34; x++) {
          const i = (y * 48 + x) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; cnt++;
        }
      }
      M.samples.push({ t: elapsed, r: r / cnt, g: g / cnt, b: b / cnt });
    }

    if (now - M.lastAnalyzeReal >= 250) {
      M.lastAnalyzeReal = now;
      const a = PPG.analyze(M.samples, { windowMs: 10000, endT: elapsed });
      M.analysis = a;
      applyLiveAnalysis(a);
    }

    const remaining = Math.max(0, sec - elapsed / 1000);
    $('#m-count').textContent = String(Math.ceil(remaining));
    $('#m-progress').style.width = Math.min(100, elapsed / (totalMs / 100)).toFixed(1) + '%';

    if (elapsed >= totalMs) { finishCapture(); return; }
    M.rafId = requestAnimationFrame(cameraLoop);
  }

  async function startCamera() {
    if (M.phase === 'running' || M.busy) return;
    hideMeasureError();
    if (!cameraAvailable()) {
      showMeasureError('이 브라우저에서는 카메라를 열 수 없어요. 아래 「데모 파형으로 체험하기」로 체험해 보세요.');
      return;
    }
    M.busy = true;
    const btn = $('#btn-start-camera');
    if (btn) btn.disabled = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }
      });
    } catch (err) {
      M.busy = false;
      if (btn) btn.disabled = false;
      const name = err && err.name;
      let msg = '카메라를 열지 못했어요.';
      if (name === 'NotAllowedError' || name === 'SecurityError') msg = '카메라 권한이 꺼져 있어요. 브라우저 주소창의 카메라 권한을 허용으로 바꾸고 다시 시도해 주세요.';
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') msg = '사용할 수 있는 카메라를 찾지 못했어요.';
      else if (name === 'NotReadableError') msg = '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 시도해 주세요.';
      showMeasureError(msg + ' 대신 「데모 파형으로 체험하기」로 같은 계산 과정을 체험할 수 있어요.');
      return;
    }
    M.busy = false;
    if (btn) btn.disabled = false;
    if (UI.tab !== 'measure') {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
      return;
    }

    stopTimers();
    stopStream();
    M.stream = stream;
    M.track = stream.getVideoTracks()[0] || null;

    /* Flash (torch) — only when the device/browser reports support. */
    M.torchSupported = false;
    try {
      const caps = (M.track && M.track.getCapabilities) ? M.track.getCapabilities() : {};
      if (caps && caps.torch) {
        await M.track.applyConstraints({ advanced: [{ torch: true }] });
        M.torchSupported = true;
      }
    } catch (e) { M.torchSupported = false; }

    const video = $('#m-video');
    video.srcObject = stream;
    try { await video.play(); } catch (e) { /* autoplay may still resolve */ }

    if (!M.off) {
      M.off = document.createElement('canvas');
      M.off.width = 48;
      M.off.height = 48;
      M.offCtx = M.off.getContext('2d', { willReadFrequently: true });
    }

    beginRun('camera', 1);
    M.rafId = requestAnimationFrame(cameraLoop);
  }

  function startDemo() {
    if (M.phase === 'running' || M.busy) return;
    hideMeasureError();
    stopTimers();
    stopStream();
    beginRun('demo', UI.demoSpeed);
  }

  /* ---------- v1.2 측정 실패 이유별 팁 · 원시 {t, r} 디버그 로그(로컬 생성 전용, 서버 전송 0) ---------- */
  function failureInfo(a) {
    const reason = a && a.reason;
    const beats = a && typeof a.beats === 'number' ? a.beats : 0;
    const valid = a && typeof a.validIntervals === 'number' ? a.validIntervals : 0;
    if (reason === 'unstable' || (a && a.quality === 'unstable')) {
      return {
        key: 'unstable',
        title: '맥박 신호가 불안정해요',
        detail: '감지 ' + beats + '회 · 유효 간격 ' + valid + '개로는 믿을 수 있는 결과를 낼 수 없어요.',
        tips: [
          '팔을 무릎이나 책상에 고정하고 손가락을 움직이지 마세요.',
          '렌즈를 세게 누르지 말고 살짝만 덮어요.'
        ]
      };
    }
    if (reason === 'too_dark') {
      return {
        key: 'too_dark',
        title: '화면이 너무 어두워요 · 신호가 약해요',
        detail: '손가락이 렌즈나 플래시를 다 덮지 못했을 때 나와요.',
        tips: [
          '손가락으로 렌즈와 플래시를 빈틈없이 함께 덮어요.',
          '손이 차가우면 손을 따뜻하게 한 뒤 다시 재 보세요.'
        ]
      };
    }
    return {
      key: 'weak_signal',
      title: '맥박 신호가 약해요',
      detail: '손가락 위치나 압력 때문에 맥박이 충분히 잡히지 않았어요.',
      tips: [
        '손가락 위치를 조금 옮겨 렌즈와 플래시를 함께 덮어요.',
        '손이 차가우면 따뜻하게 하고, 힘을 빼고 살짝만 대요.'
      ]
    };
  }

  function renderFailurePanel(a) {
    const sec = M.seconds || measureSeconds();
    const info = failureInfo(a);
    const box = $('#m-error');
    box.innerHTML =
      '<div class="retry-head"><span class="retry-badge">측정 실패 · ' + esc(sec) + '초</span><b class="retry-title">' + esc(info.title) + '</b></div>' +
      '<p class="retry-detail">' + esc(info.detail) + '</p>' +
      '<ul class="retry-tips">' + info.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="retry-capture" id="btn-retry-capture">다시 측정하기</button>' +
      '<div class="log-row">' +
        '<button type="button" class="btn btn-ghost log-btn" data-action="save-log" id="btn-save-log">⬇ 측정 로그 저장 (JSON)</button>' +
        '<button type="button" class="btn btn-ghost log-btn log-copy" data-action="copy-log" id="btn-copy-log">복사</button>' +
      '</div>' +
      '<p class="tiny log-note">최근 측정의 {t, r} 원시 샘플과 메타(기기명 · 목표 fps/초 · perf · 상태 · 사유 · 선두 트림 프레임)를 이 기기에서만 JSON으로 만들어요. 서버 전송 없음.</p>';
    box.hidden = false;
  }

  function retryCapture() {
    const att = M.lastAttempt || { mode: 'camera' };
    hideMeasureError();
    if (att.mode === 'demo') startDemo();
    else startCamera();
  }

  function deviceInfo() {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    let name = '';
    const m = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/[^)]+)?\)/);
    if (m && m[1]) name = m[1].trim();
    if (!name) {
      const p = ua.match(/\(([^)]+)\)/);
      if (p && p[1]) name = p[1].split(';')[0].trim();
    }
    if (!name) name = (typeof navigator !== 'undefined' && navigator.platform) || 'unknown';
    return { name: name, platform: (typeof navigator !== 'undefined' && navigator.platform) || '', userAgent: ua };
  }

  function buildLastLog(mode, samples, a, sec, ok) {
    const dn = deviceInfo();
    const reason = ok ? '' : ((a && a.reason) || (a && a.quality === 'unstable' ? 'unstable' : 'weak_signal'));
    return {
      meta: {
        app: 'PulseNote',
        appVersion: '1.2.1',
        createdAt: new Date().toISOString(),
        source: mode === 'demo' ? 'demo' : 'camera',
        deviceName: dn.name,
        platform: dn.platform,
        userAgent: dn.userAgent,
        deviceSource: PulseCore.Baseline.normalizeSource(S.settings.deviceSource),
        targetFps: 30,
        targetSeconds: sec,
        durationMs: sec * 1000,
        sampleCount: samples.length,
        spanMs: samples.length ? Math.round(samples[samples.length - 1].t) : 0,
        trimmedHead: (a && typeof a.trimmedHead === 'number') ? a.trimmedHead : 0,
        trimmedHeadMs: (a && typeof a.trimmedHeadMs === 'number') ? a.trimmedHeadMs : 0,
        perf: (a && typeof a.perf === 'number') ? Math.round(a.perf * 100000) / 100000 : null,
        quality: a ? a.quality : 'check',
        qualityLabel: a ? (a.qualityLabel || PPG.QUALITY_LABEL[a.quality] || '') : '',
        status: ok ? 'ok' : 'failed',
        reason: reason,
        bpm: a ? a.bpm : null,
        rmssd: a ? a.rmssd : null,
        rmssdOk: !!(a && a.rmssdOk),
        beats: a ? a.beats : 0,
        validIntervals: a ? a.validIntervals : 0,
        torch: mode === 'camera' ? !!M.torchSupported : null
      },
      samples: samples.map(function (p) {
        return { t: Math.round(p.t * 10) / 10, r: Math.round(p.r * 100) / 100 };
      })
    };
  }

  function buildLogPayload() {
    if (!M.lastLog) return null;
    return {
      app: 'PulseNote',
      kind: 'measure-raw-log',
      version: '1.2.1',
      exportedAt: new Date().toISOString(),
      meta: M.lastLog.meta,
      samples: M.lastLog.samples
    };
  }

  function logFilename() {
    const d = new Date();
    const p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return 'pulsenote-log-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.json';
  }

  function saveLog() {
    const data = buildLogPayload();
    if (!data) { toast('저장할 측정 로그가 없어요'); return; }
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = logFilename();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('측정 로그를 JSON으로 저장했어요 · ' + data.samples.length + '개 샘플');
  }

  function copyLog() {
    const data = buildLogPayload();
    if (!data) { toast('복사할 측정 로그가 없어요'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(JSON.stringify(data)).then(function () {
        toast('측정 로그 JSON을 복사했어요 · ' + data.samples.length + '개 샘플');
      }).catch(function () {
        toast('클립보드 복사가 막혀 있어요 — 측정 로그 저장을 눌러 주세요');
      });
    } else {
      toast('클립보드 복사가 막혀 있어요 — 측정 로그 저장을 눌러 주세요');
    }
  }

  function finishCapture() {
    const mode = M.mode;
    const sec = M.seconds || measureSeconds();
    const totalMs = sec * 1000;
    const samples = M.samples.slice();
    stopTimers();
    stopStream();

    const a = PPG.analyze(samples, { windowMs: totalMs, endT: totalMs, final: true });
    M.analysis = a;
    const ok = !!(a.ok && a.quality !== 'unstable' && a.validIntervals >= 3 && a.bpm);
    M.lastLog = buildLastLog(mode, samples, a, sec, ok);

    if (ok) {
      M.result = {
        bpm: a.bpm,
        rmssd: a.rmssdOk ? a.rmssd : null,
        rmssdOk: !!a.rmssdOk,
        beats: a.beats,
        validIntervals: a.validIntervals,
        cv: a.cv,
        perf: typeof a.perf === 'number' ? a.perf : null,
        quality: a.quality,
        qualityLabel: a.qualityLabel || PPG.QUALITY_LABEL[a.quality],
        source: mode === 'demo' ? 'demo' : 'camera',
        at: Date.now(),
        duration: sec
      };
      M.phase = 'result';
      updateMeasurePanels();
      renderResult();
    } else {
      M.phase = 'idle';
      M.mode = null;
      M.result = null;
      updateMeasurePanels();
      renderFailurePanel(a);
    }
  }

  function cancelCapture(silent) {
    stopTimers();
    stopStream();
    M.phase = 'idle';
    M.mode = null;
    M.samples = [];
    M.result = null;
    M.analysis = null;
    if (!silent) {
      updateMeasurePanels();
      renderMeasureIdle();
    }
  }

  function renderResult() {
    const r = M.result;
    if (!r) return;
    updateMeasurePanels();
    const isDemo = r.source === 'demo';
    const hrvHtml = r.rmssdOk ? esc(r.rmssd) + '<small>ms</small>' : '—';
    const perfTxt = perfText(r.perf);
    const perfHtml = perfTxt ? '<div class="perf-line" id="result-perf">' + esc(perfTxt) + '</div>' : '';

    /* v1.1 내 평소 대비 — 같은 기기 기준선 대비 BPM/HRV 변화율 (보정 중이면 보정 N/3회) */
    const B = PulseCore.Baseline;
    const bctx = baselineContext();
    const bcmp = B.compareToBaseline({
      bpm: r.bpm, rmssd: r.rmssd, device: bctx.base.source, hrvMetric: B.HRV_DEFAULT_METRIC
    }, bctx.base, { recalibrationBaseline: B.recalibrationBaseline(S.records, bctx.base.source, { today: Store.todayStr() }) });
    let baselineHtml;
    if (bcmp.ready) {
      baselineHtml = '<div class="result-baseline" id="result-baseline-compare">' +
        '<div class="rb-head"><span class="eyebrow">내 평소 대비 · ' + esc(bcmp.sourceLabel) + '</span>' +
          '<span class="base-badge bb-' + bcmp.status + '">' + esc(bcmp.label) + '</span></div>' +
        '<div class="rb-main">BPM ' + esc(signedPct(bcmp.deltaPct)) + ' · HRV(' + esc(bcmp.hrvMetric) + ') ' + esc(signedPct(bcmp.hrvDeltaPct)) + '</div>' +
        '<div class="tiny rb-sub">같은 기기 최근 ' + bctx.base.windowDays + '일 평균(' + Math.round(bctx.base.bpm.mean) + ' BPM · ' +
          (bctx.base.hrv.mean != null ? Math.round(bctx.base.hrv.mean) + ' ms' : '—') + ') 대비 · 표본 ' + bctx.base.n + '회</div>' +
      '</div>';
    } else {
      baselineHtml = '<div class="result-baseline calibrating" id="result-baseline-compare">' +
        '<div class="rb-head"><span class="eyebrow">내 평소 대비 · ' + esc(bcmp.sourceLabel) + '</span>' +
          '<span class="base-badge bb-calibrating">보정 ' + esc(bcmp.progress) + '회</span></div>' +
        '<div class="rb-main">기준선 보정 중 ' + esc(bcmp.progress) + '회</div>' +
        '<div class="tiny rb-sub">같은 기기로 ' + bcmp.remaining + '회 더 재면 평소 대비 BPM/HRV(%)가 보여요.</div>' +
      '</div>';
    }
    $('#m-result').innerHTML =
      '<div class="result-head">' +
        '<div>' +
          '<div class="eyebrow">측정 완료 · ' + esc(r.duration || 30) + '초</div>' +
          '<h2 class="result-title">오늘의 심박 · HRV</h2>' +
        '</div>' +
        '<span class="chip ' + (isDemo ? 'chip-demo' : 'chip-cam') + '">' + (isDemo ? '데모 측정 · 실제 카메라 아님' : '카메라 측정 · 실측') + '</span>' +
      '</div>' +
      '<div class="card result-card">' +
        '<div class="result-grid">' +
          '<div class="result-item"><div class="r-label">심박</div><div class="r-val">' + esc(r.bpm) + '<small>BPM</small></div></div>' +
          '<div class="result-item"><div class="r-label">HRV <span class="tiny">간이 RMSSD 추정</span></div><div class="r-val">' + hrvHtml + '</div></div>' +
        '</div>' +
        '<div class="result-meta">' +
          '<span>감지한 맥박 <b>' + esc(r.beats) + '회</b></span>' +
          '<span>유효 간격 <b>' + esc(r.validIntervals) + '개</b></span>' +
          '<span>신호 품질 <b>' + esc(r.qualityLabel) + '</b></span>' +
        '</div>' +
        perfHtml +
      '</div>' +
      baselineHtml +
      (isDemo
        ? '<div class="callout callout-demo">이 결과는 카메라로 잰 값이 아니라 내장 <b>데모 파형</b>으로 계산한 체험용 값이에요. 저장하면 기록에 <b>데모 측정</b>으로 표시돼요.</div>'
        : '<div class="callout callout-cam">후면 카메라 적색 채널의 맥파로 계산한 실측 값이에요. 손가락을 댄 각도·힘에 따라 오차가 있을 수 있어요.</div>') +
      '<p class="tiny result-note">같은 자세로 매일 비슷한 시간에 재면 기준선과의 변화가 더 잘 보여요. 참고용 추정치예요.' +
        (r.duration === 60 ? ' 60초 (HRV 권장) 모드 — HRV(간이 RMSSD 추정)를 60초 구간으로 계산했어요.' : '') + '</p>' +
      '<div class="log-row result-log" id="result-log-row">' +
        '<button type="button" class="btn btn-ghost log-btn" data-action="save-log" id="btn-save-log">⬇ 측정 로그 저장 (JSON)</button>' +
        '<button type="button" class="btn btn-ghost log-btn log-copy" data-action="copy-log" id="btn-copy-log">복사</button>' +
      '</div>' +
      '<p class="tiny log-note">최근 측정의 {t, r} 원시 샘플과 메타(기기명 · 목표 fps/초 · perf · 상태 · 사유 · 선두 트림 프레임)를 이 기기에서만 JSON으로 만들어요. 서버 전송 없음.</p>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="save-result" id="btn-save-result">오늘 기록에 저장</button>' +
      '<button type="button" class="btn btn-ghost btn-lg" data-action="measure-again">다시 측정</button>';
  }

  function saveResult() {
    const r = M.result;
    if (!r) return;
    const now = Date.now();
    const rec = {
      id: 'r-' + now,
      date: Store.todayStr(),
      ts: now,
      bpm: r.bpm,
      rmssd: r.rmssd,
      rmssdOk: r.rmssdOk,
      sleep: S.today.sleep,
      tags: S.today.tags.slice(),
      memo: S.today.memo || '',
      source: r.source,
      device: PulseCore.Baseline.normalizeSource(S.settings.deviceSource),
      hrvMetric: PulseCore.Baseline.HRV_DEFAULT_METRIC,
      durationSec: r.duration || 30,
      ok: true,
      isSample: false,
      beats: r.beats,
      quality: r.qualityLabel,
      score: 0
    };
    Store.addRecord(S, rec); /* also replaces today's sample record and recomputes scores */
    persist();
    M.phase = 'idle';
    M.mode = null;
    M.result = null;
    M.samples = [];
    UI.homeAnimated = false;
    UI.tab = 'home';
    render();
    window.scrollTo(0, 0);
    toast(rec.source === 'demo' ? '데모 측정을 오늘 기록에 저장했어요' : '오늘 기록에 저장했어요');
  }

  /* =========================================================
   * TRENDS
   * ========================================================= */
  function renderTrends() {
    const el = $('#view-trends');
    const today = Store.todayStr();
    const period = UI.period;
    const days = Store.rangeDates(today, period);
    const byDay = Store.dailyLatest(S.records);
    const pts = [];
    days.forEach(function (d) { if (byDay[d]) pts.push(byDay[d]); });

    const seg = '<div class="seg seg-2 period-seg" role="tablist" aria-label="기간">' +
      '<button type="button" role="tab" class="seg-btn' + (period === 7 ? ' active' : '') + '" aria-selected="' + (period === 7) + '" data-action="period" data-period="7">7일</button>' +
      '<button type="button" role="tab" class="seg-btn' + (period === 30 ? ' active' : '') + '" aria-selected="' + (period === 30) + '" data-action="period" data-period="30">30일</button>' +
      '</div>';

    let html = '<div class="view-head"><h1>추세</h1><p class="view-sub">최근 ' + period + '일의 컨디션 점수 · 심박 · HRV 흐름</p></div>' + seg;

    if (!pts.length) {
      html += '<div class="card empty-card">' +
        '<div class="empty-ico" aria-hidden="true">📈</div>' +
        '<div class="empty-title">최근 ' + period + '일 기록이 없어요</div>' +
        '<div class="tiny">30초 체크로 첫 기록을 남기거나, 설정에서 샘플 데이터를 다시 불러와 보세요.</div>' +
        '</div>';
      el.innerHTML = html;
      return;
    }

    const scores = pts.map(function (r) { return r.score; });
    const avgScore = Math.round(Store.mean(scores));
    const avgBpm = Math.round(Store.mean(pts.map(function (r) { return r.bpm; })));
    const hrvPts = pts.filter(function (r) { return r.rmssd; });
    const avgHrv = hrvPts.length ? Math.round(Store.mean(hrvPts.map(function (r) { return r.rmssd; }))) : null;
    const stAvg = Engine.statusFor(avgScore);
    const sampleDays = pts.filter(function (r) { return r.isSample; }).length;

    /* summary card */
    html += '<section class="card summary-card">' +
      '<div class="sum-item"><div class="sum-label">평균 점수</div><div class="sum-val band-' + stAvg.id + '">' + esc(avgScore) + '<small>점</small></div><div class="tiny">' + esc(stAvg.label) + '</div></div>' +
      '<div class="sum-sep"></div>' +
      '<div class="sum-item"><div class="sum-label">평균 심박</div><div class="sum-val">' + esc(avgBpm) + '<small>BPM</small></div><div class="tiny">기록 ' + pts.length + '일</div></div>' +
      '<div class="sum-sep"></div>' +
      '<div class="sum-item"><div class="sum-label">평균 HRV</div><div class="sum-val">' + (avgHrv == null ? '—' : esc(avgHrv) + '<small>ms</small>') + '</div><div class="tiny">RMSSD 추정</div></div>' +
      '</section>';
    if (sampleDays) {
      html += '<div class="sample-note"><span class="chip chip-sample">샘플 데이터</span> 이 기간 ' + pts.length + '일 중 ' + sampleDays + '일이 체험용 샘플 데이터예요.</div>';
    }

    /* charts */
    const scoreMin = Math.min.apply(null, scores);
    const scoreDom = [Math.max(0, Math.floor((scoreMin - 10) / 10) * 10), 100];
    const scoreSvg = Charts.lineChart({
      id: 'cScore', height: 172, color: '#5FE3C0', domain: scoreDom, unit: '점', aria: '컨디션 점수 추이',
      points: pts.map(function (r) { return { label: Store.fmtMonthDay(r.date), value: r.score }; })
    });
    const bpmSvg = Charts.lineChart({
      id: 'cBpm', height: 126, color: '#8FA8FF', step: 2, unit: '', aria: '심박 추이',
      points: pts.map(function (r) { return { label: Store.fmtMonthDay(r.date), value: r.bpm }; })
    });
    const hrvSvg = hrvPts.length ? Charts.lineChart({
      id: 'cHrv', height: 126, color: '#FFC266', step: 10, unit: '', aria: 'HRV 추이',
      points: hrvPts.map(function (r) { return { label: Store.fmtMonthDay(r.date), value: r.rmssd }; })
    }) : '<div class="chart-empty tiny">HRV 기록이 아직 없어요</div>';

    html += '<section class="card chart-card">' +
      '<div class="card-head"><h2>컨디션 점수</h2><span class="tiny">0–100 · 개인 기준선 대비</span></div>' +
      scoreSvg + '</section>' +
      '<section class="card chart-card">' +
      '<div class="card-head"><h2>심박 · HRV</h2><span class="tiny">BPM / RMSSD(ms) 추정</span></div>' +
      '<div class="sub-chart-label"><i style="background:#8FA8FF"></i>심박 (BPM)</div>' + bpmSvg +
      '<div class="sub-chart-label"><i style="background:#FFC266"></i>HRV · RMSSD 추정 (ms)</div>' + hrvSvg +
      '</section>';

    /* tag comparison */
    const overall = Store.mean(scores);
    const stats = Engine.TAGS.map(function (t) {
      const w = pts.filter(function (r) { return (r.tags || []).indexOf(t.id) !== -1; });
      const wo = pts.filter(function (r) { return (r.tags || []).indexOf(t.id) === -1; });
      return {
        tag: t, n: w.length,
        avg: w.length ? Store.mean(w.map(function (r) { return r.score; })) : null,
        other: wo.length ? Store.mean(wo.map(function (r) { return r.score; })) : null
      };
    });

    let bars = '';
    stats.forEach(function (s) {
      if (!s.n) {
        bars += '<div class="tagbar muted">' +
          '<div class="tb-top"><span class="tb-name"><span class="tb-emoji" aria-hidden="true">' + s.tag.emoji + '</span>' + esc(s.tag.label) + '</span><span class="tb-val">기록 없음</span></div>' +
          '<div class="tb-track"><div class="tb-fill ' + s.tag.cls + '" style="width:0%"></div></div>' +
          '</div>';
        return;
      }
      const avg = Math.round(s.avg);
      const diff = s.other != null ? Math.round(s.avg - s.other) : null;
      bars += '<div class="tagbar">' +
        '<div class="tb-top"><span class="tb-name"><span class="tb-emoji" aria-hidden="true">' + s.tag.emoji + '</span>' + esc(s.tag.label) + '</span>' +
        '<span class="tb-val"><b>' + esc(avg) + '점</b> · ' + s.n + '일</span></div>' +
        '<div class="tb-track"><div class="tb-fill ' + s.tag.cls + '" style="width:' + avg + '%"></div>' +
          '<div class="tb-avg-mark" style="left:' + Math.round(overall) + '%" title="전체 평균"></div></div>' +
        '<div class="tb-delta tiny">' + (diff == null ? '비교할 다른 날 기록이 없어요' : '태그 없는 날(' + Math.round(s.other) + '점) 대비 <b class="' + (diff > 0 ? 'pos' : diff < 0 ? 'neg' : '') + '">' + esc(signed(diff, '점')) + '</b>') + '</div>' +
        '</div>';
    });

    const cands = stats.filter(function (s) { return s.n >= 1 && s.other != null; })
      .map(function (s) { return { s: s, diff: s.avg - s.other }; });
    let summary = '태그에 따른 뚜렷한 차이는 아직 없어요 — 기록이 쌓이면 패턴이 더 잘 보여요.';
    if (cands.length) {
      const best = cands.slice().sort(function (a, b) { return b.diff - a.diff; })[0];
      const worst = cands.slice().sort(function (a, b) { return a.diff - b.diff; })[0];
      const parts = [];
      if (best.diff >= 3) {
        parts.push(TAG_PHRASE[best.s.tag.id] + '은 평균 ' + Math.round(best.s.avg) + '점으로, 없는 날(' + Math.round(best.s.other) + '점)보다 ' + signed(Math.round(best.diff), '점') + ' 높았어요.');
      }
      if (worst.diff <= -3 && worst.s !== best.s) {
        parts.push(TAG_PHRASE[worst.s.tag.id] + '은 평균 ' + Math.round(worst.s.avg) + '점으로 가장 낮았어요.');
      }
      if (parts.length) summary = parts.join(' ');
    }

    html += '<section class="card pattern-card">' +
      '<div class="card-head"><h2>태그별 평균 컨디션</h2><span class="tiny">최근 ' + period + '일</span></div>' +
      '<div class="tagbars">' + bars + '</div>' +
      '<div class="pattern-line"><span class="pattern-ico" aria-hidden="true">✦</span><span class="pattern-text" id="pattern-text">' + esc(summary) + '</span></div>' +
      '<div class="tiny pattern-foot">표시된 차이는 생활습관 기록과 컨디션 점수의 단순 비교예요.</div>' +
      '</section>';

    /* records list */
    const recs = S.records.filter(function (r) { return r.date >= days[0] && r.date <= today; })
      .sort(function (a, b) { return b.ts - a.ts; });
    let items = '';
    recs.forEach(function (r) {
      const srcChip = r.isSample ? '<span class="chip chip-sample">샘플 데이터</span>'
        : r.source === 'demo' ? '<span class="chip chip-demo">데모 측정</span>'
        : '<span class="chip chip-cam">카메라 측정</span>';
      const rst = Engine.statusFor(r.score);
      const tagChips = (r.tags || []).map(function (id) {
        const t = Engine.TAG_BY_ID[id];
        return t ? '<span class="mini-tag ' + t.cls + '">' + t.emoji + ' ' + esc(t.label) + '</span>' : '';
      }).join('');
      const confirming = UI.pendingDeleteId === r.id;
      const actions = confirming
        ? '<button type="button" class="mini-btn danger" data-action="rec-del-confirm" data-id="' + esc(r.id) + '">삭제 확인</button>' +
          '<button type="button" class="mini-btn" data-action="rec-del-cancel">취소</button>'
        : '<button type="button" class="mini-btn ghost" data-action="rec-del" data-id="' + esc(r.id) + '" aria-label="' + esc(Store.fmtMonthDay(r.date)) + ' 기록 삭제">삭제</button>';
      items += '<li class="rec-item' + (confirming ? ' confirming' : '') + '" data-id="' + esc(r.id) + '">' +
        '<div class="rec-top">' +
          '<div class="rec-date">' + esc(Store.fmtMonthDay(r.date)) + ' (' + esc(Store.weekdayKo(r.date)) + ') · ' + esc(Store.fmtTime(r.ts)) + ' ' + srcChip + '</div>' +
          '<div class="rec-actions">' + actions + '</div>' +
        '</div>' +
        '<div class="rec-mid">' +
          '<span class="rec-score band-' + rst.id + '">' + esc(r.score) + '<small>점</small></span>' +
          '<span class="rec-status">' + esc(rst.label) + '</span>' +
          '<span class="rec-nums">심박 ' + esc(r.bpm) + ' · HRV ' + (r.rmssd ? esc(r.rmssd) + 'ms' : '—') + ' · 수면 ' + esc(Engine.sleepLabel(r.sleep)) + '</span>' +
        '</div>' +
        ((tagChips || r.memo) ? '<div class="rec-foot">' + tagChips + (r.memo ? '<span class="rec-memo">“' + esc(r.memo) + '”</span>' : '') + '</div>' : '') +
        '</li>';
    });

    html += '<section class="card records-card">' +
      '<div class="card-head"><h2>기록 목록</h2><span class="tiny">' + recs.length + '건 · 개별 삭제 가능</span></div>' +
      (recs.length ? '<ul class="rec-list" id="rec-list">' + items + '</ul>' : '<div class="tiny">이 기간에는 기록이 없어요.</div>') +
      '</section>';

    el.innerHTML = html;
  }

  function confirmDelete(id) {
    const rec = Store.recordById(S, id);
    if (!rec) return;
    Store.deleteRecord(S, id);
    UI.pendingDeleteId = null;
    persist();
    renderTrends();
    toast('기록을 삭제했어요');
  }

  /* =========================================================
   * SETTINGS
   * ========================================================= */
  function renderSettings() {
    const el = $('#view-settings');
    const st = S.settings;
    const count = S.records.length;

    const watchRow = function (name, desc) {
      return '<div class="watch-row">' +
        '<div class="watch-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><rect x="7" y="6" width="10" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9 6V3.5h6V6M9 18v2.5h6V18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></div>' +
        '<div class="watch-info"><div class="watch-name">' + esc(name) + '</div><div class="tiny">' + desc + '</div>' +
        '<div class="tiny watch-when">본편 앱 전환 시 연결 예정</div></div>' +
        '<span class="chip chip-soon">준비 중</span>' +
        '</div>';
    };

    el.innerHTML =
      '<div class="view-head"><h1>설정 · 확장 로드맵</h1><p class="view-sub">알림, 워치 연동 준비, 데이터 관리, 비의료 고지</p></div>' +

      '<section class="card set-card">' +
        '<div class="set-row">' +
          '<div class="set-info"><div class="set-title">아침 체크 알림</div><div class="tiny">매일 아침 정한 시간에 오늘의 체크를 알려줘요.</div></div>' +
          '<button type="button" class="switch' + (st.reminderOn ? ' on' : '') + '" data-action="toggle-reminder" role="switch" aria-checked="' + st.reminderOn + '" aria-label="아침 체크 알림"><span></span></button>' +
        '</div>' +
        '<div class="set-row sub">' +
          '<label class="set-info" for="reminder-time"><div class="set-title">알림 시간</div><div class="tiny">웹 프로토타입에서는 시간이 저장만 되고, 실제 알림 발송은 본편 앱에서 지원해요.</div></label>' +
          '<input class="time-input" type="time" id="reminder-time" value="' + esc(st.reminderTime) + '"' + (st.reminderOn ? '' : ' disabled') + '>' +
        '</div>' +
        '<div class="saved-hint tiny" id="reminder-status">저장됨 · 매일 ' + esc(st.reminderTime) + (st.reminderOn ? '' : ' (알림 꺼짐)') + '</div>' +
      '</section>' +

      '<section class="card set-card" id="device-card">' +
        '<div class="card-head"><h2>기준 기기</h2><span class="tiny">기기별 개인 기준선</span></div>' +
        '<div class="device-list" role="group" aria-label="기준 기기 선택">' +
          PulseCore.Baseline.DEVICE_SOURCES.map(function (d) {
            const on = PulseCore.Baseline.normalizeSource(st.deviceSource) === d.id;
            return '<button type="button" class="device-btn' + (on ? ' active' : '') + '" data-action="set-device" data-device="' + esc(d.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
              '<span class="device-name">' + esc(d.label) + '</span>' +
              '<span class="device-check" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
              '</button>';
          }).join('') +
        '</div>' +
        '<p class="tiny set-foot">기기마다 절대값이 달라도 같은 기기 내 변화율(%)로 일관되게 추적해요.</p>' +
        '<p class="tiny set-note">' + esc(PulseCore.Baseline.HRV_METRIC_NOTE) + '</p>' +
      '</section>' +

      '<section class="card set-card">' +
        '<div class="card-head"><h2>워치 연동</h2><span class="chip chip-soon">준비 중</span></div>' +
        watchRow('Android · Health Connect', '갤럭시워치 등에서 심박 · HRV · 수면을 자동으로 받아와요.') +
        watchRow('Apple · HealthKit', '애플워치 · iPhone 건강 데이터를 자동으로 받아와요.') +
        '<p class="tiny set-foot">현재는 웹 프로토타입 단계라 브라우저만으로는 백그라운드 자동 동기화가 안 돼요. 2단계 네이티브 앱 전환 시 $0인 기본 API로 연결할 예정이에요.</p>' +
      '</section>' +

      '<section class="card set-card">' +
        '<div class="card-head"><h2>확장 모드 미리보기</h2><span class="chip chip-soon">준비 중</span></div>' +
        '<div class="road-item"><div class="road-badge">2안</div><div class="road-info"><div class="watch-name">운동인 모드</div><div class="tiny">경기 · 운동 전후 컨디션 비교와 회복 타이머</div></div><span class="chip chip-soon">준비 중</span></div>' +
        '<div class="road-item"><div class="road-badge">3안</div><div class="road-info"><div class="watch-name">가족 안심 보드</div><div class="tiny">매일 1회 컨디션 요약만 가족 1~3명에게 공유</div></div><span class="chip chip-soon">준비 중</span></div>' +
      '</section>' +

      '<section class="card set-card">' +
        '<div class="card-head"><h2>데이터</h2><span class="tiny">이 기기에만 저장 · ' + count + '건</span></div>' +
        '<div class="data-btns">' +
          '<button type="button" class="btn btn-secondary" data-action="export-json" id="btn-export">JSON 내보내기</button>' +
          '<button type="button" class="btn btn-secondary" data-action="restore-samples" id="btn-restore">샘플 데이터 다시 불러오기</button>' +
        '</div>' +
        (UI.resetConfirm
          ? '<div class="confirm-box"><div class="confirm-text">정말 모든 기록과 설정을 지울까요? 되돌릴 수 없어요.</div>' +
            '<div class="confirm-actions"><button type="button" class="btn btn-ghost" data-action="reset-cancel">취소</button>' +
            '<button type="button" class="btn btn-danger" data-action="reset-confirm" id="btn-reset-confirm">전체 초기화</button></div></div>'
          : '<button type="button" class="btn btn-danger-ghost" data-action="reset-all" id="btn-reset">전체 초기화</button>') +
      '</section>' +

      '<section class="notice-card">' +
        '<div class="notice-title"><span aria-hidden="true">ⓘ</span> 비의료 웰니스 고지</div>' +
        '<p class="notice-main">본 앱은 비의료 건강관리(웰니스) 참고용이며, 질병의 진단·치료·예방을 목적으로 하지 않습니다.</p>' +
        '<p class="tiny">심박 · HRV(간이 RMSSD 추정) 수치는 카메라 맥파를 바탕으로 한 참고용 추정치예요. 같은 자세로 같은 시간에 반복 측정해 추세로 봐 주세요. 2026년 식약처 「의료기기와 개인용 건강관리제품(웰니스) 판단기준」(지침서-0091-03, 2026-02-12 개정)의 비의료 웰니스 범위(맥박 · 수면 등 모니터링과 생활습관 가이드) 안에서 설계했어요.</p>' +
        '<p class="tiny">모든 기록은 이 기기의 브라우저(localStorage)에만 저장되며 외부로 전송되지 않아요. 영상은 저장하지도, 전송하지도 않아요.</p>' +
      '</section>' +
      '<div class="about tiny">PulseNote v1.2.1 프로토타입 · 실측 보정(최종 품질·선두 워밍업 트림·토스트) · 측정 가이드 · {t, r} 로그 · 60초 모드 · 14일 기준선 온보딩 · 2026-12-31 · 오프라인 지원 PWA</div>';
  }

  function setDeviceSource(id) {
    const B = PulseCore.Baseline;
    const src = B.normalizeSource(id);
    if (B.normalizeSource(S.settings.deviceSource) === src) return;
    S.settings.deviceSource = src;
    S.settings.deviceChangedAt = Store.todayStr();
    persist();
    renderSettings();
    const ctx = baselineContext();
    toast('기준 기기를 ' + ctx.base.sourceLabel + '로 바꿨어요' +
      (ctx.base.state === 'ready' ? ' · 기존 기록으로 기준선 준비 완료' : ' · 새 기기 기준으로 자동 재보정(' + ctx.base.minSamples + '회)'));
  }

  function toggleReminder() {
    S.settings.reminderOn = !S.settings.reminderOn;
    persist();
    renderSettings();
    toast(S.settings.reminderOn ? '아침 체크 알림을 켰어요' : '아침 체크 알림을 껐어요');
  }

  function exportJSON() {
    const data = Store.buildExport(S);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pulsenote-backup-' + Store.todayStr().replace(/-/g, '') + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('JSON 파일로 내보냈어요');
  }

  function doRestoreSamples() {
    const n = Store.restoreSamples(S);
    persist();
    render();
    toast(n ? '샘플 데이터 ' + n + '일치를 다시 불러왔어요' : '이미 모든 날짜에 기록이 있어요');
  }

  function doResetAll() {
    stopTimers();
    stopStream();
    M.phase = 'idle';
    M.result = null;
    M.samples = [];
    S = Store.resetAll();
    persist();
    UI.resetConfirm = false;
    UI.homeAnimated = false;
    UI.pendingDeleteId = null;
    UI.period = 7;
    render();
    toast('모든 기록과 설정을 초기화했어요');
  }

  /* =========================================================
   * Toast
   * ========================================================= */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* =========================================================
   * Events (delegated)
   * ========================================================= */
  document.addEventListener('click', function (ev) {
    const t = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!t) {
      if (ev.target && ev.target.id === 'sheet') closeSheet();
      return;
    }
    const action = t.dataset.action;
    switch (action) {
      case 'tab': setTab(t.dataset.tab); break;
      case 'go-measure': setTab('measure'); break;
      case 'toggle-tag': toggleTag(t.dataset.tag); break;
      case 'open-memo': openMemoSheet(); break;
      case 'close-sheet': closeSheet(); break;
      case 'draft-sleep':
        if (UI.sheetDraft) { UI.sheetDraft.sleep = t.dataset.sleep; updateSheetUI(); }
        break;
      case 'save-sheet': saveSheet(); break;
      case 'start-camera': startCamera(); break;
      case 'start-demo': startDemo(); break;
      case 'measure-seconds': setMeasureSeconds(t.dataset.seconds); break;
      case 'retry-capture': retryCapture(); break;
      case 'save-log': saveLog(); break;
      case 'copy-log': copyLog(); break;
      case 'demo-speed': setDemoSpeed(Number(t.dataset.speed)); break;
      case 'cancel-capture': cancelCapture(); break;
      case 'save-result': saveResult(); break;
      case 'measure-again':
        M.phase = 'idle'; M.result = null; M.mode = null;
        updateMeasurePanels();
        renderMeasureIdle();
        break;
      case 'period': UI.period = Number(t.dataset.period) === 30 ? 30 : 7; renderTrends(); break;
      case 'rec-del': UI.pendingDeleteId = t.dataset.id; renderTrends(); break;
      case 'rec-del-cancel': UI.pendingDeleteId = null; renderTrends(); break;
      case 'rec-del-confirm': confirmDelete(t.dataset.id); break;
      case 'toggle-reminder': toggleReminder(); break;
      case 'set-device': setDeviceSource(t.dataset.device); break;
      case 'export-json': exportJSON(); break;
      case 'restore-samples': doRestoreSamples(); break;
      case 'reset-all': UI.resetConfirm = true; renderSettings(); break;
      case 'reset-cancel': UI.resetConfirm = false; renderSettings(); break;
      case 'reset-confirm': doResetAll(); break;
      default: break;
    }
  });

  document.addEventListener('change', function (ev) {
    const t = ev.target;
    if (t && t.id === 'reminder-time') {
      const v = /^\d{2}:\d{2}$/.test(t.value) ? t.value : '08:00';
      S.settings.reminderTime = v;
      persist();
      toast('알림 시간을 ' + v + '로 저장했어요');
      const st = $('#reminder-status');
      if (st) st.textContent = '저장됨 · 매일 ' + v + (S.settings.reminderOn ? '' : ' (알림 꺼짐)');
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  });

  window.addEventListener('resize', function () {
    if (M.phase === 'running' && M.analysis) drawWave(M.analysis.filtered);
  });

  /* =========================================================
   * Service worker (offline PWA shell)
   * ========================================================= */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* file:// or unsupported — app still works */ });
    });
  }

  /* =========================================================
   * Boot
   * ========================================================= */
  render();
})();
