/*
 * PulseNote — Core Engine (PURE LOGIC: no DOM, no localStorage, no network, no timers)
 * ============================================================================
 * B2C 앱과 B2B(생보사/기업) 버전이 그대로 공유하는 코어(약 70~80% 재사용 목적):
 *   1) PPG 신호처리  : 리샘플 → DC 제거 → 0.7–3.5 Hz 대역통과 → 피크 검출 → BPM / 간이 RMSSD
 *                       → 품질 게이트(유효 간격 수·비율·맥박 수 정합성·관류 perf) → stable / measuring / unstable / check
 *   2) 개인 기준선    : 7일 기준선(일별 최신 기록 평균), 기록별 컨디션 점수 재계산
 *                       + v1.1 기기별 개인 기준선 정규화(최근 14일·안정 측정만·변화율 %·재보정)
 *   3) 점수·행동 규칙 : 컨디션 점수(0~100) + 상태 배지 + 오늘의 1줄 행동 규칙 엔진
 *   4) 데모 파형 생성 : 실제 카메라 없이 같은 파이프라인을 검증하는 결정적 합성 파형
 * 화면(index.html/css/app.js), 저장(store.js), 차트(charts.js)는 이 파일을 소비하는 UI/저장 계층이며
 * 이 코어는 브라우저·Node 어디서든 단독으로 실행할 수 있습니다.
 *
 *   PulseCore.PPG      { analyze, generateDemo, filtfilt, resample, median, QUALITY_LABEL }
 *   PulseCore.Engine   { TAGS, TAG_BY_ID, SLEEP_OPTS, SLEEP_BY_ID, FALLBACK_BASELINE,
 *                        sleepLabel, statusFor, computeScore, actionFor }
 *   PulseCore.Baseline { dailyLatest, baselineFromRecords, recomputeScores,
 *                        DEVICE_SOURCES, normalizeSource, recordSource, deviceLabel,
 *                        computePersonalBaseline, recalibrationBaseline, compareToBaseline,
 *                        RECALIBRATION_DAYS, HRV_METRIC_NOTE, UNKNOWN_SOURCE }
 *   PulseCore.Watch    { buildDailyRecord, buildDailyRecords, summarizeRaw, deriveRestingHr,
 *                        sleepCategory, mapOrigin, medianHrv, mergeDailyRecord, bpValidPair,
 *                        summarizeBp, bpText, bpContext,
 *                        hrvMetricFor, isHrvMetricSwitch, isWatchRecord, deviceForPlatform }
 *   PulseCore.date     { addDays, parseDate, dateStr }
 *
 * v1.3.0 (Android 워치 연동 MVP):
 *   · 알 수 없는 기기 소스를 phone_ppg로 조용히 떨어뜨리지 않는다(UNKNOWN_SOURCE 차단 — 기준선 오염 방지).
 *   · 기기 소스에 garmin · health_connect(Android Health Connect 일반 버킷)를 정식 등록.
 *   · HRV 지표(RMSSD/SDNN)는 절대 환산·혼용하지 않고 지표별로 분리한다.
 *   · Health Connect / HealthKit 원시 샘플 → 일일 워치 레코드 매핑을 순수 함수로 제공(플러그인 호출은 UI/브리지 계층).
 * v1.3.1:
 *   상단 상태바 겹침(safe-area) 수정 · 동기화 항목별 수신 건수(lastCounts) · 테스트 요약 복사.
 *   코어 계산 로직 변화 없음.
 * v1.3.2 (Health Connect 혈압 읽기 — 비의료 참고용):
 *   · 워치 일일 레코드에 bp:{systolic,diastolic,count}|null 추가(같은 날 여러 번이면 각각 중앙값).
 *   · 점수·기준선 계산에는 쓰지 않고, 개인 기록 기반 참고 표시(bpText·bpContext)에만 쓴다.
 *   · 해석·병명 표현 없음 — 수치와 내 최근 14일 평균 대비 차이만 보여준다.
 * v1.3.3 (홈 UX·오타 수정 — 코어 계산 로직 변화 없음):
 *   · 심박(안정시 심박) 없이 걸음·수면·혈압 원시 수신만 있는 날도 홈 워치 카드에 받은 항목을 표시한다(UI 계층).
 *   · 점수·기준선 계산에는 여전히 쓰지 않는다.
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
   *    출력: { ok, bpm, rmssd, rmssdOk, beats, validIntervals, cv, acDc, dc, perf,
   *            quality, qualityLabel, trimmedHead, trimmedHeadMs, filtered, fs, rms, reason }
   *    quality: check(손가락 위치 확인) / measuring(측정 중 — 실시간 전용) / stable(안정) / fair(양호) /
   *             unstable(신호 불안정 · 재측정 권장, ok=false)
   *    · opts.final=true(측정 완료 호출): 게이트는 통과했지만 변동계수가 큰 결과는 'measuring' 대신
   *      최종 품질 'fair'(양호)로 확정한다. 실시간 호출(opts.final 없음)에서만 'measuring'을 쓴다.
   *    · 선두 워밍업 프레임: 맨 앞에서 연속으로 r <= 1인 카메라 첫 프레임(실기기 4~6프레임)을
   *      20샘플·최대 90프레임 한도 안에서 잘라내고 trimmedHead(프레임 수)·trimmedHeadMs로 남긴다.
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

  const QUALITY_LABEL = { check: '손가락 위치 확인', measuring: '측정 중', stable: '안정', fair: '양호', unstable: '신호 불안정 · 재측정 권장' };

  /* 선두 워밍업 프레임(r <= 1) 트림 — 카메라 첫 프레임이 0으로 들어오는 구간을 안전하게 제거.
     맨 앞에서 연속으로 r <= 1인 구간만, 남은 샘플 20개 · 최대 90프레임(30fps 기준 3초)까지 자른다. */
  const WARMUP_TRIM_MAX_FRAMES = 90;
  function trimWarmupHead(samples, maxFrames) {
    if (!samples || !samples.length) return 0;
    const cap = maxFrames > 0 ? Math.floor(maxFrames) : WARMUP_TRIM_MAX_FRAMES;
    const limit = Math.min(cap, samples.length - 20);
    let i = 0;
    while (i < limit && samples[i] && samples[i].r <= 1) i++;
    return i;
  }

  function analyze(samples, opts) {
    opts = opts || {};
    const fs = opts.fs || 30;
    const windowMs = opts.windowMs || 14000;
    const final = !!opts.final;
    const res = {
      ok: false, bpm: null, rmssd: null, rmssdOk: false, beats: 0, validIntervals: 0,
      cv: null, acDc: 0, dc: 0, perf: 0, quality: 'check', qualityLabel: QUALITY_LABEL.check,
      trimmedHead: 0, trimmedHeadMs: 0, filtered: null, fs: fs, rms: 0, reason: ''
    };
    if (!samples || samples.length < 20) { res.reason = 'few_samples'; return res; }
    const head = trimWarmupHead(samples, opts.maxTrimHead);
    if (head > 0) {
      res.trimmedHead = head;
      res.trimmedHeadMs = Math.round((samples[head].t - samples[0].t) * 10) / 10;
      samples = samples.slice(head);
    }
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
    res.perf = dc > 0 ? rms / dc : 0;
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

    /* RR 간격 검증: 0.30–1.70초, 중앙값 ±35% 이내만 유효 (노이즈·결측박동에 강건, 불규칙 리듬 변동은 일부 허용).
       BPM 은 유효 간격의 평균 RR 로 계산: 60/평균 RR (창 안 맥박 수/시간과 같은 정의). */
    const rr = [];
    for (let i = 1; i < peaks.length; i++) {
      const d = peaks[i].t - peaks[i - 1].t;
      rr.push({ d: d, ok: d >= 0.30 && d <= 1.70 });
    }
    const validAll = rr.filter(function (r) { return r.ok; }).map(function (r) { return r.d; });
    let good = [];
    let cvAll = null;

    if (validAll.length >= 3) {
      const mAll = mean(validAll);
      let vAll = 0;
      for (let i = 0; i < validAll.length; i++) vAll += (validAll[i] - mAll) * (validAll[i] - mAll);
      cvAll = Math.sqrt(vAll / validAll.length) / mAll;
      const med = median(validAll);
      for (let i = 0; i < rr.length; i++) {
        if (rr[i].ok && Math.abs(rr[i].d - med) / med > 0.35) rr[i].ok = false;
      }
      good = rr.filter(function (r) { return r.ok; }).map(function (r) { return r.d; });
      res.validIntervals = good.length;
      if (good.length >= 3) {
        res.bpm = Math.round(60 / mean(good));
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

    /* 품질 게이트: 창 길이 대비 유효 간격 최소 수 · 유효 비율 · 감지 맥박 수와 BPM 정합성
       (실기기 사례: 30초 창에서 13회 감지·유효 7개 → 119 BPM. 기대 간격 59.5개와 어긋나 차단) */
    const dur = (t1 - startT) / 1000;
    const nInt = Math.max(0, peaks.length - 1);
    const validRatio = nInt > 0 ? good.length / nInt : 0;
    const expectedIntervals = res.bpm ? dur * res.bpm / 60 : 0;
    const beatsConsistent = expectedIntervals > 0 && Math.abs(nInt - expectedIntervals) <= Math.max(2, 0.30 * expectedIntervals);
    const minValid = Math.max(3, Math.round(dur * 0.5));
    const gateOk = good.length >= minValid && validRatio >= 0.60 && beatsConsistent && res.perf >= 0.005;

    if (res.validIntervals >= 3) {
      if (!gateOk) {
        res.ok = false; res.rmssdOk = false; res.reason = 'unstable';
        res.quality = 'unstable';
      } else if (cvAll != null && cvAll < 0.14 && res.acDc > 0.0015 && res.validIntervals >= minValid) {
        res.quality = 'stable';
      } else {
        /* 게이트 통과 · 비(非)안정: 실시간에는 '측정 중', 완료된 측정(final)에서는 최종 품질 '양호'로 확정 */
        res.quality = final ? 'fair' : 'measuring';
      }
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
    trimWarmupHead: trimWarmupHead,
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

  function sleepLabel(id) { if (id == null) return '—'; return SLEEP_BY_ID[id] ? SLEEP_BY_ID[id].label : '보통'; }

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
      /* 워치 레코드에 HRV가 없으면 rmssd:null — 0으로 섞이지 않게 유효값만 평균한다 */
      const bpms = prior.map(function (r) { return r.bpm; }).filter(function (v) { return isFiniteNum(v) && v > 0; });
      const hrvs = prior.map(function (r) { return r.rmssd; }).filter(function (v) { return isFiniteNum(v) && v > 0; });
      if (bpms.length) base.bpm = mean(bpms);
      if (hrvs.length) base.rmssd = mean(hrvs);
      base.rmssdN = hrvs.length;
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

  /* ======================================================================
   * 4. 개인 기준선 정규화 (v1.1) — 기기(source)별 최근 14일 기준선 + 변화율(%)
   *    "일관되게 맞으면 베스트지만, 일관되게 틀려도 평균 대비 변화로 알람이 가능"
   *    기기마다 절대값이 달라도 같은 기기·같은 지표의 최근 14일 개인 평균 대비
   *    변화율(%)로 정규화하면 일관된 상승·하락 안내가 가능하다.
   *    · 기기 구분: phone_ppg / galaxy_watch / apple_watch / oura_ring / manual
   *    · 레코드의 기기 필드: r.device — 없으면 r.source가 기기 id일 때 그 값,
   *      둘 다 아니면 phone_ppg → 기존 레코드(source: sample/demo/camera, 필드 없음) 호환
   *    · 불안정 측정(r.ok === false)은 기준선에서 제외
   *    · HRV 지표 구분: r.hrvMetric 기본 'RMSSD' — SDNN 값은 RMSSD 기준선에 섞지 않는다
   *    · 기기 변경: 새 기기 기준으로 자동 재보정(기본 7일 · 최소 3회)
   * ==================================================================== */
  const DEVICE_SOURCES = [
    { id: 'phone_ppg', label: '스마트폰 손가락 PPG', short: '폰 손가락 PPG' },
    { id: 'galaxy_watch', label: '갤럭시워치', short: '갤럭시워치' },
    { id: 'apple_watch', label: '애플워치', short: '애플워치' },
    { id: 'oura_ring', label: '오우라 링', short: '오우라 링' },
    { id: 'garmin', label: '가민 (Garmin)', short: '가민' },
    { id: 'health_connect', label: 'Health Connect 기타 기기', short: 'Health Connect' },
    { id: 'manual', label: '수동 · 외부 측정기', short: '수동·외부 측정기' }
  ];
  const DEVICE_BY_ID = {};
  DEVICE_SOURCES.forEach(function (d) { DEVICE_BY_ID[d.id] = d; });
  const DEFAULT_SOURCE = 'phone_ppg';
  /* 알 수 없는 기기 id — phone_ppg로 조용히 떨어뜨리지 않고 차단(기준선 오염 방지). */
  const UNKNOWN_SOURCE = 'unknown';
  const UNKNOWN_SOURCE_LABEL = '알 수 없는 기기';
  /* 레거시 레코드(source만 있고 device 없음) 호환 — 폰 카메라·데모·샘플은 phone_ppg */
  const LEGACY_SOURCE_DEVICE = { camera: 'phone_ppg', demo: 'phone_ppg', sample: 'phone_ppg' };
  const BASELINE_WINDOW_DAYS = 14;
  const BASELINE_MIN_SAMPLES = 3;
  const RECALIBRATION_DAYS = 7;
  const HRV_DEFAULT_METRIC = 'RMSSD';
  const HRV_METRIC_NOTE = 'HRV는 지표에 따라 값이 달라요 — RMSSD와 SDNN을 섞지 않고 같은 기기·같은 지표끼리만 비교해요.';

  function isDeviceSource(s) { return typeof s === 'string' && Object.prototype.hasOwnProperty.call(DEVICE_BY_ID, s); }
  /* 설정 UI 선택값용(잘못된 값 → 기본 phone_ppg). 레코드 기기 판별에는 쓰지 않는다 — recordSource 참고 */
  function normalizeSource(s) { return isDeviceSource(s) ? s : DEFAULT_SOURCE; }
  function deviceLabel(s) {
    if (s === UNKNOWN_SOURCE) return UNKNOWN_SOURCE_LABEL;
    return DEVICE_BY_ID[normalizeSource(s)].label;
  }
  /*
   * 레코드의 기기 소스 — 알 수 없는 device/source 문자열은 phone_ppg로 대체하지 않고 UNKNOWN_SOURCE로 차단한다
   * (워치 origin 매핑 실패 값이 폰 PPG 기준선에 섞이는 사고 방지).
   *   device가 유효 → 그 값 · device가 있는데 무효 → UNKNOWN_SOURCE
   *   device 없음 → source가 유효하거나 레거시(camera/demo/sample)면 매핑, 그 외 무효 문자열은 UNKNOWN_SOURCE
   *   device·source 둘 다 없음 → 레거시 기본 phone_ppg
   */
  function recordSource(r) {
    if (!r) return DEFAULT_SOURCE;
    if (isDeviceSource(r.device)) return r.device;
    if (r.device != null && r.device !== '') return UNKNOWN_SOURCE;
    if (isDeviceSource(r.source)) return r.source;
    if (typeof r.source === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_SOURCE_DEVICE, r.source)) {
      return LEGACY_SOURCE_DEVICE[r.source];
    }
    if (r.source == null || r.source === '') return DEFAULT_SOURCE;
    return UNKNOWN_SOURCE;
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }
  function isStable(r) { return !!r && r.ok !== false && isFiniteNum(r.bpm) && r.bpm > 0; }
  function hrvOf(r, metric) {
    if (!r || !isFiniteNum(r.rmssd) || r.rmssd <= 0) return null;
    if (r.rmssdOk === false) return null;
    const m = r.hrvMetric || HRV_DEFAULT_METRIC;
    return m === metric ? r.rmssd : null;
  }

  /* 평균 · 중앙값 · 표본표준편차(n−1) · 최소/최대 */
  function describe(arr) {
    const n = arr.length;
    if (!n) return { n: 0, mean: null, median: null, std: null, min: null, max: null };
    const m = mean(arr);
    let sq = 0, lo = arr[0], hi = arr[0];
    for (let i = 0; i < n; i++) {
      sq += (arr[i] - m) * (arr[i] - m);
      if (arr[i] < lo) lo = arr[i];
      if (arr[i] > hi) hi = arr[i];
    }
    return { n: n, mean: m, median: median(arr), std: n > 1 ? Math.sqrt(sq / (n - 1)) : 0, min: lo, max: hi };
  }

  /*
   * 같은 source의 최근 windowDays일(기본 14일, 오늘 포함) 안정 측정만으로 BPM·HRV 기준선 산출.
   *   options: { today: 'YYYY-MM-DD', windowDays: 14, minSamples: 3, hrvMetric: 'RMSSD' }
   *   반환: { source, sourceLabel, hrvMetric, windowDays, minSamples, today, from, to,
   *           n, hrvN, skippedUnstable, state: 'ready'|'calibrating', progress: 'N/3', remaining,
   *           bpm: { n, mean, median, std, min, max }, hrv: { ... } }
   */
  function computePersonalBaseline(records, source, options) {
    options = options || {};
    const src = isDeviceSource(source) ? source : UNKNOWN_SOURCE;
    const validSrc = isDeviceSource(src);
    const windowDays = options.windowDays > 0 ? Math.floor(options.windowDays) : BASELINE_WINDOW_DAYS;
    const minSamples = options.minSamples > 0 ? Math.floor(options.minSamples) : BASELINE_MIN_SAMPLES;
    const hrvMetric = options.hrvMetric || HRV_DEFAULT_METRIC;
    const recs = records || [];
    let today = options.today;
    if (!today) {
      let latest = null;
      for (let i = 0; i < recs.length; i++) {
        const d = recs[i] && recs[i].date;
        if (d && (!latest || d > latest)) latest = d;
      }
      today = latest || dateStr(new Date());
    }
    const fromExclusive = addDays(today, -windowDays);
    const usable = [];
    let skippedUnstable = 0;
    let skippedUnknown = 0;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      if (!r || !r.date) continue;
      if (r.date > today || r.date <= fromExclusive) continue;
      const rSrc = recordSource(r);
      if (rSrc === UNKNOWN_SOURCE) { skippedUnknown++; continue; }
      if (!validSrc || rSrc !== src) continue;
      if (!isStable(r)) { skippedUnstable++; continue; }
      usable.push(r);
    }
    const bpmArr = usable.map(function (r) { return r.bpm; });
    const hrvArr = [];
    for (let i = 0; i < usable.length; i++) {
      const h = hrvOf(usable[i], hrvMetric);
      if (h != null) hrvArr.push(h);
    }
    const bpmStats = describe(bpmArr);
    const hrvStats = describe(hrvArr);
    const n = usable.length;
    const state = n >= minSamples ? 'ready' : 'calibrating';
    return {
      source: src,
      sourceLabel: deviceLabel(src),
      hrvMetric: hrvMetric,
      windowDays: windowDays,
      minSamples: minSamples,
      today: today,
      from: addDays(today, -windowDays + 1),
      to: today,
      n: n,
      hrvN: hrvStats.n,
      skippedUnstable: skippedUnstable,
      skippedUnknown: skippedUnknown,
      invalidSource: !validSrc,
      bpm: bpmStats,
      hrv: hrvStats,
      state: state,
      remaining: Math.max(0, minSamples - n),
      progress: Math.min(n, minSamples) + '/' + minSamples
    };
  }

  /* 기기 변경 직후 자동 재보정용 기준선 — 기본 최근 7일 · 최소 3회 */
  function recalibrationBaseline(records, source, options) {
    options = options || {};
    return computePersonalBaseline(records, source, {
      today: options.today,
      windowDays: options.windowDays > 0 ? options.windowDays : RECALIBRATION_DAYS,
      minSamples: options.minSamples,
      hrvMetric: options.hrvMetric
    });
  }

  const BADGE_LABEL = {
    normal: '평소 범위',
    elevated: '주의 · 상승',
    lowered: '주의 · 하락'
  };

  function judge(deltaPct, thresholdPct) {
    if (deltaPct == null) return 'normal';
    if (deltaPct >= thresholdPct) return 'elevated';
    if (deltaPct <= -thresholdPct) return 'lowered';
    return 'normal';
  }

  function metricCompare(cur, baseStats, thresholdPct, unit) {
    if (!isFiniteNum(cur) || cur <= 0 || !baseStats || !(baseStats.mean > 0)) {
      return { deltaPct: null, deltaAbs: null, thresholdPct: thresholdPct, status: null, label: '—', unit: unit || '' };
    }
    const deltaPct = round1(((cur - baseStats.mean) / baseStats.mean) * 100);
    const deltaAbs = round1(cur - baseStats.mean);
    const status = judge(deltaPct, thresholdPct);
    return { deltaPct: deltaPct, deltaAbs: deltaAbs, thresholdPct: thresholdPct, status: status, label: BADGE_LABEL[status], unit: unit || '' };
  }

  /*
   * 현재 측정값을 개인 기준선과 비교 — 절대값이 아니라 변화율(%)과 해석 배지.
   *   current: { bpm, rmssd, device|source, hrvMetric? }
   *   baseline: computePersonalBaseline() 결과
   *   options: { bpmThresholdPct: 5, hrvThresholdPct: 15, recalibrationBaseline }
   *   반환 status/badge: normal | elevated | lowered | calibrating | recalibrating
   */
  function compareToBaseline(current, baseline, options) {
    options = options || {};
    current = current || {};
    const curMetric = current.hrvMetric || HRV_DEFAULT_METRIC;
    const rawCur = current.device != null ? current.device : current.source;
    /* 알 수 없는 기기 — phone_ppg로 조용히 비교하지 않고 명시적으로 차단 */
    if (rawCur != null && rawCur !== '' && !isDeviceSource(rawCur)) {
      return {
        source: UNKNOWN_SOURCE, sourceLabel: UNKNOWN_SOURCE_LABEL,
        hrvMetric: curMetric,
        status: 'unknown_device', badge: 'unknown_device',
        label: UNKNOWN_SOURCE_LABEL,
        calibrating: false, ready: false, progress: '0/3', remaining: 0,
        deltaPct: null, hrvDeltaPct: null, bpm: null, hrv: null,
        message: '기기 정보를 확인할 수 없어 기준선과 비교하지 않았어요.'
      };
    }
    const curSrc = rawCur != null && rawCur !== '' ? rawCur : DEFAULT_SOURCE;
    const b = baseline || {};
    const baseSrc = isDeviceSource(b.source) ? b.source : UNKNOWN_SOURCE;
    const minSamples = b.minSamples > 0 ? b.minSamples : BASELINE_MIN_SAMPLES;
    const bpmThr = options.bpmThresholdPct > 0 ? options.bpmThresholdPct : 5;
    const hrvThr = options.hrvThresholdPct > 0 ? options.hrvThresholdPct : 15;

    /* 기기 변경 — 새 기기 기준으로 자동 재보정(기본 7일 · 3회), 이전 기기 기준선과 섞지 않는다 */
    if (curSrc !== baseSrc) {
      const rb = options.recalibrationBaseline || null;
      const rn = rb ? rb.n : 0;
      const rMin = (rb && rb.minSamples) || minSamples;
      const rProg = Math.min(rn, rMin) + '/' + rMin;
      return {
        source: curSrc, sourceLabel: deviceLabel(curSrc),
        previousSource: baseSrc, previousSourceLabel: deviceLabel(baseSrc),
        hrvMetric: curMetric,
        status: 'recalibrating', badge: 'recalibrating',
        label: '기기 변경 · 재보정 중 ' + rProg + '회',
        calibrating: true, ready: false, progress: rProg, remaining: Math.max(0, rMin - rn),
        deltaPct: null, hrvDeltaPct: null, bpm: null, hrv: null,
        message: '기기가 바뀌어 새 기기 기준으로 자동 재보정 중이에요 (' + rProg + '회 · 최근 ' + RECALIBRATION_DAYS + '일).'
      };
    }

    const progress = b.progress || (Math.min(b.n || 0, minSamples) + '/' + minSamples);
    const bpmCmp = metricCompare(current.bpm, b.bpm, bpmThr, 'BPM');
    const hrvCmp = curMetric === (b.hrvMetric || HRV_DEFAULT_METRIC)
      ? metricCompare(current.rmssd, b.hrv, hrvThr, 'ms')
      : { deltaPct: null, deltaAbs: null, thresholdPct: hrvThr, status: null, label: '지표 다름', unit: 'ms' };

    if (b.state !== 'ready') {
      const rem = Math.max(0, minSamples - (b.n || 0));
      return {
        source: curSrc, sourceLabel: deviceLabel(curSrc), hrvMetric: curMetric,
        status: 'calibrating', badge: 'calibrating',
        label: '보정 중 ' + progress + '회',
        calibrating: true, ready: false, progress: progress, remaining: rem,
        deltaPct: bpmCmp.deltaPct, hrvDeltaPct: hrvCmp.deltaPct, bpm: bpmCmp, hrv: hrvCmp,
        message: '기준선 보정 중이에요 — 같은 기기로 ' + rem + '회 더 재면 평소 대비(%)가 시작돼요.'
      };
    }

    let status = 'normal';
    if (bpmCmp.status && bpmCmp.status !== 'normal') status = bpmCmp.status;
    else if (hrvCmp.status && hrvCmp.status !== 'normal') status = hrvCmp.status;
    return {
      source: curSrc, sourceLabel: deviceLabel(curSrc), hrvMetric: curMetric,
      status: status, badge: status,
      label: BADGE_LABEL[status],
      calibrating: false, ready: true, progress: progress, remaining: 0,
      deltaPct: bpmCmp.deltaPct, hrvDeltaPct: hrvCmp.deltaPct,
      bpm: bpmCmp, hrv: hrvCmp,
      message: '같은 기기 최근 ' + (b.windowDays || BASELINE_WINDOW_DAYS) + '일 평균(' + Math.round(b.bpm.mean) + ' BPM · ' + (b.hrv.mean != null ? Math.round(b.hrv.mean) + ' ms' : '—') + ') 대비 변화예요.'
    };
  }

  const Baseline = {
    dailyLatest: dailyLatest,
    baselineFromRecords: baselineFromRecords,
    recomputeScores: recomputeScores,
    DEVICE_SOURCES: DEVICE_SOURCES,
    DEFAULT_SOURCE: DEFAULT_SOURCE,
    BASELINE_WINDOW_DAYS: BASELINE_WINDOW_DAYS,
    BASELINE_MIN_SAMPLES: BASELINE_MIN_SAMPLES,
    RECALIBRATION_DAYS: RECALIBRATION_DAYS,
    HRV_DEFAULT_METRIC: HRV_DEFAULT_METRIC,
    HRV_METRIC_NOTE: HRV_METRIC_NOTE,
    UNKNOWN_SOURCE: UNKNOWN_SOURCE,
    UNKNOWN_SOURCE_LABEL: UNKNOWN_SOURCE_LABEL,
    isDeviceSource: isDeviceSource,
    normalizeSource: normalizeSource,
    recordSource: recordSource,
    deviceLabel: deviceLabel,
    computePersonalBaseline: computePersonalBaseline,
    recalibrationBaseline: recalibrationBaseline,
    compareToBaseline: compareToBaseline
  };

  /* ======================================================================
   * 5. 워치(Health Connect · HealthKit) 연동 — 순수 매핑·정규화 (v1.3.0)
   *    플러그인 호출·비동기·저장소 접근은 UI/브리지 계층(js/health-sync.js)에 두고,
   *    여기는 "원시 샘플 → PulseNote 일일 레코드" 변환만 담는다(브라우저·Node 단독 실행).
   *    · HRV 지표: Android Health Connect = RMSSD, Apple HealthKit = SDNN — 절대 환산·혼용 금지
   *    · 삼성헬스 → Health Connect 공식 매핑에는 HRV(RMSSD)·안정시 심박(RHR)이 빠져 있다.
   *      그래서 RHR 기록이 없으면 일반 Heart Rate 시계열(수면 시간대 우선 · 하위 구간 중앙값)에서
   *      derivedRestingHr를 자체 계산해 기준선에 넣는다(restingHrSource:'derived'). HRV가 없어도
   *      레코드는 정상(rmssd:null · rmssdOk:false)이며 휴식심박·수면·걸음만으로 동작한다.
   * ==================================================================== */
  const WATCH_ORIGIN_DEVICE = {
    'com.sec.android.app.shealth': 'galaxy_watch',
    'com.garmin.android.apps.connectmobile': 'garmin',
    'com.ouraring.oura': 'oura_ring'
  };
  const WATCH_PLATFORMS = ['health_connect', 'healthkit'];

  /* Health Connect dataOrigin 패키지명 → PulseNote 기기 소스. 미지 패키지는 일반 health_connect 버킷(never phone_ppg) */
  function mapOrigin(pkg) {
    if (typeof pkg !== 'string') return null;
    const p = pkg.trim();
    if (!p) return null;
    if (WATCH_ORIGIN_DEVICE[p]) return WATCH_ORIGIN_DEVICE[p];
    if (/shealth/i.test(p)) return 'galaxy_watch';
    if (/garmin/i.test(p)) return 'garmin';
    if (/oura/i.test(p)) return 'oura_ring';
    return 'health_connect';
  }

  /* HRV 지표 — 기기별로 고정한다(애플워치 SDNN, 그 외 RMSSD) */
  function hrvMetricFor(device) {
    return device === 'apple_watch' ? 'SDNN' : 'RMSSD';
  }

  function sleepCategory(minutes) {
    if (!isFiniteNum(minutes) || minutes < 0) return null;
    if (minutes < 360) return 'short';
    if (minutes < 420) return 'ok';
    return 'good';
  }

  /* HRV 샘플 중앙값(정수 ms). 샘플 0개 → { value:null, n:0 } */
  function medianHrv(values) {
    const valid = (values || []).filter(function (v) { return isFiniteNum(v) && v > 0 && v <= 600; });
    if (!valid.length) return { value: null, n: 0 };
    return { value: Math.round(median(valid)), n: valid.length };
  }

  /*
   * 혈압 — 비의료 웰니스 참고용 (v1.3.2)
   *   · 병명 추정·해석 없이, 그날 측정값(같은 날 여러 번이면 수축기·이완기 각각 중앙값)과
   *     개인 기록(최근 14일) 평균 대비 차이만 보여준다.
   *   · 유효 범위: 수축기 60–250 · 이완기 30–150 mmHg · 수축기 > 이완기 (범위 밖 샘플은 버린다)
   */
  function bpValidPair(systolic, diastolic) {
    return isFiniteNum(systolic) && isFiniteNum(diastolic) &&
      systolic >= 60 && systolic <= 250 && diastolic >= 30 && diastolic <= 150 && systolic > diastolic;
  }
  /* 같은 날 혈압 샘플들 → 수축기·이완기 각각 중앙값(정수) · count = 유효 측정 횟수 · 없으면 null */
  function summarizeBp(values) {
    const sys = [];
    const dia = [];
    (values || []).forEach(function (v) {
      if (!v) return;
      const s = isFiniteNum(v.systolic) ? v.systolic : (isFiniteNum(v.value) ? v.value : null);
      const d = isFiniteNum(v.diastolic) ? v.diastolic : null;
      if (!bpValidPair(s, d)) return;
      sys.push(s); dia.push(d);
    });
    if (!sys.length) return null;
    return { systolic: Math.round(median(sys)), diastolic: Math.round(median(dia)), count: sys.length };
  }
  /* 참고용 표시 문구 — '혈압 120/80 mmHg (참고)' · 기록이 없으면 '혈압 기록 없음' */
  function bpText(bp) {
    if (!bp || !bpValidPair(bp.systolic, bp.diastolic)) return '혈압 기록 없음';
    return '혈압 ' + Math.round(bp.systolic) + '/' + Math.round(bp.diastolic) + ' mmHg (참고)';
  }
  /*
   * 개인 기록 기반 참고 요약 — 최근 14일(오늘 포함) 혈압 평균과 오늘 값의 차이만 표시한다.
   *   records: 전체 레코드 · today: 'YYYY-MM-DD' · bp: 오늘 bp(없으면 오늘 레코드의 bp)
   *   반환: { avgSystolic, avgDiastolic, n, deltaSystolic, deltaDiastolic, text } | null
   */
  function bpContext(records, today, bp) {
    const list = Array.isArray(records) ? records : [];
    const end = typeof today === 'string' ? today : null;
    if (!end) return null;
    const from = addDays(end, -(BASELINE_WINDOW_DAYS - 1));
    let cur = (bp && bpValidPair(bp.systolic, bp.diastolic)) ? bp : null;
    const sys = [];
    const dia = [];
    list.forEach(function (r) {
      if (!r || !r.bp || !bpValidPair(r.bp.systolic, r.bp.diastolic)) return;
      if (r.date < from || r.date > end) return;
      if (r.date === end && !cur) cur = r.bp;
      sys.push(r.bp.systolic); dia.push(r.bp.diastolic);
    });
    if (!cur || !sys.length) return null;
    const avgSystolic = Math.round(mean(sys));
    const avgDiastolic = Math.round(mean(dia));
    const deltaSystolic = Math.round(cur.systolic - avgSystolic);
    const deltaDiastolic = Math.round(cur.diastolic - avgDiastolic);
    const signed = function (n) { return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n); };
    return {
      avgSystolic: avgSystolic, avgDiastolic: avgDiastolic, n: sys.length,
      deltaSystolic: deltaSystolic, deltaDiastolic: deltaDiastolic,
      text: '내 최근 ' + BASELINE_WINDOW_DAYS + '일 평균 ' + avgSystolic + '/' + avgDiastolic + ' mmHg 대비 ' + signed(deltaSystolic) + '/' + signed(deltaDiastolic) + ' (참고)'
    };
  }

  /*
   * 안정시 심박 파생(derivedRestingHr) — RHR 기록이 없는 기기(삼성헬스 등)용.
   *   hrSamples: [{ bpm|value, ts|t }] · options: { sleepWindows:[{startTs,endTs}], minSamples?, lowFraction? }
   *   ① 수면 시간대 샘플이 minSamples 이상 → 그 중 하위 lowFraction 구간의 중앙값 (안정 조건)
   *   ② 아니면 그날 전체 HR 시계열의 하위 lowFraction 구간 중앙값
   *   반환: { bpm, n, lowN, method: 'sleep_low_median'|'day_low_median'|null }
   */
  function deriveRestingHr(hrSamples, options) {
    options = options || {};
    const windows = Array.isArray(options.sleepWindows) ? options.sleepWindows : [];
    const minSamples = options.minSamples > 0 ? Math.floor(options.minSamples) : 5;
    const lowFraction = options.lowFraction > 0 ? options.lowFraction : 0.15;
    const pts = [];
    (hrSamples || []).forEach(function (s) {
      if (!s) return;
      const bpm = s.bpm != null ? s.bpm : (s.value != null ? s.value : s.beatsPerMinute);
      let ts = s.ts != null ? s.ts : (s.t != null ? s.t : null);
      if (ts == null && typeof s.startDate === 'string') ts = Date.parse(s.startDate);
      if (isFiniteNum(bpm) && bpm >= 25 && bpm <= 220 && isFiniteNum(ts)) pts.push({ bpm: bpm, ts: ts });
    });
    function pick(pool, method) {
      if (pool.length < minSamples) return null;
      const sorted = pool.map(function (p) { return p.bpm; }).sort(function (a, b) { return a - b; });
      const k = Math.max(1, Math.ceil(sorted.length * lowFraction));
      return { bpm: Math.round(median(sorted.slice(0, k))), n: pool.length, lowN: k, method: method };
    }
    const sleepPts = windows.length
      ? pts.filter(function (p) {
          for (let i = 0; i < windows.length; i++) {
            const w = windows[i];
            if (w && p.ts >= w.startTs && p.ts <= w.endTs) return true;
          }
          return false;
        })
      : [];
    const fromSleep = pick(sleepPts, 'sleep_low_median');
    if (fromSleep) return fromSleep;
    const fromDay = pick(pts, 'day_low_median');
    if (fromDay) return fromDay;
    return { bpm: null, n: pts.length, lowN: 0, method: null };
  }

  /* 원시 워치 요약 → PulseNote 일일 레코드 (또는 null + reason: 'ok'|'no_rhr'|'no_date'|'unknown_device') */
  function buildDailyRecord(input) {
    input = input || {};
    const platform = input.platform === 'healthkit' ? 'healthkit' : 'health_connect';
    const date = typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : null;
    if (!date) return { record: null, reason: 'no_date' };
    /* RHR(또는 HR 시계열 파생값)이 없으면 레코드 자체를 만들지 않는다 — bpm<=0은 안정 레코드가 아니다 */
    const restingHr = isFiniteNum(input.restingHr) && input.restingHr > 0 ? input.restingHr : null;
    if (restingHr == null) return { record: null, reason: 'no_rhr' };
    const originPackages = (Array.isArray(input.originPackages) ? input.originPackages : []).filter(function (p) { return typeof p === 'string' && p; });
    let device = input.device;
    if (device != null && device !== '') {
      if (!isDeviceSource(device)) return { record: null, reason: 'unknown_device' };
    } else {
      let mapped = null;
      for (let i = 0; i < originPackages.length && !mapped; i++) mapped = mapOrigin(originPackages[i]);
      device = mapped || (platform === 'healthkit' ? 'apple_watch' : 'health_connect');
    }
    const hrSrc = input.restingHrSource === 'derived' ? 'derived' : 'recorded';
    const hrvMetric = input.hrvMetric === 'SDNN' || input.hrvMetric === 'RMSSD' ? input.hrvMetric : hrvMetricFor(device);
    const hrv = medianHrv(input.hrvValues);
    const sleepMinutes = isFiniteNum(input.sleepMinutes) && input.sleepMinutes >= 0 ? Math.round(input.sleepMinutes) : null;
    const steps = isFiniteNum(input.steps) && input.steps >= 0 ? Math.round(input.steps) : null;
    /* 혈압(참고용) — bp 객체 또는 bpValues 배열(같은 날 여러 번 → 중앙값). 없으면 null */
    const bp = (input.bp && bpValidPair(input.bp.systolic, input.bp.diastolic))
      ? { systolic: Math.round(input.bp.systolic), diastolic: Math.round(input.bp.diastolic), count: (isFiniteNum(input.bp.count) && input.bp.count > 0 ? Math.round(input.bp.count) : 1) }
      : summarizeBp(input.bpValues);
    const anchorTs = isFiniteNum(input.anchorTs) ? input.anchorTs : Date.parse(date + 'T07:00:00+09:00');
    const prefix = platform === 'healthkit' ? 'hk' : 'hc';
    const record = {
      id: prefix + '-' + date,
      date: date,
      ts: anchorTs,
      bpm: Math.round(restingHr),
      restingHrSource: hrSrc,
      derivedRestingHr: hrSrc === 'derived' ? Math.round(restingHr) : null,
      rmssd: hrv.value,
      rmssdOk: hrv.value != null,
      hrvMetric: hrvMetric,
      hrvSampleCount: hrv.n,
      hrvWindow: input.hrvWindow === 'overnight' ? 'overnight' : 'any',
      sleep: sleepCategory(sleepMinutes),
      sleepMinutes: sleepMinutes,
      steps: steps,
      bp: bp,
      tags: [],
      memo: '',
      source: platform,
      device: device,
      ok: true,
      quality: 'watch',
      beats: 0,
      isSample: false,
      dedupeKey: prefix + ':' + date,
      provenance: {
        platform: platform,
        originPackages: originPackages.slice(),
        restingHrSource: hrSrc,
        restingHrMethod: input.restingHrMethod || (hrSrc === 'derived' ? 'day_low_median' : 'resting_hr_record'),
        hrSampleCount: isFiniteNum(input.hrSampleCount) ? Math.max(0, Math.round(input.hrSampleCount)) : 0,
        syncedAt: typeof input.syncedAt === 'string' ? input.syncedAt : null,
        appVersion: typeof input.appVersion === 'string' ? input.appVersion : null
      },
      score: 0
    };
    return { record: record, reason: 'ok' };
  }

  /* 원시 샘플의 날짜 키 — 기기 로컬 시간대(분)만큼 이동해 UTC 달력으로 계산(러너 시간대 무관) */
  function watchLocalDate(iso, offsetMinutes) {
    const ms = Date.parse(iso);
    if (!isFiniteNum(ms)) return null;
    return new Date(ms + offsetMinutes * 60000).toISOString().slice(0, 10);
  }
  function watchLocalAnchor(date, hour, offsetMinutes) {
    const p = date.split('-').map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2], hour == null ? 7 : hour, 0, 0, 0) - offsetMinutes * 60000;
  }
  function watchIsWatchSample(s) {
    if (!s) return false;
    if (s.deviceType === 'watch' || s.deviceType === 'fitnessBand' || s.deviceType === 'ring' || s.deviceType === 'chestStrap') return true;
    const pkg = s.sourceId || '';
    const dev = WATCH_ORIGIN_DEVICE[pkg] || mapOrigin(pkg);
    return dev === 'galaxy_watch' || dev === 'garmin' || dev === 'oura_ring';
  }
  /* 수면 세션의 잠든 시간(분) — 단계가 있으면 asleep 계열(light/deep/rem/asleep)만 합산, 없으면 세션 길이 */
  function watchAsleepMinutes(s) {
    if (!s) return 0;
    const stages = Array.isArray(s.stages) ? s.stages : [];
    if (stages.length) {
      let m = 0;
      stages.forEach(function (st) {
        if (!st) return;
        const stg = st.stage;
        const asleep = stg === 'asleep' || stg === 'light' || stg === 'deep' || stg === 'rem' || stg === 'sleeping';
        if (!asleep) return;
        const d = isFiniteNum(st.durationMinutes) ? st.durationMinutes : (Date.parse(st.endDate) - Date.parse(st.startDate)) / 60000;
        if (isFiniteNum(d) && d > 0) m += d;
      });
      return m;
    }
    if (s.sleepState === 'awake' || s.sleepState === 'inBed') return 0;
    return isFiniteNum(s.value) && s.value > 0 ? s.value : 0;
  }

  /*
   * readSamples 원문(healthRate/restingHeartRate/heartRateVariability/sleep/steps 배열) → 일별 레코드 목록.
   *   raw: { heartRate?:[], restingHeartRate?:[], heartRateVariability?:[], sleep?:[], steps?:[] }
   *   options: { today:'YYYY-MM-DD'(기본: 오늘), days=14, utcOffsetMinutes(기본: 런타임 로컬), platform='health_connect', syncedAt, appVersion }
   *   규칙: 같은 날에는 우선순위 출처 1곳만 채택(합산 금지 · 걸음은 출처별 최대 1곳).
   *   반환: { records:[...], skipped:[{date,reason}], stats:{...} }
   */
  function buildDailyRecords(raw, options) {
    options = options || {};
    raw = raw || {};
    const platform = options.platform === 'healthkit' ? 'healthkit' : 'health_connect';
    const offset = isFiniteNum(options.utcOffsetMinutes) ? options.utcOffsetMinutes : -new Date().getTimezoneOffset();
    const days = options.days > 0 ? Math.floor(options.days) : BASELINE_WINDOW_DAYS;
    const todayLocal = watchLocalDate(new Date().toISOString(), offset) || dateStr(new Date());
    const endDate = options.today || todayLocal;
    const startDate = addDays(endDate, -(days - 1));
    const inWindow = function (d) { return d && d >= startDate && d <= endDate; };

    const hr = [];
    (raw.heartRate || []).forEach(function (s) {
      if (!s) return;
      const ts = Date.parse(s.startDate != null ? s.startDate : s.endDate);
      const d = watchLocalDate(s.startDate != null ? s.startDate : s.endDate, offset);
      const bpm = isFiniteNum(s.value) ? s.value : (isFiniteNum(s.bpm) ? s.bpm : null);
      if (!inWindow(d) || !isFiniteNum(ts) || !isFiniteNum(bpm)) return;
      hr.push({ date: d, ts: ts, bpm: bpm, pkg: s.sourceId || s.sourceName || '', watch: watchIsWatchSample(s) });
    });
    const rhr = [];
    (raw.restingHeartRate || []).forEach(function (s) {
      if (!s) return;
      const ts = Date.parse(s.startDate != null ? s.startDate : s.endDate);
      const d = watchLocalDate(s.startDate != null ? s.startDate : s.endDate, offset);
      const bpm = isFiniteNum(s.value) ? s.value : null;
      if (!inWindow(d) || !isFiniteNum(ts) || !isFiniteNum(bpm) || bpm <= 0) return;
      rhr.push({ date: d, ts: ts, bpm: bpm, pkg: s.sourceId || s.sourceName || '', watch: watchIsWatchSample(s) });
    });
    const hrvS = [];
    (raw.heartRateVariability || []).forEach(function (s) {
      if (!s) return;
      const ts = Date.parse(s.startDate != null ? s.startDate : s.endDate);
      const d = watchLocalDate(s.startDate != null ? s.startDate : s.endDate, offset);
      const v = isFiniteNum(s.value) ? s.value : null;
      if (!inWindow(d) || !isFiniteNum(ts) || !isFiniteNum(v) || v <= 0) return;
      hrvS.push({ date: d, ts: ts, value: v, pkg: s.sourceId || s.sourceName || '', watch: watchIsWatchSample(s) });
    });
    const sleepS = [];
    (raw.sleep || []).forEach(function (s) {
      if (!s) return;
      const endIso = s.endDate != null ? s.endDate : s.startDate;
      const startTs = Date.parse(s.startDate);
      const endTs = Date.parse(endIso);
      const d = watchLocalDate(endIso, offset); // 기상일 귀속
      if (!inWindow(d) || !isFiniteNum(endTs)) return;
      const minutes = watchAsleepMinutes(s);
      if (!(minutes > 0)) return;
      sleepS.push({ date: d, startTs: isFiniteNum(startTs) ? startTs : endTs, endTs: endTs, minutes: minutes, pkg: s.sourceId || s.sourceName || '', watch: watchIsWatchSample(s) });
    });
    const stepsS = [];
    (raw.steps || []).forEach(function (s) {
      if (!s) return;
      const iso = s.startDate != null ? s.startDate : s.endDate;
      const d = watchLocalDate(iso, offset);
      const count = isFiniteNum(s.value) ? s.value : null;
      if (!inWindow(d) || !isFiniteNum(count) || count <= 0) return;
      stepsS.push({ date: d, count: count, pkg: s.sourceId || s.sourceName || '', watch: watchIsWatchSample(s) });
    });
    /* 혈압 샘플 — 플러그인이 주는 systolic/diastolic(mmHg). 같은 날 여러 번이면 각각 중앙값으로 요약(참고용) */
    const bpS = [];
    (raw.bloodPressure || []).forEach(function (s) {
      if (!s) return;
      const iso = s.startDate != null ? s.startDate : s.endDate;
      const d = watchLocalDate(iso, offset);
      const sys = isFiniteNum(s.systolic) ? s.systolic : (isFiniteNum(s.value) ? s.value : null);
      const dia = isFiniteNum(s.diastolic) ? s.diastolic : null;
      if (!inWindow(d) || !bpValidPair(sys, dia)) return;
      const ts = Date.parse(iso);
      bpS.push({ date: d, ts: isFiniteNum(ts) ? ts : 0, systolic: sys, diastolic: dia, pkg: s.sourceId || s.sourceName || '', watch: watchIsWatchSample(s) });
    });

    const dates = [];
    const seen = {};
    [hr, rhr, hrvS, sleepS, stepsS, bpS].forEach(function (arr) {
      arr.forEach(function (e) { if (!seen[e.date]) { seen[e.date] = 1; dates.push(e.date); } });
    });
    dates.sort();

    const records = [];
    const skipped = [];
    const stats = { dates: dates.length, received: 0, recordedRhrDays: 0, derivedRhrDays: 0, hrvDays: 0, sleepDays: 0, stepsDays: 0, bpDays: 0, noRhrDays: 0, unknownDeviceDays: 0 };

    dates.forEach(function (d) {
      /* 그날의 우선 출처 1곳: 워치 샘플 → 샘플 수 많은 출처 → 패키지명 정렬 */
      const scoreByPkg = {};
      const addScore = function (pkg, watch) {
        if (!scoreByPkg[pkg]) scoreByPkg[pkg] = { pkg: pkg, watch: !!watch, n: 0 };
        if (watch) scoreByPkg[pkg].watch = true;
        scoreByPkg[pkg].n++;
      };
      [hr, rhr, hrvS, sleepS].forEach(function (arr) {
        arr.forEach(function (e) { if (e.date === d) addScore(e.pkg, e.watch); });
      });
      const pkgs = Object.keys(scoreByPkg).sort(function (a, b) {
        const A = scoreByPkg[a], B = scoreByPkg[b];
        if (A.watch !== B.watch) return A.watch ? -1 : 1;
        if (A.n !== B.n) return B.n - A.n;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      const primaryPkg = pkgs.length ? pkgs[0] : '';
      const onDate = function (arr) { return arr.filter(function (e) { return e.date === d; }); };
      const byPkg = function (arr, pkg) { return arr.filter(function (e) { return e.date === d && (e.pkg === pkg || (!pkg && !e.pkg)); }); };

      /* 수면 세션(주 출처 → 없으면 그날 세션 전체) — 기상 시각·수면 창은 파생 RHR·hrvWindow에 쓴다 */
      let sleepToday = byPkg(sleepS, primaryPkg);
      if (!sleepToday.length) sleepToday = onDate(sleepS);
      const sleepMinutes = sleepToday.length ? Math.round(sleepToday.reduce(function (s, e) { return s + e.minutes; }, 0)) : null;
      const windows = sleepToday.map(function (e) { return { startTs: e.startTs, endTs: e.endTs }; });
      const latestSleepEnd = sleepToday.reduce(function (m, e) { return Math.max(m, e.endTs); }, -Infinity);

      /* RHR: 직접 기록 우선, 없으면 HR 시계열 파생(derived) */
      const rhrToday = byPkg(rhr, primaryPkg).sort(function (a, b) { return a.ts - b.ts; });
      const hrToday = byPkg(hr, primaryPkg);
      let restingHr = null, restingHrSource = 'recorded', restingHrMethod = 'resting_hr_record', derived = null;
      let rhrTs = null;
      if (rhrToday.length) {
        const last = rhrToday[rhrToday.length - 1];
        restingHr = last.bpm; rhrTs = last.ts;
      } else if (hrToday.length) {
        const der = deriveRestingHr(hrToday, { sleepWindows: windows });
        if (der.bpm != null) {
          restingHr = der.bpm; restingHrSource = 'derived'; restingHrMethod = der.method; derived = der.bpm;
        }
      }

      /* HRV — 그날 샘플 중앙값, 수면 창 안 비율(>=50%)로 overnight 태그 */
      const hrvToday = byPkg(hrvS, primaryPkg);
      const hrvValues = hrvToday.map(function (e) { return e.value; });
      const inSleep = windows.length ? hrvToday.filter(function (e) {
        for (let i = 0; i < windows.length; i++) if (e.ts >= windows[i].startTs && e.ts <= windows[i].endTs) return true;
        return false;
      }).length : 0;
      const hrvWindow = hrvToday.length && inSleep / hrvToday.length >= 0.5 ? 'overnight' : 'any';

      /* 걸음 — 출처별 합산 후 최대 1곳만 채택(합산 금지) */
      const stepByPkg = {};
      stepsS.forEach(function (e) { if (e.date === d) stepByPkg[e.pkg] = (stepByPkg[e.pkg] || 0) + e.count; });
      let steps = null;
      Object.keys(stepByPkg).sort(function (a, b) { return stepByPkg[b] - stepByPkg[a] || (a < b ? -1 : 1); }).forEach(function (pkg) {
        if (steps == null) steps = stepByPkg[pkg];
      });

      const anchorTs = isFiniteNum(latestSleepEnd) ? latestSleepEnd
        : (rhrTs != null ? rhrTs : watchLocalAnchor(d, 7, offset));
      const originPackages = Array.from(new Set(pkgs.concat(Object.keys(stepByPkg))));
      const input = {
        platform: platform, date: d, anchorTs: anchorTs, originPackages: originPackages,
        restingHr: restingHr, restingHrSource: restingHrSource, restingHrMethod: restingHrMethod,
        hrSampleCount: hrToday.length,
        hrvValues: hrvValues, hrvMetric: hrvMetricFor(mapOrigin(primaryPkg) || (platform === 'healthkit' ? 'apple_watch' : 'health_connect')),
        hrvWindow: hrvWindow, sleepMinutes: sleepMinutes, steps: steps,
        bpValues: onDate(bpS),
        syncedAt: options.syncedAt, appVersion: options.appVersion
      };
      if (primaryPkg) input.device = mapOrigin(primaryPkg) || (platform === 'healthkit' ? 'apple_watch' : 'health_connect');
      else if (platform === 'healthkit') input.device = 'apple_watch';
      else input.device = 'health_connect';
      const built = buildDailyRecord(input);
      if (!built.record) {
        skipped.push({ date: d, reason: built.reason });
        if (built.reason === 'no_rhr') stats.noRhrDays++;
        else if (built.reason === 'unknown_device') stats.unknownDeviceDays++;
        return;
      }
      stats.received++;
      if (restingHrSource === 'derived') stats.derivedRhrDays++; else stats.recordedRhrDays++;
      if (built.record.rmssdOk) stats.hrvDays++;
      if (built.record.sleepMinutes != null) stats.sleepDays++;
      if (built.record.steps != null) stats.stepsDays++;
      if (built.record.bp != null) stats.bpDays++;
      records.push(built.record);
    });

    return { records: records, skipped: skipped, stats: stats };
  }

  /* 같은 날짜·플랫폼은 1건으로 upsert — 기존 사용자 입력(태그·메모·id) 보존 */
  function mergeDailyRecord(records, rec) {
    const list = Array.isArray(records) ? records.slice() : [];
    if (!rec) return { records: list, action: 'none', record: null };
    const key = rec.dedupeKey || rec.id || '';
    let idx = -1;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r) continue;
      if (key && ((r.dedupeKey && r.dedupeKey === key) || r.id === rec.id)) { idx = i; break; }
      if (!key && r.date === rec.date && r.source === rec.source && r.device === rec.device) { idx = i; break; }
    }
    if (idx >= 0) {
      const prev = list[idx];
      const next = Object.assign({}, rec, {
        id: prev.id || rec.id,
        tags: Array.isArray(prev.tags) ? prev.tags.slice() : (rec.tags || []).slice(),
        memo: typeof prev.memo === 'string' ? prev.memo : (rec.memo || ''),
        score: prev.score || 0
      });
      /* v1.3.2: 새 동기화에 혈압이 비어 있으면 이전에 받아 둔 혈압을 보존한다 */
      if (next.bp == null && prev.bp != null) next.bp = prev.bp;
      list[idx] = next;
      return { records: list, action: 'update', record: next };
    }
    list.push(rec);
    list.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return { records: list, action: 'insert', record: rec };
  }

  /* 같은 기기에서 HRV 지표가 바뀌었는지(RMSSD ↔ SDNN) — 바뀌면 재보정 트리거 */
  function isHrvMetricSwitch(prevRec, newRec) {
    if (!prevRec || !newRec) return false;
    if (recordSource(prevRec) !== recordSource(newRec)) return false;
    if (prevRec.rmssdOk === false || prevRec.rmssd == null) return false;
    const a = prevRec.hrvMetric || HRV_DEFAULT_METRIC;
    const b = newRec.hrvMetric || HRV_DEFAULT_METRIC;
    return a !== b;
  }

  function isWatchRecord(r) {
    return !!r && r.isSample !== true && (r.source === 'health_connect' || r.source === 'healthkit' || r.quality === 'watch');
  }

  const Watch = {
    PLATFORMS: WATCH_PLATFORMS,
    ORIGIN_DEVICE: WATCH_ORIGIN_DEVICE,
    buildDailyRecord: buildDailyRecord,
    buildDailyRecords: buildDailyRecords,
    deriveRestingHr: deriveRestingHr,
    sleepCategory: sleepCategory,
    mapOrigin: mapOrigin,
    medianHrv: medianHrv,
    bpValidPair: bpValidPair,
    summarizeBp: summarizeBp,
    bpText: bpText,
    bpContext: bpContext,
    mergeDailyRecord: mergeDailyRecord,
    hrvMetricFor: hrvMetricFor,
    isHrvMetricSwitch: isHrvMetricSwitch,
    isWatchRecord: isWatchRecord,
    asleepMinutes: watchAsleepMinutes
  };

  root.PulseCore = {
    version: '1.3.3',
    PPG: PPG,
    Engine: Engine,
    Baseline: Baseline,
    Watch: Watch,
    date: { addDays: addDays, parseDate: parseDate, dateStr: dateStr }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
