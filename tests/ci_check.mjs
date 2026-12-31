#!/usr/bin/env node
/*
 * PulseNote v1.1.1 — GitHub Actions CI 경량 검증 (의존성 0, 수 초 내 완료).
 *
 * 1) js/core-engine.js 순수 단위 검증 (vm 샌드박스 — DOM·localStorage 없이 실행)
 *    - 데모 파형 → BPM/HRV/안정/perf
 *    - 신호 품질 게이트(저관류 perf < 0.005 차단)
 *    - 실기기 119 BPM 재현(감지 13·유효 7) 차단
 *    - 개인 기준선: computePersonalBaseline · compareToBaseline · 기기 변경 재보정 · SDNN 분리
 * 2) 정적 스캔
 *    - 금지 의료 문구 0건 (필수 비의료 고지 문장 제외)
 *    - '임상'/clinical 오인 표현 0건
 *    - 식약처 지침서 공식 명칭(지침서-0091-03, 2026-02-12 개정) · 구 명칭 잔존 0건
 *    - 신호 세기(perf) 표시 배선 · 민감정보 패턴 0건
 * 3) v1.2 소비자 UX · 60초 모드 · {t, r} 로그 내보내기 · 14일 기준선 온보딩
 *    - 60초 데모 파형도 기존 품질 게이트와 호환(안정 · 저관류 차단)
 *    - 측정 가이드 3줄 · 원탭 재시도 · 30/60초 토글 · 측정 로그 저장(로컬 JSON) · <details> 온보딩
 *    - 비의료 표현 유지(「간이 RMSSD 추정」 + 상대 기준선 %) · sw.js 캐시 pulsenote-v6
 * 4) v1.2.1 실기기 실측 버그 수정
 *    - 선두 r<=1 워밍업 프레임 트림(trimmedHead · 안전 한도 90프레임/20샘플 보존)
 *    - 완료 측정 최종 품질: 게이트 통과·비안정 → 실시간 measuring · 완료(final) fair(양호)
 *    - 앱 배선(final:true · 로그 메타 trimmedHead · 1.2.1 버전) · 토스트 z-index 최상단·안전 여백
 * 5) v1.3.0 Android 워치 연동 MVP (Health Connect)
 *    - 기기 소스 정합성: 미지 device 차단(unknown) · garmin/health_connect 등록 · RMSSD/SDNN 분리
 *    - PulseCore.Watch: buildDailyRecord · buildDailyRecords · deriveRestingHr · mergeDailyRecord
 *    - 삼성헬스 시나리오(HRV=0, restingHR=0, HR 시계열+Sleep+Steps만 존재) → HR 파생 RHR로 14일 기준선 정상
 *    - js/health-sync.js: 웹 비활성 안전성(플러그인 호출 0) · 모의 Health Connect 14일 동기화 흐름
 *    - 정책 문구(건강관리/웰니스 개인 추적 전용 · 보험 인수·신용·고용 판단 미사용) · 권한 5개
 * 6) v1.3.2 Health Connect 혈압 읽기(READ_BLOOD_PRESSURE) — 비의료 참고용
 *    - 읽기 6권한(혈압 1개만 추가) · 쓰기 0 · bloodPressure 타입 확인 · 하루 여러 번 → 중앙값 · bp:{systolic,diastolic,count}
 *    - mergeDailyRecord 혈압 보존 · 범위 밖 샘플 제외 · bpText/bpContext 참고 요약(금지 해석 표현 0)
 *    - 모의 Health Connect 14일(혈압 포함): lastCounts.bloodPressure · watchSync.bpDays · 설정 카드 `혈압 N` · 홈 `혈압 N/M mmHg (참고)`
 *    - 테스트 요약: 혈압 건수만 (실제 mmHg 수치 없음) · 패치 스크립트/매니페스트/사유서/개인정보처리방침 · pulsenote-v9
 * 7) v1.3.3 홈 UX·오타 수정
 *    - 심박 0·걸음 14만 수신(no_rhr 스킵)에서도 홈 워치 카드 rawOnlyText('걸음 14 · 심박 대기 중') · 점수·기준선 불변
 *    - 버튼 라벨 watchConnected('지금 동기화') · 탭 시 '동기화 완료 · 심박 N · 수면 N · 걸음 N · 혈압 N' 토스트
 *    - 오타 2건(zhealth→healthdata · 데이터과→데이터와) 0건 · pulsenote-v10 · 버전 1.3.3
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log("PASS  " + name);
  } else {
    failures.push(name);
    const d = detail === undefined ? "" : "  — " + JSON.stringify(detail).slice(0, 500);
    console.log("FAIL  " + name + d);
  }
  return !!cond;
}

/* ======================================================================
 * 1. 순수 코어 로드 + 단위 검증
 * ==================================================================== */
const coreCode = read("js/core-engine.js");
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(coreCode, sandbox, { filename: "js/core-engine.js" });
const C = sandbox.PulseCore;

check(
  "core-engine.js 로드 → PulseCore API(PPG·Engine·Baseline)",
  !!C && !!C.PPG && !!C.Engine && !!C.Baseline &&
    typeof C.PPG.analyze === "function" && typeof C.PPG.generateDemo === "function" &&
    typeof C.Baseline.computePersonalBaseline === "function" &&
    typeof C.Baseline.compareToBaseline === "function" &&
    typeof C.Baseline.recalibrationBaseline === "function",
  C ? Object.keys(C) : null
);

/* 데모 파형 → 같은 파이프라인: 67 BPM · 53 ms · 안정 · perf 숫자 */
const demo = C.PPG.generateDemo({ seconds: 30, seed: 20261230 });
const demoRes = C.PPG.analyze(demo, { windowMs: 30000, endT: 30000 });
check(
  "데모 PPG: BPM 60~74 · RMSSD 20~90 · 안정 · perf 숫자(≥ 0.005)",
  demoRes.ok === true && demoRes.bpm >= 60 && demoRes.bpm <= 74 &&
    demoRes.rmssd >= 20 && demoRes.rmssd <= 90 &&
    demoRes.quality === "stable" && /안정/.test(demoRes.qualityLabel) &&
    typeof demoRes.perf === "number" && demoRes.perf >= 0.005,
  { bpm: demoRes.bpm, rmssd: demoRes.rmssd, quality: demoRes.quality, perf: demoRes.perf }
);

/* 신호 품질 게이트 — 관류(perf) < 0.005 저관류 차단 */
const demoMean = demo.reduce((s, p) => s + p.r, 0) / demo.length;
const lowPerf = demo.map((p) => ({ t: p.t, r: demoMean + (p.r - demoMean) * 0.05, g: p.g, b: p.b }));
const lowRes = C.PPG.analyze(lowPerf, { windowMs: 30000, endT: 30000 });
check(
  "신호 품질 게이트: 저관류(perf < 0.005) → unstable 차단",
  typeof lowRes.perf === "number" && lowRes.perf < 0.005 && lowRes.ok === false && lowRes.quality === "unstable",
  { perf: lowRes.perf, ok: lowRes.ok, quality: lowRes.quality }
);

/* 실기기 버그 재현(2026-12-30: 감지 13회 · 유효 간격 7개 · 119 BPM) → unstable 차단 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const base = 0.495, d = 0.052;
const rr = [base + d, base - d, base + d, base - d, base + d, base - d, base];
const beats = [1.0];
for (const x of rr) beats.push(beats[beats.length - 1] + x);
for (const t of [8.0, 13.0, 18.0, 23.0, 29.0]) beats.push(t);
const sfreq = 30, n = 901, dc = 170, acdc = 0.02, noise = 0.5, rng = mulberry32(20261230);
const raw = new Float64Array(n);
for (let i = 0; i < n; i++) {
  const tt = i / sfreq;
  let s = 0;
  for (let k = beats.length - 1; k >= 0; k--) {
    const tau = tt - beats[k];
    if (tau > 1.0) break;
    if (tau < -0.05) continue;
    if (tau >= 0) {
      const a = (tau - 0.16) / 0.085, b = (tau - 0.40) / 0.10;
      s += Math.exp(-a * a) + 0.32 * Math.exp(-b * b);
    }
  }
  raw[i] = s;
}
let m = 0;
for (let i = 0; i < n; i++) m += raw[i];
m /= n;
let ss = 0;
for (let i = 0; i < n; i++) { const x = raw[i] - m; ss += x * x; }
const scale = (acdc * dc) / Math.sqrt(ss / n);
const bugSamples = new Array(n);
for (let i = 0; i < n; i++) {
  const tt = i / sfreq;
  const drift = 0.8 * Math.sin(2 * Math.PI * 0.05 * tt + 0.4);
  const v = dc + (raw[i] - m) * scale + drift + (rng() + rng() + rng() - 1.5) * noise;
  const r = Math.max(0, Math.min(255, Math.round(v)));
  bugSamples[i] = { t: (i * 1000) / sfreq, r: r, g: Math.round(0.52 * dc + 0.01), b: Math.round(0.36 * dc) };
}
const bug = C.PPG.analyze(bugSamples, { fs: 30, windowMs: 30000, endT: 30000 });
check(
  "실기기 119 BPM 재현(감지 13·유효 7) → unstable · 재측정 차단",
  bug.beats === 13 && bug.validIntervals === 7 && bug.ok === false &&
    bug.quality === "unstable" && /재측정/.test(bug.qualityLabel),
  { beats: bug.beats, validIntervals: bug.validIntervals, bpm: bug.bpm, quality: bug.quality, label: bug.qualityLabel }
);

/* v1.2.1 실기기 실측 버그 1 — 선두 r<=1 워밍업 프레임 트림 (합성 재현) */
const head6 = [0, 1, 2, 3, 4, 5].map((i) => ({ t: (i * 1000) / 30, r: 0 }));
const demoShift = demo.map((p) => ({ t: p.t + 200, r: p.r, g: p.g, b: p.b }));
const withHead = head6.concat(demoShift);
const headRes = C.PPG.analyze(withHead, { windowMs: 30000, endT: 30000, final: true });
check(
  "v1.2.1 선두 r<=1 워밍업 6프레임 트림: trimmedHead 6 · trimmedHeadMs 200 · 데모 결과(안정) 유지",
  headRes.trimmedHead === 6 && headRes.trimmedHeadMs === 200 && headRes.ok === true &&
    headRes.quality === "stable" && headRes.bpm >= 60 && headRes.bpm <= 74 &&
    headRes.rmssd >= 20 && headRes.rmssd <= 90,
  { trimmedHead: headRes.trimmedHead, trimmedHeadMs: headRes.trimmedHeadMs, bpm: headRes.bpm, rmssd: headRes.rmssd, quality: headRes.quality }
);
const noHeadRes = C.PPG.analyze(demo, { windowMs: 30000, endT: 30000, final: true });
check(
  "v1.2.1 선두가 정상 신호면 트림 0(무변화): demo trimmedHead 0 · stable",
  noHeadRes.trimmedHead === 0 && noHeadRes.trimmedHeadMs === 0 && noHeadRes.quality === "stable",
  { trimmedHead: noHeadRes.trimmedHead, quality: noHeadRes.quality }
);
const allDark = new Array(900).fill(0).map((_, i) => ({ t: (i * 1000) / 30, r: 0 }));
const darkRes = C.PPG.analyze(allDark, { windowMs: 30000, endT: 30000, final: true });
check(
  "v1.2.1 트림 안전 한도: 전부 r=0인 900샘플 → 최대 90프레임만 트림 · ok=false(too_dark)",
  darkRes.trimmedHead === 90 && darkRes.trimmedHeadMs === 3000 && darkRes.ok === false &&
    darkRes.reason === "too_dark" && darkRes.quality === "check",
  { trimmedHead: darkRes.trimmedHead, trimmedHeadMs: darkRes.trimmedHeadMs, ok: darkRes.ok, reason: darkRes.reason, quality: darkRes.quality }
);

/* v1.2.1 실기기 실측 버그 2 — 완료 측정 최종 품질(측정 중 → 양호). 간헐적 긴 RR 2개로 게이트 통과·cvAll 상승 재현 */
const irrBeats = [0.5];
let irrK = 0;
const rngIrr = mulberry32(20261231);
while (irrBeats[irrBeats.length - 1] < 29.5) {
  let rr = 0.70 + (rngIrr() - 0.5) * 0.03;
  if (irrK === 8 || irrK === 21) rr = 1.30;
  irrBeats.push(irrBeats[irrBeats.length - 1] + rr);
  irrK++;
}
const irrN = 901, irrDc = 170, irrRaw = new Float64Array(irrN);
for (let i = 0; i < irrN; i++) {
  const tt = i / 30;
  let s = 0;
  for (let k = irrBeats.length - 1; k >= 0; k--) {
    const tau = tt - irrBeats[k];
    if (tau > 1.0) break;
    if (tau < -0.05) continue;
    if (tau >= 0) {
      const a = (tau - 0.16) / 0.085, b = (tau - 0.40) / 0.10;
      s += Math.exp(-a * a) + 0.32 * Math.exp(-b * b);
    }
  }
  irrRaw[i] = s;
}
let irrM = 0;
for (let i = 0; i < irrN; i++) irrM += irrRaw[i];
irrM /= irrN;
let irrSs = 0;
for (let i = 0; i < irrN; i++) { const x = irrRaw[i] - irrM; irrSs += x * x; }
const irrScale = (0.03 * irrDc) / Math.sqrt(irrSs / irrN);
const irrSamples = new Array(irrN);
for (let i = 0; i < irrN; i++) {
  const tt = i / 30;
  const drift = 0.8 * Math.sin(2 * Math.PI * 0.05 * tt + 0.4);
  const v = irrDc + (irrRaw[i] - irrM) * irrScale + drift + (rngIrr() + rngIrr() + rngIrr() - 1.5) * 0.5;
  irrSamples[i] = { t: (i * 1000) / 30, r: Math.max(0, Math.min(255, v)) };
}
const irrLive = C.PPG.analyze(irrSamples, { windowMs: 30000, endT: 30000 });
const irrFinal = C.PPG.analyze(irrSamples, { windowMs: 30000, endT: 30000, final: true });
check(
  "v1.2.1 완료 측정 최종 품질: 게이트 통과·비안정 → 실시간 measuring · 완료(final) fair(양호) · ok 유지",
  irrLive.ok === true && irrLive.quality === "measuring" && irrLive.qualityLabel === "측정 중" &&
    irrFinal.ok === true && irrFinal.quality === "fair" && irrFinal.qualityLabel === "양호" &&
    irrFinal.quality !== "measuring" && irrFinal.bpm === irrLive.bpm && irrFinal.validIntervals >= 15,
  { live: { ok: irrLive.ok, q: irrLive.quality, label: irrLive.qualityLabel, bpm: irrLive.bpm },
    final: { ok: irrFinal.ok, q: irrFinal.quality, label: irrFinal.qualityLabel, bpm: irrFinal.bpm, valid: irrFinal.validIntervals } }
);

/* v1.1 개인 기준선 정규화 — 14일 · 변화율(%) · 기기 변경 재보정 · SDNN 분리 */
const B = C.Baseline;
const today = "2026-12-30";
const R = (date, bpm, rmssd, extra) =>
  Object.assign({ date: date, ts: Date.parse(date + "T08:00:00Z"), bpm: bpm, rmssd: rmssd, sleep: "ok", tags: [] }, extra || {});

const r1 = [
  R("2026-12-25", 60, 50, { device: "phone_ppg" }),
  R("2026-12-26", 60, 50, { device: "phone_ppg" }),
  R("2026-12-28", 60, 50, { device: "phone_ppg" })
];
const b1 = B.computePersonalBaseline(r1, "phone_ppg", { today: today });
const c1 = B.compareToBaseline({ bpm: 66, rmssd: 55, device: "phone_ppg" }, b1);
check(
  "computePersonalBaseline: 같은 기기 안정 3회 → ready · 14일 · 평균 60/50 · 진행 3/3",
  b1.state === "ready" && b1.n === 3 && b1.windowDays === 14 && b1.progress === "3/3" &&
    b1.bpm.mean === 60 && b1.hrv.mean === 50 && b1.hrvN === 3,
  { state: b1.state, n: b1.n, prog: b1.progress, mean: b1.bpm.mean, hrv: b1.hrv.mean, windowDays: b1.windowDays }
);
check(
  "compareToBaseline: 66/55 → deltaPct +10.0% · hrvDeltaPct +10.0% · elevated",
  c1.ready === true && c1.deltaPct === 10.0 && c1.hrvDeltaPct === 10.0 && c1.status === "elevated" && /상승/.test(c1.label),
  { ready: c1.ready, deltaPct: c1.deltaPct, hrvDeltaPct: c1.hrvDeltaPct, status: c1.status, label: c1.label }
);

const r2 = r1.concat([R("2026-12-29", 140, 10, { device: "phone_ppg", ok: false })]);
const b2 = B.computePersonalBaseline(r2, "phone_ppg", { today: today });
check(
  "개인 기준선: unstable(ok=false) 측정값 제외",
  b2.n === 3 && b2.bpm.mean === 60 && b2.hrv.mean === 50 && b2.skippedUnstable === 1,
  { n: b2.n, mean: b2.bpm.mean, skipped: b2.skippedUnstable }
);

const r3 = r2.concat([R("2026-12-29", 66, 45, { device: "oura_ring" })]);
const b3phone = B.computePersonalBaseline(r3, "phone_ppg", { today: today });
const b3oura = B.computePersonalBaseline(r3, "oura_ring", { today: today, windowDays: 7 });
const c3 = B.compareToBaseline({ bpm: 67, rmssd: 46, device: "oura_ring" }, b3phone, { recalibrationBaseline: b3oura });
check(
  "기기 변경 → 새 기기 기준 자동 분리·재보정(7일·최소 3회) · 이전 기기 기준 비교는 recalibrating",
  b3phone.state === "ready" && b3oura.state === "calibrating" && b3oura.n === 1 &&
    b3oura.progress === "1/3" && b3oura.windowDays === 7 &&
    c3.status === "recalibrating" && c3.badge === "recalibrating" && c3.deltaPct === null &&
    c3.progress === "1/3" && c3.remaining === 2 && /재보정/.test(c3.label),
  { b3oura: { state: b3oura.state, n: b3oura.n, prog: b3oura.progress, windowDays: b3oura.windowDays },
    c3: { status: c3.status, deltaPct: c3.deltaPct, progress: c3.progress, remaining: c3.remaining, label: c3.label } }
);

/* 이기종 절대값 차이(폰 55 ms · 오우라 45 ms) → 각 기기 기준 변화율(%) 정상 */
const r4 = [
  R("2026-12-24", 62, 55, { device: "phone_ppg" }),
  R("2026-12-25", 62, 55, { device: "phone_ppg" }),
  R("2026-12-26", 62, 55, { device: "phone_ppg" }),
  R("2026-12-27", 58, 45, { device: "oura_ring" }),
  R("2026-12-28", 58, 45, { device: "oura_ring" }),
  R("2026-12-29", 58, 45, { device: "oura_ring" })
];
const bp = B.computePersonalBaseline(r4, "phone_ppg", { today: today });
const bo = B.computePersonalBaseline(r4, "oura_ring", { today: today });
const cp = B.compareToBaseline({ bpm: 62, rmssd: 60.5, device: "phone_ppg" }, bp);
const co = B.compareToBaseline({ bpm: 58, rmssd: 49.5, device: "oura_ring" }, bo);
check(
  "이기종 절대값(폰 55 ms vs 오우라 45 ms)에도 각 기기 기준 HRV change +10.0%",
  cp.hrvDeltaPct === 10.0 && co.hrvDeltaPct === 10.0 && cp.deltaPct === 0.0 && co.deltaPct === 0.0 &&
    cp.status === "normal" && co.status === "normal",
  { cp: cp.hrvDeltaPct, co: co.hrvDeltaPct, statusP: cp.status, statusO: co.status }
);

/* SDNN은 RMSSD 기준선에 섞지 않음 · 레거시 phone_ppg 호환 · 기기 소스 7종(phone_ppg·galaxy_watch·apple_watch·oura_ring·garmin·health_connect·manual) */
const sdn = [
  R("2026-12-25", 60, 50, { device: "manual", hrvMetric: "SDNN" }),
  R("2026-12-26", 60, 50, { device: "manual" }),
  R("2026-12-27", 60, 50, { device: "manual" })
];
const bs = B.computePersonalBaseline(sdn, "manual", { today: today });
const legacy = [R("2026-12-24", 60, 50), R("2026-12-25", 60, 50), R("2026-12-26", 60, 50)];
const bl = B.computePersonalBaseline(legacy, "phone_ppg", { today: today });
check(
  "SDNN 분리(hrvN 2/3) · 레거시 기본 phone_ppg 호환 · 기기 소스 7종",
  bs.n === 3 && bs.hrvN === 2 &&
    bl.n === 3 && bl.state === "ready" && B.recordSource(legacy[0]) === "phone_ppg" &&
    JSON.stringify(B.DEVICE_SOURCES.map((x) => x.id)) ===
      JSON.stringify(["phone_ppg", "galaxy_watch", "apple_watch", "oura_ring", "garmin", "health_connect", "manual"]),
  { sdn: { n: bs.n, hrvN: bs.hrvN }, legacy: { n: bl.n, state: bl.state, src: B.recordSource(legacy[0]) },
    devices: B.DEVICE_SOURCES.map((x) => x.id) }
);

/* ======================================================================
 * 2. 정적 스캔 — 금지 의료 문구 · 임상 오인 표현 · 공식 명칭 · perf 배선
 * ==================================================================== */
const NOTICE = "본 앱은 비의료 건강관리(웰니스) 참고용이며, 질병의 진단·치료·예방을 목적으로 하지 않습니다.";
const FORBIDDEN = ["진단", "치료", "예방", "부정맥", "고혈압", "저혈압", "당뇨", "질환", "질병", "약물", "복용", "조절", "판정", "의심", "위험", "처방"];
const FILES = ["index.html", "js/core-engine.js", "js/store.js", "js/health-sync.js", "js/charts.js", "js/app.js", "sw.js", "manifest.webmanifest", "privacypolicy.html", "README.md", "android-shell/README.md"];
const srcMap = {};
for (const f of FILES) srcMap[f] = read(f);

const forbiddenHits = {};
for (const f of FILES) {
  const stripped = srcMap[f].split(NOTICE).join(" ");
  const hits = FORBIDDEN.filter((t) => stripped.includes(t));
  if (hits.length) forbiddenHits[f] = hits;
}
check("금지 의료 문구 0건 (프로덕션 파일 · 필수 고지 문장 제외)", Object.keys(forbiddenHits).length === 0, forbiddenHits);

const clinicalHits = {};
for (const f of FILES) {
  const hits = [];
  if (/임상/.test(srcMap[f])) hits.push("임상");
  if (/clinical/i.test(srcMap[f])) hits.push("clinical");
  if (hits.length) clinicalHits[f] = hits;
}
check("'임상'/clinical 오인 표현 0건 (프로덕션 파일)", Object.keys(clinicalHits).length === 0, clinicalHits);

const OFFICIAL = "의료기기와 개인용 건강관리제품(웰니스) 판단기준";
const OLD = "의료기기와 개인용 건강관리(웰니스) 제품 판단기준";
check(
  "식약처 지침서 공식 명칭 교정(README·app.js): 「" + OFFICIAL + "」· 지침서-0091-03 · 2026-02-12",
  srcMap["README.md"].includes(OFFICIAL) && srcMap["README.md"].includes("지침서-0091-03") && srcMap["README.md"].includes("2026-02-12") &&
    srcMap["js/app.js"].includes(OFFICIAL) && srcMap["js/app.js"].includes("지침서-0091-03") && srcMap["js/app.js"].includes("2026-02-12"),
  { readme: srcMap["README.md"].includes(OFFICIAL), app: srcMap["js/app.js"].includes(OFFICIAL) }
);
const oldHits = FILES.filter((f) => srcMap[f].includes(OLD));
check("구 명칭 「…건강관리(웰니스) 제품 판단기준」 잔존 0건", oldHits.length === 0, oldHits);

check(
  "신호 세기(perf) 표시 배선: app.js(toFixed(4)·기준 ≥ 0.005·result-perf) + index.html(#m-live-perf)",
  srcMap["js/app.js"].includes("신호 세기(perf)") && srcMap["js/app.js"].includes("toFixed(4)") &&
    srcMap["js/app.js"].includes("기준 ≥ 0.005") && srcMap["js/app.js"].includes("result-perf") &&
    srcMap["index.html"].includes("m-live-perf"),
  null
);

/* ---------- v1.2 — 60초 모드(코어 품질 게이트 호환) · 측정 가이드 · 재시도 · {t, r} 로그 · 14일 온보딩 ---------- */
const demo60 = C.PPG.generateDemo({ seconds: 60, seed: 20261230 });
const res60 = C.PPG.analyze(demo60, { windowMs: 60000, endT: 60000 });
check(
  "v1.2 60초 모드(코어 호환): 데모 60초 → BPM 60~74 · RMSSD 20~90 · 안정 · perf ≥ 0.005 · 유효 간격 30+",
  demo60.length >= 1800 && res60.ok === true && res60.bpm >= 60 && res60.bpm <= 74 &&
    res60.rmssd >= 20 && res60.rmssd <= 90 && res60.quality === "stable" &&
    typeof res60.perf === "number" && res60.perf >= 0.005 && res60.validIntervals >= 30,
  { n: demo60.length, bpm: res60.bpm, rmssd: res60.rmssd, quality: res60.quality, perf: res60.perf, valid: res60.validIntervals }
);
const demo60Mean = demo60.reduce((s, p) => s + p.r, 0) / demo60.length;
const low60 = demo60.map((p) => ({ t: p.t, r: demo60Mean + (p.r - demo60Mean) * 0.05 }));
const low60Res = C.PPG.analyze(low60, { windowMs: 60000, endT: 60000 });
check(
  "v1.2 60초 모드 품질 게이트: 저관류(perf < 0.005) → unstable 차단",
  typeof low60Res.perf === "number" && low60Res.perf < 0.005 && low60Res.ok === false && low60Res.quality === "unstable",
  { perf: low60Res.perf, ok: low60Res.ok, quality: low60Res.quality }
);

const idxSrc = srcMap["index.html"];
const appSrc = srcMap["js/app.js"];
const cssSrc = read("css/styles.css");
const swSrc = srcMap["sw.js"];
check(
  "v1.2 측정 가이드 3줄: 위치·압력·움직임(렌즈+플래시 덮는 법) — index.html #measure-guide",
  idxSrc.includes('id="measure-guide"') && idxSrc.includes('data-guide="position"') &&
    idxSrc.includes('data-guide="pressure"') && idxSrc.includes('data-guide="motion"') &&
    idxSrc.includes("렌즈와 플래시를 함께") && idxSrc.includes("살짝") && idxSrc.includes("움직이지 말고"),
  null
);
check(
  "v1.2 실패 재시도 UX: 원탭 「다시 측정하기」 + 이유별 팁(신호 약함·움직임·저조도)",
  appSrc.includes('data-action="retry-capture"') && appSrc.includes("다시 측정하기") &&
    appSrc.includes("function failureInfo") && appSrc.includes("function retryCapture") &&
    appSrc.includes("unstable") && appSrc.includes("too_dark") && appSrc.includes("weak_signal") &&
    appSrc.includes("팔을 무릎이나 책상에 고정") && appSrc.includes("따뜻하게"),
  null
);
check(
  "v1.2 측정 모드 토글: 30초 (기본) / 60초 (HRV 권장) — index.html + app.js(타이머·진행바·수집 60초)",
  idxSrc.includes('data-action="measure-seconds"') && idxSrc.includes('data-seconds="30"') &&
    idxSrc.includes('data-seconds="60"') && idxSrc.includes("30초 (기본)") && idxSrc.includes("60초 (HRV 권장)") &&
    appSrc.includes("function measureSeconds") && appSrc.includes("function setMeasureSeconds") &&
    appSrc.includes("M.seconds") && appSrc.includes("windowMs: totalMs") &&
    appSrc.includes("generateDemo({ seconds: M.seconds"),
  null
);
check(
  "v1.2 {t, r} 디버그 로그 내보내기: 「측정 로그 저장」 + 로컬 JSON(기기명·fps/초·perf·상태·사유) · 서버 전송 0",
  appSrc.includes("측정 로그 저장") && appSrc.includes('data-action="save-log"') &&
    appSrc.includes("measure-raw-log") &&
    appSrc.includes("{ t: Math.round(p.t * 10) / 10, r: Math.round(p.r * 100) / 100 }") &&
    appSrc.includes("deviceName:") && appSrc.includes("targetFps: 30") && appSrc.includes("targetSeconds: sec") &&
    appSrc.includes("perf:") && appSrc.includes("status: ok ? 'ok' : 'failed'") && appSrc.includes("reason: reason") &&
    !/fetch\s*\(|XMLHttpRequest|sendBeacon/.test(appSrc),
  null
);
check(
  "v1.2 14일 기준선 온보딩: 홈 접이식 <details id=\"onboarding-14d\"> — 기기별 절대값 대신 내 평균 대비 변화(%)",
  appSrc.includes('<details class="card onboard-card" id="onboarding-14d">') &&
    appSrc.includes("왜 14일 기준선이 필요할까요?") && appSrc.includes("기기마다 심박·HRV 절대값이 달라요") &&
    appSrc.includes("평균 대비 변화(%)") && appSrc.includes("다시 보정"),
  null
);
check(
  "v1.2 비의료 표현 유지: 「간이 RMSSD 추정」 + 상대 기준선 % 표현",
  appSrc.includes("간이 RMSSD 추정") && appSrc.includes("평소 대비") && appSrc.includes("signedPct") &&
    idxSrc.includes("간이 RMSSD 추정"),
  null
);
check(
  "v1.2 스타일: 측정 가이드·모드 토글·재시도·로그·온보딩 클래스 (css/styles.css)",
  [".guide-list", ".mode-card", ".live-guide", ".retry-tips", ".log-row", ".onboard-card"].every((c) => cssSrc.includes(c)),
  null
);
check(
  "sw.js 캐시 버전 pulsenote-v10 · 구버전 v9 없음 · health-sync.js·privacypolicy.html 캐시 목록 포함",
  swSrc.includes("const CACHE = 'pulsenote-v10'") && !swSrc.includes("pulsenote-v9") &&
    swSrc.includes("'./js/health-sync.js'") && swSrc.includes("'./privacypolicy.html'"),
  null
);
check(
  "v1.3.3 앱 배선: 완료 분석 final:true · 로그 메타 trimmedHead/trimmedHeadMs · appVersion/version 1.3.3 · about v1.3.3",
  appSrc.includes("{ windowMs: totalMs, endT: totalMs, final: true }") &&
    appSrc.includes("trimmedHead:") && appSrc.includes("trimmedHeadMs:") &&
    appSrc.includes("appVersion: '1.3.3'") && appSrc.includes("version: '1.3.3'") &&
    appSrc.includes("PulseNote v1.3.3"),
  null
);
const toastBlock = (cssSrc.match(/\.toast\s*\{[^}]*\}/) || [""])[0];
check(
  "v1.2.1 토스트 z-index 최상단(1000) · 하단 탭바 위 안전 여백(84px + safe-area)",
  /z-index:\s*1000\b/.test(toastBlock) &&
    /bottom:\s*calc\(84px \+ env\(safe-area-inset-bottom, 0px\)\)/.test(toastBlock),
  toastBlock.slice(0, 240)
);

const secretRe = /(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const secretHits = FILES.filter((f) => secretRe.test(srcMap[f]));
check("민감정보(토큰·키) 패턴 0건", secretHits.length === 0, secretHits);

/* ======================================================================
 * 5. v1.3.0 Android 워치 연동 MVP (Health Connect) — 순수 코어 + 어댑터
 * ==================================================================== */
const W = C.Watch;
check(
  "v1.3 PulseCore.Watch API 등록 (buildDailyRecord·buildDailyRecords·deriveRestingHr·mergeDailyRecord·mapOrigin·medianHrv·hrvMetricFor·isHrvMetricSwitch·sleepCategory·isWatchRecord)",
  !!W && typeof W.buildDailyRecord === "function" && typeof W.buildDailyRecords === "function" &&
    typeof W.deriveRestingHr === "function" && typeof W.mergeDailyRecord === "function" &&
    typeof W.mapOrigin === "function" && typeof W.medianHrv === "function" &&
    typeof W.hrvMetricFor === "function" && typeof W.isHrvMetricSwitch === "function" &&
    typeof W.sleepCategory === "function" && typeof W.isWatchRecord === "function",
  W ? Object.keys(W) : null
);

/* 미지 device 차단 — phone_ppg로 조용히 떨어뜨리지 않는다 */
const unk = [
  R("2026-12-25", 60, 50, { device: "smartphone_ppg" }),
  R("2026-12-26", 61, 49, { device: "smartphone_ppg" }),
  R("2026-12-27", 62, 48, { device: "smartphone_ppg" })
];
const unkBaseline = B.computePersonalBaseline(unk, "phone_ppg", { today });
const unkCmp = B.compareToBaseline({ bpm: 60, rmssd: 50, device: "smartphone_ppg" }, b1);
check(
  "v1.3 미지 기기(device:'smartphone_ppg') → recordSource 'unknown' · phone_ppg 기준선에 안 썪임(skippedUnknown 3) · 비교는 unknown_device",
  B.recordSource(unk[0]) === "unknown" && unkBaseline.n === 0 && unkBaseline.skippedUnknown === 3 &&
    unkCmp.status === "unknown_device" && unkCmp.deltaPct === null && unkCmp.ready === false && unkCmp.source !== "phone_ppg",
  { src: B.recordSource(unk[0]), n: unkBaseline.n, skippedUnknown: unkBaseline.skippedUnknown, cmp: { status: unkCmp.status, source: unkCmp.source } }
);
check(
  "v1.3 미지 device 레코드가 썪여도 phone_ppg 기준선은 기존 레코드만 사용(평균 60)",
  B.computePersonalBaseline(r1.concat(unk), "phone_ppg", { today }).bpm.mean === 60,
  null
);
check(
  "v1.3 origin 매핑: 삼성헬스→galaxy_watch · 가민→garmin · 오우라→oura_ring · 미지 패키지→health_connect(never phone_ppg) · 빈값→null",
  W.mapOrigin("com.sec.android.app.shealth") === "galaxy_watch" &&
    W.mapOrigin("com.garmin.android.apps.connectmobile") === "garmin" &&
    W.mapOrigin("com.ouraring.oura") === "oura_ring" &&
    W.mapOrigin("com.fitbit.FitBitMobile") === "health_connect" &&
    W.mapOrigin("") === null && W.mapOrigin(null) === null,
  null
);
check(
  "v1.3 HRV 지표 기기별 고정: galaxy_watch→RMSSD · apple_watch→SDNN · health_connect→RMSSD",
  W.hrvMetricFor("galaxy_watch") === "RMSSD" && W.hrvMetricFor("apple_watch") === "SDNN" && W.hrvMetricFor("health_connect") === "RMSSD",
  null
);
const gm = [
  R("2026-12-25", 52, 40, { device: "garmin" }),
  R("2026-12-26", 52, 40, { device: "garmin" }),
  R("2026-12-27", 52, 40, { device: "garmin" })
];
const bG = B.computePersonalBaseline(gm, "garmin", { today });
const bGphone = B.computePersonalBaseline(gm, "phone_ppg", { today });
const bHC = B.computePersonalBaseline(gm, "health_connect", { today });
check(
  "v1.3 garmin·health_connect 기기 소스 정식 등록 — 각자 별도 기준선(가민 3회 ready · 폰 0회 · health_connect 0회)",
  B.isDeviceSource("garmin") && B.isDeviceSource("health_connect") && bG.state === "ready" && bG.n === 3 &&
    bGphone.n === 0 && bHC.n === 0,
  { garmin: { n: bG.n, state: bG.state }, phone: bGphone.n, hc: bHC.n }
);
const hrvPrev = { device: "apple_watch", hrvMetric: "SDNN", rmssd: 50, rmssdOk: true, date: "2026-12-30" };
const hrvNew = { device: "apple_watch", hrvMetric: "RMSSD", rmssd: 45, rmssdOk: true, date: "2026-12-31" };
const hrvOther = { device: "galaxy_watch", hrvMetric: "RMSSD", rmssd: 45, rmssdOk: true };
check(
  "v1.3 같은 기기 HRV 지표 전환(RMSSD↔SDNN) 감지 · 다른 기기는 전환 아님",
  W.isHrvMetricSwitch(hrvPrev, hrvNew) === true && W.isHrvMetricSwitch(hrvPrev, hrvOther) === false &&
    W.isHrvMetricSwitch({ device: "galaxy_watch", hrvMetric: "RMSSD", rmssd: null, rmssdOk: false }, hrvNew) === false,
  null
);

/* buildDailyRecord 설계 픽스처 — RHR 52 / HRV [38,44,41] → 중앙값 41 / 수면 402분 → ok / 걸음 6842 */
const hcDay = W.buildDailyRecord({
  platform: "health_connect", date: "2026-12-31", anchorTs: Date.parse("2026-12-31T06:30:00+09:00"),
  originPackages: ["com.sec.android.app.shealth"], restingHr: 52, hrvValues: [38, 44, 41],
  hrvMetric: "RMSSD", sleepMinutes: 402, steps: 6842, syncedAt: "2026-12-31T07:31:12+09:00", appVersion: "1.3.0"
});
const rec0 = hcDay.record;
check(
  "v1.3 buildDailyRecord 픽스처: RHR 52 · HRV 중앙값 41 n=3 · 수면 402→ok · 걸음 6842 · galaxy_watch · dedupeKey hc:2026-12-31",
  hcDay.reason === "ok" && rec0.bpm === 52 && rec0.rmssd === 41 && rec0.rmssdOk === true && rec0.hrvMetric === "RMSSD" &&
    rec0.hrvSampleCount === 3 && rec0.sleep === "ok" && rec0.sleepMinutes === 402 && rec0.steps === 6842 &&
    rec0.device === "galaxy_watch" && rec0.source === "health_connect" && rec0.restingHrSource === "recorded" &&
    rec0.dedupeKey === "hc:2026-12-31" && rec0.quality === "watch" &&
    rec0.provenance.originPackages[0] === "com.sec.android.app.shealth",
  rec0
);
const noRhr = W.buildDailyRecord({ platform: "health_connect", date: "2026-12-31", restingHr: 0, hrvValues: [40], sleepMinutes: 400, steps: 100 });
check("v1.3 buildDailyRecord: RHR 없음(0/null) → 레코드 미생성(no_rhr)", noRhr.record === null && noRhr.reason === "no_rhr", noRhr);
const badDev = W.buildDailyRecord({ platform: "health_connect", date: "2026-12-31", restingHr: 52, device: "smartphone_ppg" });
check("v1.3 buildDailyRecord: 미지 device 명시 → unknown_device 차단", badDev.record === null && badDev.reason === "unknown_device", badDev);
check(
  "v1.3 sleepCategory 컷: <360 short · 360–419 ok · ≥420 good · null→null",
  W.sleepCategory(359) === "short" && W.sleepCategory(400) === "ok" && W.sleepCategory(419) === "ok" &&
    W.sleepCategory(420) === "good" && W.sleepCategory(null) === null,
  null
);
const hrvEmpty = W.buildDailyRecord({
  platform: "health_connect", date: "2026-12-31", restingHr: 55, hrvValues: [], sleepMinutes: 380, steps: 3000,
  originPackages: ["com.sec.android.app.shealth"], restingHrSource: "derived", restingHrMethod: "sleep_low_median", hrSampleCount: 12
});
check(
  "v1.3 HRV 없음은 정상: rmssd null · rmssdOk false · hrvSampleCount 0 · HR 파생 필드·수면·걸음 정상",
  hrvEmpty.reason === "ok" && hrvEmpty.record.rmssd === null && hrvEmpty.record.rmssdOk === false &&
    hrvEmpty.record.hrvSampleCount === 0 && hrvEmpty.record.bpm === 55 && hrvEmpty.record.restingHrSource === "derived" &&
    hrvEmpty.record.derivedRestingHr === 55 && hrvEmpty.record.sleep === "ok" && hrvEmpty.record.steps === 3000 &&
    hrvEmpty.record.provenance.restingHrSource === "derived",
  hrvEmpty.record
);
const merged0 = W.mergeDailyRecord([], rec0);
const tagged = merged0.records.map((r) => Object.assign({}, r, { tags: ["카페인"], memo: "커피" }));
const merged1 = W.mergeDailyRecord(tagged, Object.assign({}, rec0, { bpm: 50, steps: 7000 }));
check(
  "v1.3 mergeDailyRecord upsert: 같은 dedupeKey → update · 태그·메모·id 보존 · 새 값 반영",
  merged0.action === "insert" && merged1.action === "update" && merged1.records.length === 1 &&
    merged1.records[0].bpm === 50 && merged1.records[0].steps === 7000 && merged1.records[0].tags[0] === "카페인" &&
    merged1.records[0].memo === "커피" && merged1.records[0].id === rec0.id,
  merged1.record
);

/* deriveRestingHr — 수면 시간대 우선, 없으면 그날 하위 구간 중앙값 */
const sleepStart = Date.parse("2026-12-30T23:30:00+09:00");
const sleepEnd = Date.parse("2026-12-31T06:30:00+09:00");
const sleepVals = [58, 52, 55, 50, 49, 53, 51, 54];
const dayVals = [72, 80, 76, 84, 70, 78, 82, 74];
const hrPts = [];
sleepVals.forEach((v, i) => hrPts.push({ ts: sleepStart + 1800000 + i * 2700000, bpm: v }));
dayVals.forEach((v, i) => hrPts.push({ ts: Date.parse("2026-12-31T13:00:00+09:00") + i * 1800000, bpm: v }));
const derSleep = W.deriveRestingHr(hrPts, { sleepWindows: [{ startTs: sleepStart, endTs: sleepEnd }] });
const derDay = W.deriveRestingHr(hrPts.filter((p) => p.ts > sleepEnd), { sleepWindows: [] });
const derFew = W.deriveRestingHr(hrPts.slice(0, 2), {});
check(
  "v1.3 deriveRestingHr: 수면 창 샘플 8개 → 하위 15%(49,50) 중앙값 50(sleep_low_median) · 수면 창 없으면 그날 하위 중앙값(day_low_median) · 샘플 부족 → null",
  derSleep.bpm === 50 && derSleep.method === "sleep_low_median" && derSleep.n === 8 &&
    derDay.method === "day_low_median" && derDay.bpm != null && derDay.bpm >= 70 && derDay.bpm <= 80 &&
    derFew.bpm === null && derFew.method === null,
  { derSleep, derDay, derFew }
);

/* ---------- 삼성 헬스 시나리오: HRV=0 · restingHR=0, HR 시계열 + Sleep + Steps만 존재 (14일) ---------- */
function pad2n(n) { return n < 10 ? "0" + n : "" + n; }
function dstrOfUTC(d) { return d.getUTCFullYear() + "-" + pad2n(d.getUTCMonth() + 1) + "-" + pad2n(d.getUTCDate()); }
const SAM_TODAY = "2026-12-31";
const samRaw = { heartRate: [], restingHeartRate: [], heartRateVariability: [], sleep: [], steps: [] };
for (let i = 13; i >= 0; i--) {
  const dd = new Date(Date.UTC(2026, 11, 31));
  dd.setUTCDate(dd.getUTCDate() - i);
  const ds = dstrOfUTC(dd);
  const prev = new Date(dd.getTime() - 86400000);
  const ps = dstrOfUTC(prev);
  samRaw.sleep.push({
    dataType: "sleep", value: 422, unit: "minute",
    startDate: ps + "T23:30:00+09:00", endDate: ds + "T06:30:00+09:00",
    sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch",
    stages: [
      { startDate: ps + "T23:30:00+09:00", endDate: ps + "T23:50:00+09:00", stage: "awake", durationMinutes: 20 },
      { startDate: ps + "T23:50:00+09:00", endDate: ds + "T03:50:00+09:00", stage: "light", durationMinutes: 240 },
      { startDate: ds + "T03:50:00+09:00", endDate: ds + "T05:20:00+09:00", stage: "deep", durationMinutes: 90 },
      { startDate: ds + "T05:20:00+09:00", endDate: ds + "T06:30:00+09:00", stage: "rem", durationMinutes: 70 }
    ],
    hasStageData: true
  });
  [54, 52, 51, 50, 53].forEach((v, k) => {
    samRaw.heartRate.push({
      dataType: "heartRate", value: v, unit: "bpm",
      startDate: ds + "T0" + (1 + k) + ":00:00+09:00", endDate: ds + "T0" + (1 + k) + ":00:00+09:00",
      sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch"
    });
  });
  [72, 80, 76].forEach((v, k) => {
    samRaw.heartRate.push({
      dataType: "heartRate", value: v, unit: "bpm",
      startDate: ds + "T1" + (2 + k) + ":00:00+09:00", endDate: ds + "T1" + (2 + k) + ":00:00+09:00",
      sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch"
    });
  });
  samRaw.steps.push({
    dataType: "steps", value: 6842, unit: "count",
    startDate: ds + "T00:00:00+09:00", endDate: ds + "T23:59:00+09:00",
    sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "phone"
  });
}
const samBuilt = W.buildDailyRecords(samRaw, { today: SAM_TODAY, days: 14, utcOffsetMinutes: 540, platform: "health_connect", syncedAt: "2026-12-31T08:00:00+09:00", appVersion: "1.3.0" });
const samRecs = samBuilt.records;
const samLast = samRecs.find((r) => r.date === SAM_TODAY) || null;
check(
  "v1.3 삼성헬스 시나리오(HRV=0, restingHR=0 · HR 시계열+Sleep+Steps만): 14일 모두 레코드 생성 · 전부 HR 파생 · HRV null 정상",
  samRecs.length === 14 && samBuilt.stats.derivedRhrDays === 14 && samBuilt.stats.recordedRhrDays === 0 &&
    samBuilt.stats.hrvDays === 0 && samBuilt.stats.noRhrDays === 0 && samBuilt.stats.unknownDeviceDays === 0 &&
    samRecs.every((r) => r.restingHrSource === "derived" && r.derivedRestingHr > 0 && r.rmssd === null && r.rmssdOk === false &&
      r.device === "galaxy_watch" && r.source === "health_connect" && r.hrvMetric === "RMSSD" && !(r.hrvSampleCount > 0)),
  { n: samRecs.length, stats: samBuilt.stats, last: samLast }
);
check(
  "v1.3 삼성헬스 시나리오: HR 시계열 파생 RHR(수면 중 하위 15% 중앙값 = 50) · 수면 400분(awake 20분 제외)→ok · 걸음 6842 · dedupeKey hc:2026-12-31",
  !!samLast && samLast.bpm === 50 && samLast.sleepMinutes === 400 && samLast.sleep === "ok" && samLast.steps === 6842 &&
    samLast.dedupeKey === "hc:2026-12-31" && samLast.provenance.restingHrSource === "derived" &&
    samLast.provenance.restingHrMethod === "sleep_low_median" && samLast.provenance.hrSampleCount === 8,
  samLast
);
const samBase = B.computePersonalBaseline(samRecs, "galaxy_watch", { today: SAM_TODAY, windowDays: 14, hrvMetric: "RMSSD" });
const samCmp = B.compareToBaseline({ bpm: samLast.bpm, rmssd: samLast.rmssd, device: "galaxy_watch", hrvMetric: "RMSSD" }, samBase);
const samScores = B.recomputeScores(samRecs.map((r) => Object.assign({}, r)));
check(
  "v1.3 삼성헬스 시나리오 기준선: HRV 0일이어도 RHR 14회로 ready · BPM 변화율 숫자 · HRV 변화율 null · 점수 유한",
  samBase.state === "ready" && samBase.n === 14 && samBase.hrvN === 0 && samBase.hrv.mean === null &&
    samBase.bpm.mean > 45 && samBase.bpm.mean < 55 && samBase.skippedUnknown === 0 &&
    samCmp.ready === true && typeof samCmp.deltaPct === "number" && isFinite(samCmp.deltaPct) &&
    samCmp.hrvDeltaPct === null && samCmp.status !== "unknown_device" &&
    samScores.every((r) => isFinite(r.score) && r.score >= 0 && r.score <= 100),
  { base: { state: samBase.state, n: samBase.n, hrvN: samBase.hrvN, bpm: samBase.bpm.mean }, cmp: { ready: samCmp.ready, deltaPct: samCmp.deltaPct, hrv: samCmp.hrvDeltaPct }, scores: samScores.slice(0, 3).map((r) => r.score) }
);

/* 직접 기록이 있으면 recorded 우선 · 걸음은 출처별 최대 1곳(합산 금지) · HRV는 중앙값(밤) */
const recRaw = {
  restingHeartRate: [
    { dataType: "restingHeartRate", value: 53, startDate: "2026-12-31T06:10:00+09:00", endDate: "2026-12-31T06:10:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" },
    { dataType: "restingHeartRate", value: 52, startDate: "2026-12-31T06:40:00+09:00", endDate: "2026-12-31T06:40:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" }
  ],
  heartRateVariability: [
    { dataType: "heartRateVariability", value: 38, startDate: "2026-12-31T02:40:00+09:00", endDate: "2026-12-31T02:40:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" },
    { dataType: "heartRateVariability", value: 44, startDate: "2026-12-31T03:55:00+09:00", endDate: "2026-12-31T03:55:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" },
    { dataType: "heartRateVariability", value: 41, startDate: "2026-12-31T05:10:00+09:00", endDate: "2026-12-31T05:10:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" }
  ],
  sleep: [{ dataType: "sleep", value: 402, startDate: "2026-12-30T23:40:00+09:00", endDate: "2026-12-31T06:30:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" }],
  steps: [
    { dataType: "steps", value: 3000, startDate: "2026-12-31T08:00:00+09:00", endDate: "2026-12-31T12:00:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" },
    { dataType: "steps", value: 3842, startDate: "2026-12-31T12:00:00+09:00", endDate: "2026-12-31T20:00:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" },
    { dataType: "steps", value: 9999, startDate: "2026-12-31T08:00:00+09:00", endDate: "2026-12-31T20:00:00+09:00", sourceId: "com.google.android.apps.fitness", deviceType: "phone" }
  ],
  heartRate: []
};
const recBuilt = W.buildDailyRecords(recRaw, { today: SAM_TODAY, days: 14, utcOffsetMinutes: 540, platform: "health_connect", syncedAt: "2026-12-31T08:00:00+09:00", appVersion: "1.3.0" });
const recDay = recBuilt.records[0];
check(
  "v1.3 직접 RHR 기록 우선(마지막 값 52 · recorded) · HRV 중앙값 41 n=3 · 수면 402 → ok · 걸음은 출처별 최대 1곳(9999, 합산 안 함)",
  recBuilt.records.length === 1 && recDay.bpm === 52 && recDay.restingHrSource === "recorded" && recDay.derivedRestingHr === null &&
    recDay.rmssd === 41 && recDay.hrvSampleCount === 3 && recDay.sleep === "ok" && recDay.sleepMinutes === 402 && recDay.steps === 9999 &&
    recDay.device === "galaxy_watch" && recDay.hrvWindow === "overnight" && recDay.provenance.restingHrSource === "recorded",
  recDay
);

/* ======================================================================
 * 6. js/health-sync.js 어댑터 — 웹 비활성 안전성 · 모의 Health Connect 14일 동기화
 * ==================================================================== */
const healthSrc = read("js/health-sync.js");
vm.runInContext(healthSrc, sandbox, { filename: "js/health-sync.js" });
const HS = sandbox.HealthSync;
check(
  "v1.3.2 health-sync.js 로드: 읽기 권한 6개(READ_HEART_RATE·READ_BLOOD_PRESSURE 포함) · 쓰기 0 · read 타입에 bloodPressure 포함 · 서버 호출 0",
  !!HS && JSON.stringify(HS.PERMISSIONS) === JSON.stringify([
      "android.permission.health.READ_HEART_RATE",
      "android.permission.health.READ_RESTING_HEART_RATE",
      "android.permission.health.READ_HEART_RATE_VARIABILITY",
      "android.permission.health.READ_SLEEP",
      "android.permission.health.READ_STEPS",
      "android.permission.health.READ_BLOOD_PRESSURE"
    ]) &&
    JSON.stringify(HS.READ_TYPES) === JSON.stringify(["heartRate", "restingHeartRate", "heartRateVariability", "sleep", "steps", "bloodPressure"]) &&
    Array.isArray(HS.WRITE_TYPES) && HS.WRITE_TYPES.length === 0 &&
    healthSrc.includes("write: WRITE_TYPES") && !/fetch\s*\(|XMLHttpRequest|sendBeacon/.test(healthSrc),
  HS ? HS.PERMISSIONS : null
);
check("v1.3 health-sync.js 문법 검사(new vm.Script)", (() => { try { new vm.Script(healthSrc); return true; } catch (e) { return false; } })(), null);
check(
  "v1.3 웹 환경(no Capacitor): isNative false · isSupported false · isAvailable false · readRaw 빈 결과(예외 없음) · connectAndSync → unsupported(플러그인 호출 0)",
  HS.isNative() === false && HS.isSupported() === false &&
    (await HS.isAvailable()).available === false &&
    (await HS.requestAuthorization()) === null && (await HS.checkAuthorization()) === null &&
    (await HS.openHealthConnectSettings()) === false &&
    JSON.stringify((await HS.readRaw(14, "2026-12-31T08:00:00+09:00")).heartRate) === "[]" &&
    (await HS.connectAndSync({ records: [], today: { date: "2026-12-31", tags: [], sleep: "ok", memo: "" }, settings: {} }, {})).code === "unsupported",
  null
);

/* 모의 Health Connect 플러그인 — index.html이 불러오는 순서 그대로(코어→어댑터) */
const hsCalls = [];
const hsRaw = {
  heartRate: samRaw.heartRate,
  restingHeartRate: [],
  heartRateVariability: [],
  sleep: samRaw.sleep,
  steps: samRaw.steps,
  bloodPressure: []
};
let hsGrant = null;
const hsMock = {
  isAvailable: async () => ({ available: true, platform: "android" }),
  checkAuthorization: async () => hsGrant || ({ readAuthorized: [], readDenied: HS.READ_TYPES.slice(), writeAuthorized: [], writeDenied: [] }),
  requestAuthorization: async (o) => {
    hsCalls.push({ fn: "requestAuthorization", read: o.read, write: o.write });
    hsGrant = { readAuthorized: o.read.slice(), readDenied: [], writeAuthorized: [], writeDenied: [] };
    return hsGrant;
  },
  readSamples: async (o) => {
    hsCalls.push({ fn: "readSamples", dataType: o.dataType, limit: o.limit });
    return { samples: hsRaw[o.dataType] || [] };
  },
  openHealthConnectSettings: async () => { hsCalls.push({ fn: "openHealthConnectSettings" }); },
  showPrivacyPolicy: async () => { hsCalls.push({ fn: "showPrivacyPolicy" }); }
};
sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMock } };
const mkState = () => ({
  version: 1, records: [],
  today: { date: SAM_TODAY, tags: ["카페인"], sleep: "short", memo: "아침 메모" },
  settings: { reminderOn: true, reminderTime: "08:00", deviceSource: "phone_ppg", deviceChangedAt: null, measureSeconds: 30, watchSync: null }
});
const st1 = mkState();
const res1 = await HS.connectAndSync(st1, { today: SAM_TODAY, now: "2026-12-31T08:00:00+09:00", utcOffsetMinutes: 540 });
const reqCall = hsCalls.find((c) => c.fn === "requestAuthorization");
const readTypes = hsCalls.filter((c) => c.fn === "readSamples").map((c) => c.dataType).sort();
check(
  "v1.3 모의 Health Connect 14일 동기화: 권한 read 6종·write [] 요청 → 샘플 6종 읽기 → 14일 레코드 머지 → recompute → watchSync 저장",
  HS.isNative() === true && HS.isSupported() === true && res1.ok === true && res1.received === 14 && res1.inserted === 14 &&
    !!reqCall && JSON.stringify(reqCall.read) === JSON.stringify(HS.READ_TYPES) && JSON.stringify(reqCall.write) === "[]" &&
    JSON.stringify(readTypes) === JSON.stringify(["bloodPressure", "heartRate", "heartRateVariability", "restingHeartRate", "sleep", "steps"]) &&
    st1.records.length === 14 && st1.settings.watchSync && st1.settings.watchSync.received === 14 &&
    st1.settings.watchSync.derivedRhrDays === 14 && st1.settings.watchSync.hrvDays === 0 &&
    st1.records.every((r) => r.device === "galaxy_watch" && r.source === "health_connect" && r.restingHrSource === "derived" && r.rmssd === null),
  { res: res1 && { ok: res1.ok, received: res1.received, inserted: res1.inserted, stats: res1.stats }, watchSync: st1.settings.watchSync }
);
check(
  "v1.3 동기화 후: 오늘 워치 레코드에 오늘 태그·메모 보존 · 오늘 수면이 워치 수면(ok)으로 맞춰짐 · 점수 유한 · 오늘 샘플 자리표시자 제거",
  (() => {
    const t = st1.records.find((r) => r.date === SAM_TODAY);
    return !!t && t.tags[0] === "카페인" && t.memo === "아침 메모" && st1.today.sleep === "ok" &&
      st1.records.every((r) => isFinite(r.score) && r.isSample === false);
  })(),
  st1.records.find((r) => r.date === SAM_TODAY)
);
const res2 = await HS.sync(st1, { today: SAM_TODAY, now: "2026-12-31T08:30:00+09:00", utcOffsetMinutes: 540, raw: hsRaw });
check(
  "v1.3 재동기화(멱등 upsert): 14건 모두 update · inserted 0 · 레코드 14건 유지 · 태그 보존",
  res2.ok === true && res2.received === 14 && res2.inserted === 0 && res2.updated === 14 && st1.records.length === 14 &&
    (st1.records.find((r) => r.date === SAM_TODAY).tags[0] === "카페인"),
  { ok: res2.ok, received: res2.received, inserted: res2.inserted, updated: res2.updated }
);
check(
  "v1.3 어댑터 표시 도우미: lastSyncedAt · watchDaysInRange(14)=14 · latestWatchDevice=galaxy_watch",
  HS.lastSyncedAt(st1) === new Date("2026-12-31T08:30:00+09:00").toISOString() && HS.watchDaysInRange(st1, 14, SAM_TODAY) === 14 &&
    HS.latestWatchDevice(st1) === "galaxy_watch",
  { at: HS.lastSyncedAt(st1), days: HS.watchDaysInRange(st1, 14, SAM_TODAY), dev: HS.latestWatchDevice(st1) }
);
/* 권한이 일부만 허용(HRV·안정시 심박 거부)되어도 계속 동작 */
const st2 = mkState();
hsGrant = { readAuthorized: ["heartRate", "sleep", "steps"], readDenied: ["restingHeartRate", "heartRateVariability"], writeAuthorized: [], writeDenied: [] };
const res3 = await HS.connectAndSync(st2, { today: SAM_TODAY, now: "2026-12-31T08:00:00+09:00", utcOffsetMinutes: 540 });
check(
  "v1.3 권한 일부만 허용(HRV·안정시 심박 거부)되어도 HR 시계열 파생으로 14일 동기화 성공",
  res3.ok === true && res3.received === 14 && st2.records.length === 14 &&
    st2.records.every((r) => r.restingHrSource === "derived" && r.rmssdOk === false),
  { ok: res3.ok, code: res3.code, received: res3.received }
);
check(
  "v1.3 모든 권한 거부 시: ok false · code denied · 기존 데이터 그대로(폰 PPG로 계속 동작)",
  await (async () => {
    hsGrant = { readAuthorized: [], readDenied: HS.READ_TYPES.slice(), writeAuthorized: [], writeDenied: [] };
    const hsMockDeny = Object.assign({}, hsMock, {
      requestAuthorization: async () => ({ readAuthorized: [], readDenied: HS.READ_TYPES.slice(), writeAuthorized: [], writeDenied: [] }),
      readSamples: async () => ({ samples: [] })
    });
    sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMockDeny } };
    const st3 = mkState();
    const r = await HS.connectAndSync(st3, { today: SAM_TODAY, now: "2026-12-31T08:00:00+09:00", utcOffsetMinutes: 540 });
    sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMock } };
    return r.ok === false && r.code === "denied" && st3.records.length === 0 && st3.settings.watchSync === null;
  })(),
  null
);

/* ---------- v1.3 정적 점검 — 배선·문구 ---------- */
const healthSrc2 = srcMap["js/health-sync.js"];
const privSrc = srcMap["privacypolicy.html"];
check(
  "v1.3 웹/앱 배선: index.html에 js/health-sync.js · app.js 워치 카드/동기화 버튼/웹 안내(Android 앱에서 사용 가능) · Capacitor.isNativePlatform 분기",
  idxSrc.includes('<script src="js/health-sync.js"></script>') &&
    appSrc.includes('id="watch-card"') && appSrc.includes('data-action="watch-connect"') &&
    appSrc.includes("Android 앱에서 사용 가능") && appSrc.includes("워치 연동 · Health Connect") &&
    appSrc.includes("Galaxy Watch 4") && appSrc.includes("Health Connect 설정 열기") &&
    healthSrc2.includes("isNativePlatform") && healthSrc2.includes("Capacitor.Plugins"),
  null
);
check(
  "v1.3 정책 문구: 건강관리(웰니스) 개인 추적 전용 · 보험 인수·신용·고용 판단에 사용되지 않음 (앱 설정 카드 + 개인정보처리방침)",
  appSrc.includes("건강관리(웰니스) 개인 추적 전용이며") && appSrc.includes("보험 인수 · 신용 · 고용 판단에 사용되지 않아요") &&
    privSrc.includes("건강관리·웰니스 개인 추적 전용이며, 보험 인수 · 신용 · 고용 판단에 사용하지 않습니다") &&
    privSrc.includes(NOTICE) && privSrc.includes("외부로 전송하지 않습니다") && privSrc.includes("READ_HEART_RATE") === false &&
    healthSrc2.includes("READ_HEART_RATE"),
  null
);
check(
  "v1.3 app.js 워치 UI: 오늘 기준 기기 레코드(todayRecordFor)로 비교 · HRV 지표 라벨 · HR 파생 표시 · 워치 배지",
  appSrc.includes("Store.todayRecordFor(S, src)") && appSrc.includes("hrvMetricLabel") &&
    appSrc.includes("HR 파생") && appSrc.includes("watchSourceLabel") && appSrc.includes("chip-watch") &&
    srcMap["js/store.js"].includes("todayRecordFor"),
  null
);

/* ======================================================================
 * 7. v1.3.1 — 실기기 피드백: 상단 상태바 safe-area · 항목별 수신 건수 · 테스트 요약 복사
 * ==================================================================== */
const cfgSrc = read("android-shell/capacitor.config.json");
const topbarBlock = (cssSrc.match(/\.topbar\s*\{[^}]*\}/) || [""])[0];
const tabbarBlock = (cssSrc.match(/\.tabbar\s*\{[^}]*\}/) || [""])[0];
const appBlock = (cssSrc.match(/\.app\s*\{[^}]*\}/) || [""])[0];
check(
  "v1.3.1 상단 상태바 safe-area: .topbar padding-top calc(14px + env(safe-area-inset-top, 0px)) · 웹 390px 기본값 14px 18px 8px 유지",
  /padding-top:\s*calc\(14px \+ env\(safe-area-inset-top, 0px\)\)/.test(topbarBlock) &&
    /padding:\s*14px 18px 8px/.test(topbarBlock),
  topbarBlock.slice(0, 320)
);
check(
  "v1.3.1 하단 safe-area: .tabbar 하단 calc(10px + env(safe-area-inset-bottom, 0px)) · .app 하단 calc(70px + env(safe-area-inset-bottom, 0px))",
  /padding:\s*6px 12px calc\(10px \+ env\(safe-area-inset-bottom, 0px\)\)/.test(tabbarBlock) &&
    /padding-bottom:\s*calc\(70px \+ env\(safe-area-inset-bottom, 0px\)\)/.test(appBlock),
  { tabbar: tabbarBlock.slice(0, 200), app: appBlock.slice(0, 240) }
);
check(
  "v1.3.1 android-shell SystemBars 설정: insetsHandling native · style DARK(어두운 배경에 흰 상태바 아이콘) · initialViewportFitValueHint cover",
  (() => {
    try {
      const c = JSON.parse(cfgSrc);
      const sb = c.plugins && c.plugins.SystemBars;
      return !!sb && sb.insetsHandling === "native" && sb.style === "DARK" && sb.initialViewportFitValueHint === "cover";
    } catch (e) { return false; }
  })(),
  cfgSrc.slice(0, 240)
);
check(
  "v1.3.3 버전 범프: core-engine 1.3.3 · health-sync APP_VERSION 1.3.3 · sw 캐시 pulsenote-v10",
  C.version === "1.3.3" && HS.VERSION === "1.3.3" && healthSrc2.includes("const APP_VERSION = '1.3.3'") &&
    swSrc.includes("const CACHE = 'pulsenote-v10'") && !swSrc.includes("pulsenote-v9"),
  { core: C.version }
);
check(
  "v1.3.2 health-sync rawCounts: 6종 키(heartRate·restingHr·hrv·sleep·steps·bloodPressure) · 원시 배열 길이 그대로",
  typeof HS.rawCounts === "function" &&
    JSON.stringify(HS.rawCounts(hsRaw)) === JSON.stringify({
      heartRate: hsRaw.heartRate.length, restingHr: 0, hrv: 0, sleep: hsRaw.sleep.length, steps: hsRaw.steps.length, bloodPressure: 0
    }),
  typeof HS.rawCounts === "function" ? HS.rawCounts(hsRaw) : null
);
check(
  "v1.3.1 동기화 후 settings.watchSync.lastCounts 저장 · summary.counts 동일값",
  !!st1.settings.watchSync.lastCounts && JSON.stringify(st1.settings.watchSync.lastCounts) === JSON.stringify(res2.counts) &&
    st1.settings.watchSync.lastCounts.heartRate === hsRaw.heartRate.length &&
    st1.settings.watchSync.lastCounts.sleep === hsRaw.sleep.length &&
    st1.settings.watchSync.lastCounts.steps === hsRaw.steps.length &&
    st1.settings.watchSync.lastCounts.restingHr === 0 && st1.settings.watchSync.lastCounts.hrv === 0 &&
    st1.settings.watchSync.lastCounts.bloodPressure === 0 && st1.settings.watchSync.bpDays === 0,
  { lastCounts: st1.settings.watchSync.lastCounts, summary: res2.counts }
);
check(
  "v1.3.1 전부 0건 동기화: ok true · received 0 · lastCounts 다섯 항목 모두 0 · summary.counts 0",
  await (async () => {
    const emptyMock = Object.assign({}, hsMock, { readSamples: async () => ({ samples: [] }) });
    const prevGrant = hsGrant;
    sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: emptyMock } };
    hsGrant = { readAuthorized: HS.READ_TYPES.slice(), readDenied: [], writeAuthorized: [], writeDenied: [] };
    const st0 = mkState();
    const r = await HS.sync(st0, { today: SAM_TODAY, now: "2026-12-31T08:00:00+09:00", utcOffsetMinutes: 540 });
    sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMock } };
    hsGrant = prevGrant;
    const c = st0.settings.watchSync && st0.settings.watchSync.lastCounts;
    return r.ok === true && r.received === 0 && !!c && c.heartRate === 0 && c.restingHr === 0 && c.hrv === 0 &&
      c.sleep === 0 && c.steps === 0 && c.bloodPressure === 0 && !!r.counts && r.counts.heartRate === 0 && r.counts.bloodPressure === 0;
  })(),
  null
);
check(
  "v1.3.2 설정 카드 항목별 수신 건수(app.js): #watch-counts · countsText(심박·수면·걸음·안정심박·HRV·혈압 순서) · lastCounts",
  appSrc.includes('id="watch-counts"') && appSrc.includes("function countsText") && appSrc.includes("lastCounts") &&
    appSrc.includes("'심박 ' + (c.heartRate || 0) + ' · 수면 ' + (c.sleep || 0) + ' · 걸음 ' + (c.steps || 0)") &&
    appSrc.includes("' · 안정심박 ' + (c.restingHr || 0) + ' · HRV ' + (c.hrv || 0) + ' · 혈압 ' + (c.bloodPressure || 0)"),
  null
);
check(
  "v1.3.1 전부 0건 안내 1줄: 'Health Connect에 아직 삼성 헬스 기록이 없어요. 워치 착용 후 삼성 헬스 새로고침 → 다시 동기화해 주세요.'",
  appSrc.includes('id="watch-empty-note"') &&
    appSrc.includes("Health Connect에 아직 삼성 헬스 기록이 없어요. 워치 착용 후 삼성 헬스 새로고침 → 다시 동기화해 주세요.") &&
    appSrc.includes("countsTotal(lc) === 0"),
  null
);
const reportFn = (appSrc.match(/function buildTestReport\(\)[\s\S]*?\n  \}\n/) || [""])[0];
check(
  "v1.3.1 테스트 요약 복사 버튼: copy-test-report · buildTestReport(버전·플랫폼·기준 기기·watchSync·건수·HR 파생·HRV·기록 일수·에러 코드) · 클립보드 실패 시 #report-fallback",
  appSrc.includes('data-action="copy-test-report"') && appSrc.includes("function buildTestReport") &&
    appSrc.includes("function copyTestReport") && appSrc.includes('id="btn-test-report"') &&
    appSrc.includes("id=\"report-fallback\"") && appSrc.includes("navigator.clipboard.writeText") &&
    appSrc.includes("execCommand('copy')") &&
    reportFn.includes("'플랫폼: '") && reportFn.includes("'기준 기기: '") && reportFn.includes("'워치 연동: '") &&
    reportFn.includes("'항목별 수신: '") && reportFn.includes("'HR 파생 일수: '") && reportFn.includes("'HRV: '") &&
    reportFn.includes("'총 기록 일수: '") && reportFn.includes("'에러 코드: '"),
  reportFn.slice(0, 400)
);
check(
  "v1.3.1 테스트 요약에 개인 식별자·원시 날짜·건강 수치 미포함 (ws.at·ISO 날짜·bpm·sleepMinutes·rmssd 없음) · 서버 전송 0",
  reportFn.length > 200 && !/ws\.at|toISOString|\d{4}-\d{2}-\d{2}/.test(reportFn) &&
    !/\.bpm|sleepMinutes|rmssd\s*=|bpm:|systolic|diastolic|mmHg|\.bp\b/.test(reportFn) &&
    !/fetch\s*\(|XMLHttpRequest|sendBeacon/.test(reportFn),
  reportFn.slice(0, 400)
);
check(
  "v1.3.2 스타일: .watch-counts · .watch-empty · .report-fallback · .report-text · .bp-line (css/styles.css)",
  [".watch-counts", ".watch-empty", ".report-fallback", ".report-text", ".bp-line"].every((c) => cssSrc.includes(c)),
  null
);

/* ======================================================================
 * 8. v1.3.2 — Health Connect 혈압 읽기(READ_BLOOD_PRESSURE) · 비의료 참고용
 * ==================================================================== */
check(
  "v1.3.2 혈압 코어 API 등록: PulseCore.Watch.bpValidPair·summarizeBp·bpText·bpContext",
  typeof W.bpValidPair === "function" && typeof W.summarizeBp === "function" &&
    typeof W.bpText === "function" && typeof W.bpContext === "function" &&
    C.version === "1.3.3" && HS.VERSION === "1.3.3",
  { core: C.version, hs: HS.VERSION }
);
check(
  "v1.3.2 bpValidPair: 정상(120/80)만 통과 · 역전된 값·범위 밖·비숫자 거부",
  W.bpValidPair(120, 80) === true && W.bpValidPair(60, 30) === true &&
    W.bpValidPair(80, 120) === false && W.bpValidPair(300, 80) === false &&
    W.bpValidPair(120, 160) === false && W.bpValidPair(120, 120) === false &&
    W.bpValidPair(NaN, 80) === false && W.bpValidPair(120, null) === false,
  null
);
const bpSummary3 = W.summarizeBp([
  { systolic: 118, diastolic: 76 }, { systolic: 124, diastolic: 82 }, { systolic: 120, diastolic: 80 },
  { systolic: 90, diastolic: 95 }, { systolic: null, diastolic: 80 }, { systolic: 99, diastolic: 60 }
]);
const bpSummary2 = W.summarizeBp([{ systolic: 116, diastolic: 74 }, { systolic: 120, diastolic: 78 }]);
check(
  "v1.3.2 summarizeBp: 같은 날 여러 번 → 수축기·이완기 각각 중앙값 · count(유효 횟수) · 범위 밖/역전 샘플 제외 · 빈값 null",
  !!bpSummary3 && bpSummary3.systolic === 119 && bpSummary3.diastolic === 78 && bpSummary3.count === 4 &&
    !!bpSummary2 && bpSummary2.systolic === 118 && bpSummary2.diastolic === 76 && bpSummary2.count === 2 &&
    W.summarizeBp([]) === null && W.summarizeBp(null) === null,
  { bpSummary3, bpSummary2 }
);
check(
  "v1.3.2 bpText: '혈압 120/80 mmHg (참고)' · 기록 없음/잘못된 값 → '혈압 기록 없음'",
  W.bpText({ systolic: 120, diastolic: 80, count: 1 }) === "혈압 120/80 mmHg (참고)" &&
    W.bpText(null) === "혈압 기록 없음" && W.bpText({ systolic: 80, diastolic: 120 }) === "혈압 기록 없음",
  null
);
const bpDay = W.buildDailyRecord({
  platform: "health_connect", date: "2026-12-31", restingHr: 52, hrvValues: [], sleepMinutes: 400, steps: 5000,
  bpValues: [{ systolic: 118, diastolic: 76 }, { systolic: 126, diastolic: 82 }, { systolic: 80, diastolic: 90 }],
  originPackages: ["com.sec.android.app.shealth"]
});
check(
  "v1.3.2 buildDailyRecord: bpValues → bp {systolic 122, diastolic 79, count 2}(중앙값) · bp 없으면 null",
  bpDay.reason === "ok" && !!bpDay.record.bp && bpDay.record.bp.systolic === 122 && bpDay.record.bp.diastolic === 79 &&
    bpDay.record.bp.count === 2 && rec0.bp === null &&
    W.buildDailyRecord({ date: "2026-12-31", restingHr: 52, bp: { systolic: 118, diastolic: 78, count: 3 } }).record.bp.systolic === 118,
  bpDay.record && bpDay.record.bp
);

/* 14일 시나리오에 혈압 샘플 추가 — 오늘 2회(118/76, 126/82) → 122/79 count 2 · 어제 1회(120/80) · 나머지 날은 혈압 없음 */
const bp14Raw = Object.assign({}, samRaw, {
  bloodPressure: [
    { dataType: "bloodPressure", value: 118, unit: "mmHg", systolic: 118, diastolic: 76, startDate: "2026-12-31T07:10:00+09:00", endDate: "2026-12-31T07:10:00+09:00", sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch" },
    { dataType: "bloodPressure", value: 126, unit: "mmHg", systolic: 126, diastolic: 82, startDate: "2026-12-31T20:30:00+09:00", endDate: "2026-12-31T20:30:00+09:00", sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch" },
    { dataType: "bloodPressure", value: 80, unit: "mmHg", systolic: 80, diastolic: 90, startDate: "2026-12-31T21:00:00+09:00", endDate: "2026-12-31T21:00:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" },
    { dataType: "bloodPressure", value: 120, unit: "mmHg", systolic: 120, diastolic: 80, startDate: "2026-12-30T08:00:00+09:00", endDate: "2026-12-30T08:00:00+09:00", sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch" },
    { dataType: "bloodPressure", value: 130, unit: "mmHg", systolic: 130, diastolic: 85, startDate: "2026-12-01T08:00:00+09:00", endDate: "2026-12-01T08:00:00+09:00", sourceId: "com.sec.android.app.shealth", deviceType: "watch" }
  ]
});
const bpBuilt = W.buildDailyRecords(bp14Raw, { today: SAM_TODAY, days: 14, utcOffsetMinutes: 540, platform: "health_connect", syncedAt: "2026-12-31T21:30:00+09:00", appVersion: "1.3.2" });
const bpTodayRec = bpBuilt.records.find((r) => r.date === "2026-12-31");
const bpYdayRec = bpBuilt.records.find((r) => r.date === "2026-12-30");
const bpNoneRec = bpBuilt.records.find((r) => r.date === "2026-12-29");
check(
  "v1.3.2 buildDailyRecords 14일(혈압 포함): 14일 모두 레코드 · bpDays 2 · 오늘 bp 122/79 count 2 · 어제 120/80 count 1 · 나머지 bp null · 범위 밖(12-01)·역전 샘플 제외",
  bpBuilt.records.length === 14 && bpBuilt.stats.bpDays === 2 && bpBuilt.stats.received === 14 &&
    !!bpTodayRec && !!bpTodayRec.bp && bpTodayRec.bp.systolic === 122 && bpTodayRec.bp.diastolic === 79 && bpTodayRec.bp.count === 2 &&
    !!bpYdayRec && !!bpYdayRec.bp && bpYdayRec.bp.systolic === 120 && bpYdayRec.bp.diastolic === 80 && bpYdayRec.bp.count === 1 &&
    !!bpNoneRec && bpNoneRec.bp === null &&
    bpBuilt.records.every((r) => r.bp === null || (r.bp.systolic > 90 && r.bp.diastolic > 60)),
  { stats: bpBuilt.stats, today: bpTodayRec && bpTodayRec.bp, yday: bpYdayRec && bpYdayRec.bp }
);
const bpCmpScores = B.recomputeScores(bpBuilt.records.map((r) => Object.assign({}, r)));
const bpBaseCheck = B.computePersonalBaseline(bpBuilt.records, "galaxy_watch", { today: SAM_TODAY, windowDays: 14, hrvMetric: "RMSSD" });
check(
  "v1.3.2 혈압은 점수·기준선 계산에 쓰지 않음: 같은 데이터의 점수·기준선이 bp 유무와 무관하게 동일",
  JSON.stringify(bpCmpScores.map((r) => r.score)) === JSON.stringify(samScores.map((r) => r.score)) &&
    bpBaseCheck.n === samBase.n && bpBaseCheck.bpm.mean === samBase.bpm.mean && bpBaseCheck.hrvN === samBase.hrvN,
  { bpScores: bpCmpScores.slice(0, 3).map((r) => r.score), samScores: samScores.slice(0, 3).map((r) => r.score) }
);
/* mergeDailyRecord — 새 동기화에 혈압이 비어 있으면 이전 혈압을 보존, 새 혈압이 있으면 갱신 */
const bpprev = Object.assign({}, bpTodayRec, { tags: ["운동"], memo: "산책" });
const bpNoBpRec = Object.assign({}, rec0, { bp: null, dedupeKey: bpprev.dedupeKey, id: bpprev.id, date: bpprev.date });
const mergedKeep = W.mergeDailyRecord([bpprev], bpNoBpRec);
const bpNewRec = Object.assign({}, bpNoBpRec, { bp: { systolic: 116, diastolic: 74, count: 1 } });
const mergedNew = W.mergeDailyRecord([bpprev], bpNewRec);
check(
  "v1.3.2 mergeDailyRecord: 새 레코드에 혈압이 없으면 이전 bp 보존(태그·메모도 보존) · 새 bp가 있으면 갱신",
  mergedKeep.action === "update" && mergedKeep.records.length === 1 &&
    JSON.stringify(mergedKeep.records[0].bp) === JSON.stringify(bpprev.bp) &&
    mergedKeep.records[0].tags[0] === "운동" && mergedKeep.records[0].memo === "산책" &&
    mergedNew.records[0].bp.systolic === 116 && mergedNew.records[0].bp.diastolic === 74,
  { keep: mergedKeep.records[0].bp, fresh: mergedNew.records[0].bp }
);
/* bpContext — 개인 기록 기반 참고 요약 (최근 14일 평균 대비) */
const bpCtxRecs = [
  { date: "2026-12-31", bp: { systolic: 122, diastolic: 79, count: 2 } },
  { date: "2026-12-30", bp: { systolic: 120, diastolic: 80, count: 1 } },
  { date: "2026-12-29", bp: { systolic: 118, diastolic: 76, count: 1 } },
  { date: "2026-12-01", bp: { systolic: 200, diastolic: 100, count: 1 } },
  { date: "2026-12-28", bp: null }
];
const bpCtx = W.bpContext(bpCtxRecs, "2026-12-31", bpCtxRecs[0].bp);
check(
  "v1.3.2 bpContext: 최근 14일 평균 120/78 · 오늘 대비 +2/+1 (참고) · 14일 밖(12-01) 제외 · 기록 없으면 null · 금지 표현 0",
  !!bpCtx && bpCtx.avgSystolic === 120 && bpCtx.avgDiastolic === 78 && bpCtx.n === 3 &&
    bpCtx.deltaSystolic === 2 && bpCtx.deltaDiastolic === 1 &&
    bpCtx.text === "내 최근 14일 평균 120/78 mmHg 대비 +2/+1 (참고)" &&
    W.bpContext([], "2026-12-31", { systolic: 120, diastolic: 80 }) === null &&
    FORBIDDEN.filter((t) => bpCtx.text.includes(t)).length === 0,
  bpCtx
);

/* 모의 Health Connect — 혈압 샘플 포함 14일 동기화 */
const bpSamplesMock = [
  { dataType: "bloodPressure", value: 118, unit: "mmHg", systolic: 118, diastolic: 76, startDate: "2026-12-31T07:10:00+09:00", endDate: "2026-12-31T07:10:00+09:00", sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch", platformId: "bp-1" },
  { dataType: "bloodPressure", value: 126, unit: "mmHg", systolic: 126, diastolic: 82, startDate: "2026-12-31T20:30:00+09:00", endDate: "2026-12-31T20:30:00+09:00", sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch", platformId: "bp-2" },
  { dataType: "bloodPressure", value: 120, unit: "mmHg", systolic: 120, diastolic: 80, startDate: "2026-12-30T08:00:00+09:00", endDate: "2026-12-30T08:00:00+09:00", sourceId: "com.sec.android.app.shealth", sourceName: "Samsung Health", deviceType: "watch", platformId: "bp-3" }
];
const bpRawMock = Object.assign({}, hsRaw, { bloodPressure: bpSamplesMock });
const bpCalls = [];
const bpMock = {
  isAvailable: async () => ({ available: true, platform: "android" }),
  checkAuthorization: async () => ({ readAuthorized: [], readDenied: HS.READ_TYPES.slice(), writeAuthorized: [], writeDenied: [] }),
  requestAuthorization: async (o) => { bpCalls.push({ fn: "requestAuthorization", read: o.read, write: o.write }); return { readAuthorized: o.read.slice(), readDenied: [], writeAuthorized: [], writeDenied: [] }; },
  readSamples: async (o) => { bpCalls.push({ fn: "readSamples", dataType: o.dataType, limit: o.limit }); return { samples: bpRawMock[o.dataType] || [] }; },
  openHealthConnectSettings: async () => {},
  showPrivacyPolicy: async () => {}
};
sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: bpMock } };
const stBp = mkState();
const resBp = await HS.connectAndSync(stBp, { today: SAM_TODAY, now: "2026-12-31T21:30:00+09:00", utcOffsetMinutes: 540 });
sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMock } };
const stBpToday = stBp.records.find((r) => r.date === SAM_TODAY);
const stBpYday = stBp.records.find((r) => r.date === "2026-12-30");
check(
  "v1.3.2 모의 Health Connect 혈압 14일: read 6종 요청 · bloodPressure readSamples 호출 · lastCounts.bloodPressure 3 · watchSync.bpDays 2 · 레코드 bp 122/79 count 2",
  resBp.ok === true && resBp.received === 14 &&
    JSON.stringify(bpCalls.find((c) => c.fn === "requestAuthorization").read) === JSON.stringify(HS.READ_TYPES) &&
    bpCalls.some((c) => c.fn === "readSamples" && c.dataType === "bloodPressure") &&
    resBp.counts.bloodPressure === 3 && stBp.settings.watchSync.lastCounts.bloodPressure === 3 &&
    stBp.settings.watchSync.bpDays === 2 &&
    !!stBpToday && !!stBpToday.bp && stBpToday.bp.systolic === 122 && stBpToday.bp.diastolic === 79 && stBpToday.bp.count === 2 &&
    !!stBpYday && !!stBpYday.bp && stBpYday.bp.systolic === 120 && stBpYday.bp.diastolic === 80 && stBpYday.bp.count === 1 &&
    stBp.records.filter((r) => r.bp).length === 2 &&
    stBp.records.every((r) => r.source === "health_connect" && r.device === "galaxy_watch"),
  { res: resBp && { ok: resBp.ok, counts: resBp.counts, stats: resBp.stats }, watchSync: stBp.settings.watchSync, todayBp: stBpToday && stBpToday.bp }
);
const resBp2 = await HS.sync(stBp, { today: SAM_TODAY, now: "2026-12-31T22:00:00+09:00", utcOffsetMinutes: 540, raw: bpRawMock });
check(
  "v1.3.2 혈압 재동기화 멱등 upsert: 14건 update · bp 유지 · bpDays 2 · 태그 보존",
  resBp2.ok === true && resBp2.updated === 14 && resBp2.inserted === 0 && stBp.records.length === 14 &&
    stBp.settings.watchSync.bpDays === 2 &&
    (stBp.records.find((r) => r.date === SAM_TODAY).bp || {}).systolic === 122 &&
    stBp.records.find((r) => r.date === SAM_TODAY).tags[0] === "카페인",
  { ok: resBp2.ok, updated: resBp2.updated, inserted: resBp2.inserted }
);

/* ---------- v1.3.2 정적 점검 — 권한·매니페스트·문구·UI 배선·버전 ---------- */
const patchSrc = read("android-shell/patch-android.mjs");
const keepBlock = (patchSrc.match(/const KEEP_READ = \[([\s\S]*?)\];/) || [])[1] || "";
const keepReads = Array.from(keepBlock.matchAll(/'(android\.permission\.health\.[A-Z_]+)'/g)).map((m) => m[1]);
const manifestSnippet = read("android-shell/health-connect/AndroidManifest.permissions.xml");
const rationaleSrc = read("android-shell/health-connect/HealthConnectPermissionsRationale.md");
const pkgSrc = JSON.parse(read("android-shell/package.json"));
const lockSrc = JSON.parse(read("android-shell/package-lock.json"));
check(
  "v1.3.2 patch-android KEEP_READ: 읽기 6개(READ_BLOOD_PRESSURE만 추가) · WRITE_ 없음 · patch-android 동적 제거 로직 유지",
  keepReads.length === 6 && keepReads.includes("android.permission.health.READ_BLOOD_PRESSURE") &&
    keepReads.every((p) => !/WRITE_/.test(p)) &&
    JSON.stringify(keepReads.slice(0, 5)) === JSON.stringify([
      "android.permission.health.READ_HEART_RATE", "android.permission.health.READ_RESTING_HEART_RATE",
      "android.permission.health.READ_HEART_RATE_VARIABILITY", "android.permission.health.READ_SLEEP", "android.permission.health.READ_STEPS"
    ]) &&
    patchSrc.includes('tools:node="remove"') && patchSrc.includes("pluginHealthPerms.filter((p) => !KEEP_READ.includes(p))") &&
    patchSrc.includes("const stale = new RegExp("),
  keepReads
);
const snippetKeep = Array.from(manifestSnippet.matchAll(/<uses-permission android:name="(android\.permission\.health\.[A-Z_]+)"\s*\/>/g)).map((m) => m[1]);
check(
  "v1.3.2 AndroidManifest.permissions.xml: READ_BLOOD_PRESSURE만 허용(허용 6개) · WRITE_* 허용 0(제거 선언만) · READ_BLOOD_PRESSURE 제거 선언 없음",
  JSON.stringify(snippetKeep.slice().sort()) === JSON.stringify([
    "android.permission.health.READ_BLOOD_PRESSURE", "android.permission.health.READ_HEART_RATE",
    "android.permission.health.READ_HEART_RATE_VARIABILITY", "android.permission.health.READ_RESTING_HEART_RATE",
    "android.permission.health.READ_SLEEP", "android.permission.health.READ_STEPS"
  ]) && snippetKeep.every((p) => !/WRITE_/.test(p)) &&
    !/READ_BLOOD_PRESSURE"[^>]*tools:node="remove"/.test(manifestSnippet) &&
    /WRITE_HEART_RATE" tools:node="remove"/.test(manifestSnippet),
  snippetKeep
);
check(
  "v1.3.2 권한 사유서·개인정보처리방침: 읽기 6개 · READ_BLOOD_PRESSURE 사유 · 혈압 비의료 참고용 표시",
  rationaleSrc.includes("읽기 전용 6개") && rationaleSrc.includes("READ_BLOOD_PRESSURE") &&
    rationaleSrc.includes("수축기/이완기 혈압(mmHg)") &&
    privSrc.includes("6가지 읽기 권한") && privSrc.includes("READ_BLOOD_PRESSURE") === false &&
    privSrc.includes("혈압(Blood Pressure") && privSrc.includes("혈압은 비의료 참고용 수치로만 표시하며") &&
    privSrc.includes(NOTICE),
  null
);
check(
  "v1.3.2 app.js UI 배선: 홈 #home-bp-line(bpText·bpContext) · 설정 정책 '읽기 권한 6개(... 혈압)' · syncBits '혈압 N일' · 혈압 항목 라벨",
  appSrc.includes('id="home-bp-line"') && appSrc.includes("PulseCore.Watch.bpText(todayBp)") &&
    appSrc.includes("PulseCore.Watch.bpContext(S.records, today, todayBp)") &&
    appSrc.includes("읽기 권한 6개(심박 · 안정시 심박 · HRV · 수면 · 걸음 · 혈압)") &&
    appSrc.includes("if (ws.bpDays) syncBits.push('혈압 ' + ws.bpDays + '일');") &&
    appSrc.includes("심박 · 수면 · 걸음 · 혈압을 자동으로 받아와요.") &&
    appSrc.includes("→ 심박 · 안정시 심박 · HRV · 수면 · 걸음 · 혈압 허용."),
  null
);
check(
  "v1.3.3 테스트 요약: 혈압은 건수만(bloodPressure 카운트) · systolic/diastolic/mmHg/.bp 미참조 · 버전 1.3.3",
  reportFn.includes("'항목별 수신: '") && reportFn.includes("countsText(counts)") &&
    !/systolic|diastolic|mmHg|\.bp\b|bloodPressure/.test(reportFn) &&
    appSrc.includes("|| '1.3.3'"),
  null
);
check(
  "v1.3.3 버전·버전표기: android-shell package.json 1.3.3 · package-lock 1.3.3 · README v1.3.3 · READ_BLOOD_PRESSURE 문서화",
  pkgSrc.version === "1.3.3" && lockSrc.version === "1.3.3" && lockSrc.packages[""].version === "1.3.3" &&
    srcMap["README.md"].includes("v1.3.3") && srcMap["README.md"].includes("READ_BLOOD_PRESSURE") &&
    srcMap["README.md"].includes("pulsenote-v10") &&
    read("android-shell/README.md").includes("v1.3.3") &&
    srcMap["js/health-sync.js"].includes("'bloodPressure'"),
  { pkg: pkgSrc.version, lock: lockSrc.version }
);
check(
  "v1.3.2 금지어 목록에 혈압 관련 금지 표현 포함(저혈압·처방) · 프로덕션 파일 히트 0",
  FORBIDDEN.includes("고혈압") && FORBIDDEN.includes("저혈압") && FORBIDDEN.includes("처방") && FORBIDDEN.includes("진단") &&
    FORBIDDEN.includes("치료") && FORBIDDEN.includes("판정") &&
    Object.keys(forbiddenHits).length === 0,
  forbiddenHits
);


/* ======================================================================
 * 9. v1.3.3 — 홈 UX(원시 수신 표시 · 지금 동기화 라벨 · 건수 토스트) · 오타 2건
 * ==================================================================== */
/* 모의: 걸음만 14건 수신(심박 0 · 수면 0 · 혈압 0 · 안정시 심박 없음) → no_rhr 14일 스킵 */
const stepsOnlyRaw = { heartRate: [], restingHeartRate: [], heartRateVariability: [], sleep: [], steps: samRaw.steps, bloodPressure: [] };
const stSteps = mkState();
sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMock } };
const resSteps = await HS.sync(stSteps, { today: SAM_TODAY, now: "2026-12-31T08:00:00+09:00", utcOffsetMinutes: 540, raw: stepsOnlyRaw });
sandbox.Capacitor = { isNativePlatform: () => true, Plugins: { Health: hsMock } };
check(
  "v1.3.3 걸음 14 · 심박 0 시나리오: no_rhr 14일 스킵(레코드 0) · lastCounts.steps 14 · 심박·수면·혈압 0 · watchSync.noRhrDays 14",
  resSteps.ok === true && resSteps.received === 0 && resSteps.inserted === 0 && resSteps.updated === 0 &&
    stSteps.records.length === 0 && resSteps.stats.noRhrDays === 14 &&
    stSteps.settings.watchSync.lastCounts.steps === samRaw.steps.length &&
    stSteps.settings.watchSync.lastCounts.heartRate === 0 && stSteps.settings.watchSync.lastCounts.sleep === 0 &&
    stSteps.settings.watchSync.lastCounts.bloodPressure === 0 && stSteps.settings.watchSync.noRhrDays === 14,
  { res: { ok: resSteps.ok, received: resSteps.received, stats: resSteps.stats }, lc: stSteps.settings.watchSync.lastCounts }
);
check(
  "v1.3.3 원시 수신만 있는 동기화는 점수·기준선을 왜곡하지 않는다(레코드 0 유지 · 기준선 표본 0)",
  stSteps.records.length === 0 && C.Baseline.computePersonalBaseline(stSteps.records, "health_connect", { today: SAM_TODAY }).n === 0,
  stSteps.records.length
);
check(
  "v1.3.3 rawCounts: 걸음만 14건 → { heartRate 0, restingHr 0, hrv 0, sleep 0, steps 14, bloodPressure 0 }",
  JSON.stringify(HS.rawCounts(stepsOnlyRaw)) === JSON.stringify({ heartRate: 0, restingHr: 0, hrv: 0, sleep: 0, steps: samRaw.steps.length, bloodPressure: 0 }),
  HS.rawCounts(stepsOnlyRaw)
);
const rawOnlyFnSrc = (appSrc.match(/function rawOnlyText\(c\) \{[\s\S]*?\n  \}/) || [""])[0];
let rawOnlyFn = null;
try { rawOnlyFn = vm.runInNewContext("(" + rawOnlyFnSrc + ")", {}); } catch (e) { rawOnlyFn = null; }
check(
  "v1.3.3 rawOnlyText: 걸음 14만 → '걸음 14 · 심박 대기 중' · 걸음+수면+혈압 → '걸음 14 · 수면 2 · 혈압 3 · 심박 대기 중' · 모두 0/null → ''",
  typeof rawOnlyFn === "function" &&
    rawOnlyFn({ heartRate: 0, restingHr: 0, hrv: 0, sleep: 0, steps: 14, bloodPressure: 0 }) === "걸음 14 · 심박 대기 중" &&
    rawOnlyFn({ heartRate: 0, restingHr: 0, hrv: 0, sleep: 2, steps: 14, bloodPressure: 3 }) === "걸음 14 · 수면 2 · 혈압 3 · 심박 대기 중" &&
    rawOnlyFn({ heartRate: 0, restingHr: 0, hrv: 0, sleep: 0, steps: 0, bloodPressure: 0 }) === "" &&
    rawOnlyFn(null) === "",
  rawOnlyFn ? rawOnlyFn({ sleep: 0, steps: 14, bloodPressure: 0 }) : null
);
check(
  "v1.3.3 홈 워치 카드(app.js): nDays 0 + lastCounts 걸음·수면·혈압 → rawOnlyText 표시 · 없으면 '아직 받은 워치 기록이 없어요' · 버튼 지금 동기화/워치 연결하기",
  appSrc.includes("const rawOnly = (!nDays && lc) ? rawOnlyText(lc) : '';") &&
    appSrc.includes("rawOnly ? esc(rawOnly) : '아직 받은 워치 기록이 없어요'") &&
    appSrc.includes("(connected ? '지금 동기화' : '워치 연결하기')") &&
    appSrc.includes("bits.push('걸음 ' + c.steps)") && appSrc.includes("bits.push('수면 ' + c.sleep)") &&
    appSrc.includes("bits.push('혈압 ' + c.bloodPressure)") && appSrc.includes("' · 심박 대기 중'"),
  null
);
check(
  "v1.3.3 워치 연결 판정 watchConnected: 권한 허용(authorizedTypes>0) · 동기화 이력(ws.at/lastCounts) · 수신 일수 · 설정 버튼 라벨도 동일",
  appSrc.includes("function watchConnected(H)") && appSrc.includes("UI.watchPerm && H && H.authorizedTypes && H.authorizedTypes(UI.watchPerm).length > 0") &&
    appSrc.includes("if (ws && (ws.at || countsTotal(ws.lastCounts) > 0)) return true;") &&
    appSrc.includes("(watchConnected(H) ? '지금 동기화' : '권한 요청하고 최근 14일 동기화')"),
  null
);
check(
  "v1.3.3 토스트 watchToastSummary: '동기화 완료 · 심박 N · 수면 N · 걸음 N · 혈압 N' (res.counts) · '새로 받은 워치 기록이 없어요' 제거",
  appSrc.includes("const bits = ['동기화 완료',") &&
    appSrc.includes("'심박 ' + (c.heartRate || 0),") && appSrc.includes("'수면 ' + (c.sleep || 0),") &&
    appSrc.includes("'걸음 ' + (c.steps || 0),") && appSrc.includes("'혈압 ' + (c.bloodPressure || 0)];") &&
    !appSrc.includes("새로 받은 워치 기록이 없어요"),
  null
);
/* README.md는 고친 오타를 변경 기록에 그대로 적으므로 스캔에서 제외하고, 코드·문서 원본만 검사한다 */
const typoFiles = FILES.filter((f) => f !== "README.md").concat([
  "android-shell/patch-android.mjs",
  "android-shell/health-connect/AndroidManifest.permissions.xml",
  "android-shell/health-connect/HealthConnectPermissionsRationale.md"
]);
const typoHits = typoFiles.filter((f) => /zhealth|데이터과/.test(read(f)));
check(
  "v1.3.3 오타 0건: 'zhealth'(→ com.google.android.apps.healthdata) · '데이터과'(→ 데이터와) 잔존 0 (README 변경 기록 제외)",
  typoHits.length === 0,
  typoHits
);
check(
  "v1.3.3 오타 교정 확인: patch-android.mjs 'com.google.android.apps.healthdata' · 사유서 '## 읽는 데이터와 사용 사유'",
  patchSrc.includes('com.google.android.apps.healthdata') && !patchSrc.includes("zhealth") &&
    rationaleSrc.includes("## 읽는 데이터와 사용 사유") && !rationaleSrc.includes("데이터과"),
  null
);
check(
  "v1.3.3 카메라 PPG 권한: patch-android.mjs·AndroidManifest.permissions.xml에 CAMERA + uses-feature camera/camera.flash(required=false) · 각 1회(중복 0) · 헬스 읽기 6·쓰기 0 유지",
  patchSrc.includes("android.permission.CAMERA") && patchSrc.includes("android.hardware.camera") &&
    patchSrc.includes("android.hardware.camera.flash") && patchSrc.includes('android:required="false"') &&
    patchSrc.includes("const CAMERA_PERMISSION = 'android.permission.CAMERA'") &&
    (manifestSnippet.match(/android\.permission\.CAMERA/g) || []).length === 1 &&
    (manifestSnippet.match(/uses-feature[^>]*android\.hardware\.camera"/g) || []).length === 1 &&
    (manifestSnippet.match(/uses-feature[^>]*android\.hardware\.camera\.flash"/g) || []).length === 1 &&
    !/CAMERA"[^>]*tools:node="remove"/.test(manifestSnippet) &&
    snippetKeep.length === 6 && snippetKeep.every((p) => !/WRITE_/.test(p)) && keepReads.length === 6,
  {
    camSnippet: (manifestSnippet.match(/android\.permission\.CAMERA/g) || []).length,
    feat: (manifestSnippet.match(/uses-feature/g) || []).length,
    keep: snippetKeep.length
  }
);
check(
  "v1.3.3 버전 범프: core-engine 1.3.3 · health-sync 1.3.3 · sw pulsenote-v10 · app/about/fallback 1.3.3 · package·lock 1.3.3 · README v1.3.3",
  C.version === "1.3.3" && HS.VERSION === "1.3.3" && healthSrc2.includes("const APP_VERSION = '1.3.3'") &&
    swSrc.includes("const CACHE = 'pulsenote-v10'") && !swSrc.includes("pulsenote-v9") &&
    appSrc.includes("appVersion: '1.3.3'") && appSrc.includes("version: '1.3.3'") &&
    appSrc.includes("PulseNote v1.3.3") && appSrc.includes("|| '1.3.3'") &&
    pkgSrc.version === "1.3.3" && lockSrc.version === "1.3.3" && lockSrc.packages[""].version === "1.3.3" &&
    srcMap["README.md"].includes("v1.3.3") && srcMap["README.md"].includes("pulsenote-v10") &&
    read("android-shell/README.md").includes("v1.3.3"),
  { core: C.version, hs: HS.VERSION, pkg: pkgSrc.version }
);

/* ---------- 요약 ---------- */
const total = passed + failures.length;
console.log("\n=== " + passed + "/" + total + " CI checks passed ===");
if (failures.length) {
  console.log("FAILED:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
