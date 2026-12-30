/*
 * PulseNote — Core Engine (PURE LOGIC: no DOM, no localStorage, no network, no timers)
 * ============================================================================
 * B2C 앱과 B2B(생보사/기업) 버전이 그대로 공유하는 코어(약 70~80% 재사용 목적):
 *   1) PPG 신호처리  : 리샘플 → DC 제거 → 0.7–3.5 Hz 대역통과 → 피크 검출 → BPM / 간이 RMSSD
 *   2) 개인 기준선    : 7일 기준선(일별 최신 기록 평균), 기록별 컨디션 점수 재계산
 *   3) 점수·행동 규칙 : 컨디션 점수(0~100) + 상태 배지 + 오늘의 1줄 행동 규칙 엔진
 *   4) 데모 파형 생성 : 실제 카메라 없이 같은 파이프라인을 검증하는 결정적 합성 파형
 * 화면(index.html/css/app.js), 저장(store.js), 차트(charts.js)는 이 파일을 소비하는 UI/저장 계층이며
 * 이 코어는 브라우저·Node 어디서든 단독으로 실행할 수 있습니다.
 *
 *   PulseCore.PPG      { analyze, generateDemo, filtfilt, resample, median, QUALITY_LABEL }
 *   PulseCore.Engine   { TAGS, TAG_BY_ID, SLEEP_OPTS, SLEEP_BY_ID, FALLBACK_BASELINE,
 *                        sleepLabel, statusFor, computeScore, actionFor }
 *   PulseCore.Baseline { dailyLatest, baselineFromRecords, recomputeScores }
 *   PulseCore.date     { addDays, parseDate, dateStr }
 *
 * 모든 수치는 비의료 웰니스 참고용 추정치입니다(필수 고지 문구는 설정 화면과 README 참조).
 */
(function (root) {
  'use strict';

  /* ======================================================================
   * 0. 공용 유틸
   * ==================================================================== */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function mean(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i]; return arr.length ? s / arr.length : 0; }
  function median(arr) {
    if (!arr.length) return 0;
    const s = arr.slice().sort(function (a, b) { return a - b; });
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rng) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /* 날짜 문자열(YYYY-MM-DD) 산술 — 시간대와 무관하게 UTC 달력으로만 계산 */
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function parseDate(s) { const p = String(s).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function dateStr(d) { return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function addDays(s, n) { const d = parseDate(s); d.setUTCDate(d.getUTCDate() + n); return dateStr(d); }

  /* ======================================================================
   * 1. PPG 신호처리 (손가락 카메라 적색 채널 / 데모 파형 공용)
   *    입력: [{ t(ms), r, g, b }] 오름차순
   *    출력: { ok, bpm, rmssd, rmssdOk, beats, validIntervals, cv, acDc, dc,
   *            quality, qualityLabel, filtered, fs, rms, reason }
   * ==================================================================== */
  function lpCoeffs(fs, fc, q) {
    const w0 = 2 * Math.PI * fc / fs, c = Math.cos(w0), alpha = Math.sin(w0) / (2 * q), a0 = 1 + alpha;
    return [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0];
  }
  function hpCoeffs(fs, fc, q) {
    const w0 = 2 * Math.PI * fc / fs, c = Math.cos(w0), alpha = Math.sin(w0) / (2 * q), a0 = 1 + alpha;
    return [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - alpha) / a0];
  }
  function biquad(x, k) {
    const y = new Float64Array(x.length);
    if (!x.length) return y;
    let x1 = x[0], x2 = x[0], y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = k[0] * x[i] + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2;
      y[i] = v;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    }
    return y;
  }

  /* 0.7–3.5 Hz 제로위상(정·역방향) 대역통과 — 피크 시각 위상 왜곡 제거 */
  function filtfilt(x, fs, hpHz, lpHz) {
    const hp = hpCoeffs(fs, hpHz, 0.7071);
    const lp = lpCoeffs(fs, lpHz, 0.7071);
    function pass(v) { return biquad(biquad(v, hp), lp); }
    function rev(v) {
      const r = new Float64Array(v.length);
      for (let i = 0; i < v.length; i++) r[i] = v[v.length - 1 - i];
      return r;
    }
    return rev(pass(rev(pass(x))));
  }

  /* 적색 채널을 30Hz 균일 격자로 선형 보간 리샘플 */
  function resample(samples, startT, endT, fs) {
    const n = Math.max(0, Math.floor((endT - startT) / 1000 * fs) + 1);
    const out = new Float64Array(n);
    let j = 0;
    const last = samples.length - 1;
    for (let i = 0; i < n; i++) {
      const t = startT + (i * 1000) / fs;
      while (j < last - 1 && samples[j + 1].t < t) j++;
      while (j > 0 && samples[j].t > t) j--;
      const a = samples[j], b = samples[Math.min(j + 1, last)];
      const dt = b.t - a.t;
      const f = dt > 0 ? clamp((t - a.t) / dt, 0, 1) : 0;
      out[i] = a.r + (b.r - a.r) * f;
    }
    return out;
  }

  const QUALITY_LABEL = { check: '손가락 위치 확인', measuring: '측정 중', stable: '안정' };

  function analyze(samples, opts) {
    opts = opts || {};
    const fs = opts.fs || 30;
    const windowMs = opts.windowMs || 14000;
    const res = {
      ok: false, bpm: null, rmssd: null, rmssdOk: false, beats: 0, validIntervals: 0,
      cv: null, acDc: 0, dc: 0, quality: 'check', qualityLabel: QUALITY_LABEL.check,
      filtered: null, fs: fs, rms: 0, reason: ''
    };
    if (!samples || samples.length < 20) { res.reason = 'few_samples'; return res; }
    const t0 = samples[0].t;
    let t1 = samples[samples.length - 1].t;
    if (opts.endT != null) t1 = Math.min(t1, opts.endT);
    const span = (t1 - t0) / 1000;
    if (span < 5) { res.reason = 'short'; return res; }

    const startT = Math.max(t0, t1 - windowMs);
    const x = resample(samples, startT, t1, fs);
    const n = x.length;
    if (n < fs * 5) { res.reason = 'short'; return res; }

    let sum = 0;
    for (let i = 0; i < n; i++) sum += x[i];
    const dc = sum / n;
    res.dc = dc;
    const ac = new Float64Array(n);
    let acSq = 0;
    for (let i = 0; i < n; i++) { ac[i] = x[i] - dc; acSq += ac[i] * ac[i]; }
    const acRms = Math.sqrt(acSq / n);
    res.acDc = dc > 0 ? acRms / dc : 0;
    if (dc < 12) { res.reason = 'too_dark'; return res; }

    const f = filtfilt(ac, fs, 0.7, 3.5);
    let fSq = 0;
    for (let i = 0; i < n; i++) fSq += f[i] * f[i];
    const rms = Math.sqrt(fSq / n);
    res.rms = rms;
    res.filtered = f;
    if (rms < 1e-6) { res.reason = 'flat'; return res; }

    /* 피크 검출: 적응 임계값 + 불응기 0.30초 + 포물선 보간으로 피크 시각 정밀화 */
    const edge = Math.max(1, Math.floor(0.35 * fs));
    const thr = 0.32 * rms;
    const peaks = [];
    for (let i = edge; i < n - edge; i++) {
      if (f[i] > thr && f[i] >= f[i - 1] && f[i] > f[i + 1]) {
        const denom = f[i - 1] - 2 * f[i] + f[i + 1];
        let delta = denom !== 0 ? 0.5 * (f[i - 1] - f[i + 1]) / denom : 0;
        delta = clamp(delta, -0.5, 0.5);
        const tp = (i + delta) / fs;
        const amp = f[i];
        const prev = peaks[peaks.length - 1];
        if (prev && (tp - prev.t) < 0.30) {
          if (amp > prev.amp) { prev.t = tp; prev.amp = amp; }
        } else {
          peaks.push({ t: tp, amp: amp });
        }
      }
    }
    res.beats = peaks.length;

    /* RR 간격 검증: 0.30–1.60초, 중앙값 ±25% 이내만 유효 */
    const rr = [];
    for (let i = 1; i < peaks.length; i++) {
      const d = peaks[i].t - peaks[i - 1].t;
      rr.push({ d: d, ok: d >= 0.30 && d <= 1.60 });
    }
    const validAll = rr.filter(function (r) { return r.ok; }).map(function (r) { return r.d; });

    if (validAll.length >= 3) {
      const med = median(validAll);
      for (let i = 0; i < rr.length; i++) {
        if (rr[i].ok && Math.abs(rr[i].d - med) / med > 0.25) rr[i].ok = false;
      }
      const good = rr.filter(function (r) { return r.ok; }).map(function (r) { return r.d; });
      res.validIntervals = good.length;
      if (good.length >= 3) {
        const med2 = median(good);
        res.bpm = Math.round(60 / med2);
        res.ok = true;
        let sq = 0, cnt = 0;
        for (let i = 1; i < rr.length; i++) {
          if (rr[i].ok && rr[i - 1].ok) {
            const diff = rr[i].d - rr[i - 1].d;
            sq += diff * diff;
            cnt++;
          }
        }
        if (cnt >= 3) {
          res.rmssd = Math.round(Math.sqrt(sq / cnt) * 1000);
          res.rmssdOk = true;
        }
        const m = mean(good);
        let vars = 0;
        for (let i = 0; i < good.length; i++) vars += (good[i] - m) * (good[i] - m);
        res.cv = Math.sqrt(vars / good.length) / m;
      }
    }

    if (res.validIntervals >= 6 && res.cv != null && res.cv < 0.14 && res.acDc > 0.0015) {
      res.quality = 'stable';
    } else if (res.validIntervals >= 3) {
      res.quality = 'measuring';
    } else {
      res.quality = 'check';
    }
    res.qualityLabel = QUALITY_LABEL[res.quality];
    return res;
  }

  /*
   * 데모 파형 생성기 (카메라 아님):
   * 호흡에 따른 맥박 간격 변동(RSA) + AR(1) 잡음으로 만든 RR 간격에
   * 수축기/중복맥파 펄스 템플릿, 저주파 기준선 드리프트, 센서 잡음을 얹은 30초 적색 채널.
   * 결정적 시드라 항상 같은 파형 → 같은 파이프라인(analyze)으로 검증 가능.
   */
  function generateDemo(opts) {
    opts = opts || {};
    const seconds = opts.seconds || 30;
    const fs = opts.fs || 30;
    const rng = mulberry32(opts.seed || 20261230);
    const bpm = opts.bpm || 66;
    const meanRR = 60 / bpm;

    const beats = [];
    let t = 0.22;
    let ar = 0;
    while (t < seconds + 1.2) {
      beats.push(t);
      ar = 0.55 * ar + 0.020 * gaussian(rng);
      const rsa = 0.055 * Math.sin(2 * Math.PI * 0.24 * t + 0.7);
      t += meanRR * (1 + rsa + ar);
    }

    const n = Math.floor(seconds * fs) + 1;
    const samples = new Array(n);
    for (let i = 0; i < n; i++) {
      const tt = i / fs;
      let sig = 0;
      for (let k = beats.length - 1; k >= 0; k--) {
        const tau = tt - beats[k];
        if (tau > 1.0) break;
        if (tau < -0.05) continue;
        if (tau >= 0) {
          const a = (tau - 0.16) / 0.085;
          const b = (tau - 0.40) / 0.10;
          sig += Math.exp(-a * a) + 0.32 * Math.exp(-b * b);
        }
      }
      sig *= 8.0;
      const drift = 2.4 * Math.sin(2 * Math.PI * 0.04 * tt + 0.3);
      const r = clamp(176 + drift + sig + gaussian(rng) * 1.15, 0, 255);
      const g = clamp(86 + sig * 0.35 + gaussian(rng) * 1.3, 0, 255);
      const bl = clamp(60 + gaussian(rng) * 1.3, 0, 255);
      samples[i] = { t: (i * 1000) / fs, r: r, g: g, b: bl };
    }
    return samples;
  }

  const PPG = {
    analyze: analyze,
    generateDemo: generateDemo,
    filtfilt: filtfilt,
    resample: resample,
    median: median,
    QUALITY_LABEL: QUALITY_LABEL
  };

  /* ======================================================================
   * 2. 컨디션 점수 + 1줄 행동 규칙 엔진 (비의료 웰니스)
   * ==================================================================== */
  const TAGS = [
    { id: '카페인', label: '카페인', emoji: '☕️', cls: 'tag-caffeine', adj: -2 },
    { id: '음주', label: '음주', emoji: '🍷', cls: 'tag-alcohol', adj: -6 },
    { id: '야근', label: '야근', emoji: '🌙', cls: 'tag-late', adj: -5 },
    { id: '운동', label: '운동', emoji: '🏃', cls: 'tag-exercise', adj: 3 }
  ];
  const TAG_BY_ID = {};
  TAGS.forEach(function (t) { TAG_BY_ID[t.id] = t; });

  const SLEEP_OPTS = [
    { id: 'short', label: '부족', score: 40 },
    { id: 'ok', label: '보통', score: 65 },
    { id: 'good', label: '푹 잠', score: 85 }
  ];
  const SLEEP_BY_ID = {};
  SLEEP_OPTS.forEach(function (s) { SLEEP_BY_ID[s.id] = s; });

  /* 이전 기록이 3일 미만일 때 쓰는 기본 기준선 */
  const FALLBACK_BASELINE = { bpm: 65, rmssd: 45 };

  function sleepLabel(id) { return SLEEP_BY_ID[id] ? SLEEP_BY_ID[id].label : '보통'; }

  function statusFor(score) {
    if (score == null) return { id: 'none', label: '측정 전', hint: '아직 오늘 기록이 없어요' };
    if (score >= 75) return { id: 'calm', label: '안정', hint: '오늘 컨디션이 좋은 편이에요' };
    if (score >= 55) return { id: 'fair', label: '보통', hint: '평소와 비슷한 하루예요' };
    return { id: 'recover', label: '회복 권장', hint: '오늘은 조금 쉬어가도 좋아요' };
  }

  /*
   * 컨디션 점수(0~100) — 개인 7일 기준선 대비
   *   HRV 50% : RMSSD / 기준RMSSD → 70 + (비율−1)×100   (높을수록 좋음)
   *   심박 30% : 기준심박 / 심박   → 80 − (비율−1)×250   (낮을수록 좋음)
   *   수면 20% : 부족 40 / 보통 65 / 푹 잠 85
   *   태그 보정: 음주 −6, 야근 −5, 카페인 −2, 운동 +3
   */
  function computeScore(input, baseline, tags) {
    const b = baseline || FALLBACK_BASELINE;
    const hrvRatio = input.rmssd ? input.rmssd / b.rmssd : 1; /* HRV 누락 시 중립 1.0 */
    const hrRatio = input.bpm / b.bpm;
    const hrvScore = clamp(70 + (hrvRatio - 1) * 100, 0, 100);
    const hrScore = clamp(80 - (hrRatio - 1) * 250, 0, 100);
    const sleepScore = SLEEP_BY_ID[input.sleep] ? SLEEP_BY_ID[input.sleep].score : 65;
    let s = 0.5 * hrvScore + 0.3 * hrScore + 0.2 * sleepScore;
    (tags || []).forEach(function (t) {
      if (TAG_BY_ID[t]) s += TAG_BY_ID[t].adj;
    });
    return Math.round(clamp(s, 0, 100));
  }

  /*
   * 오늘의 1줄 행동 규칙 엔진
   *   ctx: { score(number|null), tags: string[], hour: 0–23, sleep: 'short'|'ok'|'good' }
   *   우선순위: 음주 > 야근 > 카페인 > 운동 > (점수 밴드 + 수면) 기본
   */
  function actionFor(ctx) {
    const score = ctx.score;
    const tags = ctx.tags || [];
    const hour = ctx.hour == null ? 9 : ctx.hour;
    const sleep = ctx.sleep || 'ok';
    const has = function (t) { return tags.indexOf(t) !== -1; };

    if (score == null) {
      return { rule: '측정 전', band: 'none', text: '아직 오늘 측정 기록이 없어요 — 30초 체크로 오늘의 1줄 행동을 받아 보세요.' };
    }
    const band = score >= 75 ? 'calm' : score >= 55 ? 'fair' : 'recover';
    const afternoon = hour >= 14;

    if (has('음주')) {
      if (band === 'recover') {
        return { rule: '음주 · 회복', band: band, text: '음주 다음 날은 회복 우선 — 카페인 대신 물을 두 잔 더 마시고, 저녁엔 20분 가벼운 산책으로 마무리해요.' };
      }
      return { rule: '음주', band: band, text: '음주 기록이 있는 날 — 오늘은 술을 쉬고, 물을 평소보다 두 잔 더 마셔요.' };
    }
    if (has('야근')) {
      if (band === 'recover') {
        return { rule: '야근 · 회복', band: band, text: '야근으로 지친 날 — 오후 2시 이후 카페인은 컷하고, 평소보다 30분 먼저 잠자리에 들어요.' };
      }
      if (band === 'calm') {
        return { rule: '야근', band: band, text: '야근했지만 컨디션은 괜찮은 날 — 밤에는 10분 스트레칭 후 평소 시간에 자요.' };
      }
      return { rule: '야근', band: band, text: '늦게까지 일한 날 — 오후 2시 이후 카페인은 컷하고, 잠들기 전 5분 호흡으로 긴장을 낮춰요.' };
    }
    if (has('카페인')) {
      if (afternoon) {
        return { rule: '카페인 · 오후', band: band, text: '오후 2시가 넘었어요 — 남은 카페인은 컷하고, 대신 물 한 잔을 마셔요.' };
      }
      return { rule: '카페인', band: band, text: '오늘 카페인을 마셨다면 오후 2시 이후에는 컷 — 이후엔 물로 바꿔 마셔요.' };
    }
    if (has('운동')) {
      if (band === 'calm') {
        return { rule: '운동 · 안정', band: band, text: '운동한 날의 좋은 컨디션 — 평소 루틴대로 가고, 밤엔 10분 스트레칭으로 마무리해요.' };
      }
      if (band === 'recover') {
        return { rule: '운동 · 회복', band: band, text: '운동했지만 회복이 필요한 날 — 오늘은 강도를 낮추고 20분 가벼운 산책만 해요.' };
      }
      return { rule: '운동', band: band, text: '운동으로 몸을 쓴 날 — 오늘 밤 10분 스트레칭으로 회복을 도와요.' };
    }

    if (band === 'recover') {
      return {
        rule: '회복 우선', band: band,
        text: afternoon
          ? '오늘은 회복 우선 — 지금부터 카페인은 컷하고, 저녁에 20분 가벼운 산책을 해요.'
          : '오늘은 회복 우선 — 오후 2시 이후 카페인 컷, 20분 가벼운 산책을 추천해요.'
      };
    }
    if (band === 'fair') {
      if (sleep === 'short') {
        return { rule: '평소 페이스', band: band, text: '잠이 조금 부족한 날 — 점심 후 10분 걷기와 15분 짧은 낮잠으로 리듬을 챙겨요.' };
      }
      return { rule: '평소 페이스', band: band, text: '오늘은 평소 페이스 유지 — 점심 후 10분 걷기와 물 한 컵을 챙겨 보세요.' };
    }
    return { rule: '좋은 컨디션', band: band, text: '오늘은 컨디션 좋은 날 — 평소보다 10분 더 움직여도 좋아요. 가볍게 20분 산책을 추천해요.' };
  }

  const Engine = {
    TAGS: TAGS,
    TAG_BY_ID: TAG_BY_ID,
    SLEEP_OPTS: SLEEP_OPTS,
    SLEEP_BY_ID: SLEEP_BY_ID,
    FALLBACK_BASELINE: FALLBACK_BASELINE,
    sleepLabel: sleepLabel,
    statusFor: statusFor,
    computeScore: computeScore,
    actionFor: actionFor
  };

  /* ======================================================================
   * 3. 개인 7일 기준선 & 기록 점수 재계산 (순수 함수 — records 배열만 다룸)
   * ==================================================================== */
  function dailyLatest(records) {
    const byDay = {};
    (records || []).forEach(function (r) {
      if (!byDay[r.date] || r.ts > byDay[r.date].ts) byDay[r.date] = r;
    });
    return byDay;
  }

  /*
   * dateStr 이전 7일(달력일)의 일별 최신 기록으로 기준선 계산.
   *   반환: { personal(>=3일), days(기록 일수), bpm, rmssd, score(>=2일일 때 평균 점수, 아니면 null) }
   */
  function baselineFromRecords(records, dateStr) {
    const days = [];
    for (let i = 7; i >= 1; i--) days.push(addDays(dateStr, -i));
    const byDay = dailyLatest(records);
    const prior = [];
    days.forEach(function (d) { if (byDay[d]) prior.push(byDay[d]); });
    const base = {
      personal: prior.length >= 3,
      days: prior.length,
      bpm: FALLBACK_BASELINE.bpm,
      rmssd: FALLBACK_BASELINE.rmssd,
      score: null
    };
    if (prior.length >= 2) {
      base.bpm = mean(prior.map(function (r) { return r.bpm; }));
      base.rmssd = mean(prior.map(function (r) { return r.rmssd; }));
      base.score = mean(prior.map(function (r) { return r.score; }));
    }
    return base;
  }

  /* 모든 기록의 점수를 날짜 오름차순으로 재계산 (기준선은 항상 그 날짜 이전 7일만 사용) */
  function recomputeScores(records) {
    const dates = [];
    const seen = {};
    (records || []).forEach(function (r) { if (!seen[r.date]) { seen[r.date] = 1; dates.push(r.date); } });
    dates.sort();
    const baseByDate = {};
    dates.forEach(function (d) { baseByDate[d] = baselineFromRecords(records, d); });
    (records || []).forEach(function (r) {
      r.score = computeScore({ bpm: r.bpm, rmssd: r.rmssd, sleep: r.sleep }, baseByDate[r.date], r.tags);
    });
    return records;
  }

  const Baseline = {
    dailyLatest: dailyLatest,
    baselineFromRecords: baselineFromRecords,
    recomputeScores: recomputeScores
  };

  root.PulseCore = {
    version: 1,
    PPG: PPG,
    Engine: Engine,
    Baseline: Baseline,
    date: { addDays: addDays, parseDate: parseDate, dateStr: dateStr }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
