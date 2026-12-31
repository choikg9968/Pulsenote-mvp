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

/* SDNN은 RMSSD 기준선에 섞지 않음 · 레거시 phone_ppg 호환 · 기기 소스 5종 */
const sdn = [
  R("2026-12-25", 60, 50, { device: "manual", hrvMetric: "SDNN" }),
  R("2026-12-26", 60, 50, { device: "manual" }),
  R("2026-12-27", 60, 50, { device: "manual" })
];
const bs = B.computePersonalBaseline(sdn, "manual", { today: today });
const legacy = [R("2026-12-24", 60, 50), R("2026-12-25", 60, 50), R("2026-12-26", 60, 50)];
const bl = B.computePersonalBaseline(legacy, "phone_ppg", { today: today });
check(
  "SDNN 분리(hrvN 2/3) · 레거시 기본 phone_ppg 호환 · 기기 소스 5종",
  bs.n === 3 && bs.hrvN === 2 &&
    bl.n === 3 && bl.state === "ready" && B.recordSource(legacy[0]) === "phone_ppg" &&
    JSON.stringify(B.DEVICE_SOURCES.map((x) => x.id)) ===
      JSON.stringify(["phone_ppg", "galaxy_watch", "apple_watch", "oura_ring", "manual"]),
  { sdn: { n: bs.n, hrvN: bs.hrvN }, legacy: { n: bl.n, state: bl.state, src: B.recordSource(legacy[0]) },
    devices: B.DEVICE_SOURCES.map((x) => x.id) }
);

/* ======================================================================
 * 2. 정적 스캔 — 금지 의료 문구 · 임상 오인 표현 · 공식 명칭 · perf 배선
 * ==================================================================== */
const NOTICE = "본 앱은 비의료 건강관리(웰니스) 참고용이며, 질병의 진단·치료·예방을 목적으로 하지 않습니다.";
const FORBIDDEN = ["진단", "치료", "예방", "부정맥", "고혈압", "당뇨", "질환", "질병", "약물", "복용", "조절", "판정", "의심", "위험"];
const FILES = ["index.html", "js/core-engine.js", "js/store.js", "js/charts.js", "js/app.js", "sw.js", "manifest.webmanifest", "README.md"];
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
  "sw.js 캐시 버전 pulsenote-v6 · 구버전 v5 없음",
  swSrc.includes("const CACHE = 'pulsenote-v6'") && !swSrc.includes("pulsenote-v5"),
  null
);
check(
  "v1.2.1 앱 배선: 완료 분석 final:true · 로그 메타 trimmedHead/trimmedHeadMs · appVersion/version 1.2.1",
  appSrc.includes("{ windowMs: totalMs, endT: totalMs, final: true }") &&
    appSrc.includes("trimmedHead:") && appSrc.includes("trimmedHeadMs:") &&
    appSrc.includes("appVersion: '1.2.1'") && appSrc.includes("version: '1.2.1'") &&
    appSrc.includes("PulseNote v1.2.1"),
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

/* ---------- 요약 ---------- */
const total = passed + failures.length;
console.log("\n=== " + passed + "/" + total + " CI checks passed ===");
if (failures.length) {
  console.log("FAILED:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
