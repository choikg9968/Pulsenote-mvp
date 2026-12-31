/*
 * PulseNote — 워치 연동 어댑터 (Health Connect · Capacitor 네이티브 전용, v1.3.0 → v1.3.3 홈 UX·오타 수정)
 * ============================================================================
 * · 웹 브라우저/PWA에서는 아무 것도 하지 않는다(window.Capacitor 없음 → isNative() false).
 *   기존 카메라 30초 PPG 흐름은 100% 그대로 동작하고 콘솔 에러도 0이다.
 * · Capacitor 네이티브(window.Capacitor.isNativePlatform() === true)에서만
 *   @capgo/capacitor-health 플러그인(Capacitor.Plugins.Health)을 호출한다.
 * · 읽기 권한 6개(최소 · 쓰기 0) — v1.3.2에서 READ_BLOOD_PRESSURE만 추가:
 *     READ_HEART_RATE · READ_RESTING_HEART_RATE · READ_HEART_RATE_VARIABILITY · READ_SLEEP · READ_STEPS · READ_BLOOD_PRESSURE
 *   혈압 데이터 타입 이름은 @capgo/capacitor-health 9.0.1 정의에서 'bloodPressure'(샘플: systolic/diastolic mmHg).
 *   혈압은 비의료 참고용으로만 쓰고 점수·기준선 계산에는 넣지 않는다.
 *   삼성헬스→Health Connect 공식 매핑에는 HRV(RMSSD)·안정시 심박이 없어서
 *   READ_HEART_RATE(일반 심박 시계열)를 반드시 포함하고, RHR 기록이 없으면
 *   PulseCore.Watch 가 HR 시계열에서 derivedRestingHr(파생)를 계산한다.
 * · 데이터는 전부 기기 안(Health Connect 로컬 → localStorage)에만 남는다. 서버 전송 0.
 * · 이 파일은 순수 코어(core-engine.js → PulseCore.Watch)의 매핑 함수만 소비한다.
 */
(function (global) {
  'use strict';

  const APP_VERSION = '1.3.3';
  const PLUGIN_NAME = 'Health';
  const MAX_PERMISSION_DAYS = 14;

  const PERMISSIONS = [
    'android.permission.health.READ_HEART_RATE',
    'android.permission.health.READ_RESTING_HEART_RATE',
    'android.permission.health.READ_HEART_RATE_VARIABILITY',
    'android.permission.health.READ_SLEEP',
    'android.permission.health.READ_STEPS',
    'android.permission.health.READ_BLOOD_PRESSURE'
  ];
  const READ_TYPES = ['heartRate', 'restingHeartRate', 'heartRateVariability', 'sleep', 'steps', 'bloodPressure'];
  const WRITE_TYPES = [];
  const TYPE_LABEL = {
    heartRate: '심박(HR)',
    restingHeartRate: '안정시 심박',
    heartRateVariability: 'HRV(RMSSD)',
    sleep: '수면',
    steps: '걸음',
    bloodPressure: '혈압'
  };
  const READ_LIMIT = { heartRate: 5000, restingHeartRate: 200, heartRateVariability: 1000, sleep: 200, steps: 1000, bloodPressure: 200 };

  function core() { return global.PulseCore; }
  function watch() { return global.PulseCore && global.PulseCore.Watch; }

  /* ---------- 네이티브 감지 ---------- */
  function isNative() {
    try {
      return !!(global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform());
    } catch (e) {
      return false;
    }
  }
  function getPlugin() {
    if (!isNative()) return null;
    try {
      const p = global.Capacitor.Plugins && global.Capacitor.Plugins[PLUGIN_NAME];
      return p || null;
    } catch (e) {
      return null;
    }
  }
  /* 네이티브 + 플러그인 준비됨 — 웹에서는 항상 false */
  function isSupported() {
    const p = getPlugin();
    return !!(p && typeof p.readSamples === 'function');
  }

  function errText(e) {
    if (!e) return 'unknown';
    return String(e.message || e.code || e);
  }

  /* ---------- 권한 ---------- */
  async function isAvailable() {
    const p = getPlugin();
    if (!p || typeof p.isAvailable !== 'function') return { available: false, platform: 'web', reason: 'not_native' };
    try {
      const r = await p.isAvailable();
      return { available: !!(r && r.available), platform: (r && r.platform) || 'android', reason: (r && r.reason) || '' };
    } catch (e) {
      return { available: false, platform: 'android', reason: errText(e) };
    }
  }

  async function checkAuthorization() {
    const p = getPlugin();
    if (!p || typeof p.checkAuthorization !== 'function') return null;
    try {
      return await p.checkAuthorization({ read: READ_TYPES, write: WRITE_TYPES });
    } catch (e) {
      return null;
    }
  }

  async function requestAuthorization() {
    const p = getPlugin();
    if (!p || typeof p.requestAuthorization !== 'function') return null;
    try {
      /* 읽기 6종만(심박·안정시 심박·HRV·수면·걸음·혈압) · 쓰기 0 */
      return await p.requestAuthorization({ read: READ_TYPES, write: WRITE_TYPES });
    } catch (e) {
      return { error: errText(e), readAuthorized: [], readDenied: READ_TYPES.slice(), writeAuthorized: [], writeDenied: [] };
    }
  }

  function authorizedTypes(status) {
    if (!status) return [];
    const a = Array.isArray(status.readAuthorized) ? status.readAuthorized : [];
    return READ_TYPES.filter(function (t) { return a.indexOf(t) !== -1; });
  }
  function missingTypes(status) {
    if (!status) return READ_TYPES.slice();
    const a = authorizedTypes(status);
    return READ_TYPES.filter(function (t) { return a.indexOf(t) === -1; });
  }

  async function openHealthConnectSettings() {
    const p = getPlugin();
    if (!p || typeof p.openHealthConnectSettings !== 'function') return false;
    try { await p.openHealthConnectSettings(); return true; } catch (e) { return false; }
  }
  async function showPrivacyPolicy() {
    const p = getPlugin();
    if (!p || typeof p.showPrivacyPolicy !== 'function') return false;
    try { await p.showPrivacyPolicy(); return true; } catch (e) { return false; }
  }

  /* ---------- 원시 샘플 읽기 (최근 N일, 기본 14일 — Health Connect 기본 조회 한도 30일 이내) ---------- */
  async function readRaw(days, now) {
    const p = getPlugin();
    const out = { heartRate: [], restingHeartRate: [], heartRateVariability: [], sleep: [], steps: [], bloodPressure: [], __errors: [] };
    if (!p || typeof p.readSamples !== 'function') { out.__errors.push('no_plugin'); return out; }
    const end = now ? new Date(now) : new Date();
    const span = Math.min(days > 0 ? days : MAX_PERMISSION_DAYS, MAX_PERMISSION_DAYS);
    const start = new Date(end.getTime() - span * 86400000);
    for (let i = 0; i < READ_TYPES.length; i++) {
      const type = READ_TYPES[i];
      try {
        const res = await p.readSamples({
          dataType: type,
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          limit: READ_LIMIT[type] || 500,
          ascending: true
        });
        out[type] = (res && Array.isArray(res.samples)) ? res.samples : [];
      } catch (e) {
        /* 유형 하나가 실패·미지원이어도 나머지로 계속 진행(부분 데이터 허용) */
        out[type] = [];
        out.__errors.push(type + ':' + errText(e));
      }
    }
    return out;
  }

  /* 원시 샘플 건수 — "삼성 헬스 기록이 아직 없는 건지 / 조회·매핑 문제인지" 구분용 (값·날짜는 저장하지 않음) */
  function rawCounts(raw) {
    raw = raw || {};
    const len = function (a) { return Array.isArray(a) ? a.length : 0; };
    return {
      heartRate: len(raw.heartRate),
      restingHr: len(raw.restingHeartRate),
      hrv: len(raw.heartRateVariability),
      sleep: len(raw.sleep),
      steps: len(raw.steps),
      bloodPressure: len(raw.bloodPressure)
    };
  }

  function localDateStr(d, offsetMin) {
    return new Date(d.getTime() + offsetMin * 60000).toISOString().slice(0, 10);
  }

  /*
   * 동기화 — 원시 샘플 → PulseCore.Watch.buildDailyRecords → mergeDailyRecord → recomputeScores.
   *   state: 앱 상태(Store의 S 객체) · opts: { raw?, today?, now?, days?, utcOffsetMinutes?, platform? }
   *   반환: { ok, at, received, inserted, updated, skipped, stats, errors, hrvSwitch } (실패 시 ok:false, code)
   */
  async function sync(state, opts) {
    opts = opts || {};
    const PC = core();
    const W = watch();
    if (!PC || !W) return { ok: false, code: 'no_core', message: '코어를 불러오지 못했어요' };
    if (!state) return { ok: false, code: 'no_state', message: '상태가 없어요' };
    const now = opts.now ? new Date(opts.now) : new Date();
    const offset = typeof opts.utcOffsetMinutes === 'number' ? opts.utcOffsetMinutes : -now.getTimezoneOffset();
    const todayStr = opts.today || localDateStr(now, offset);
    const days = Math.min(opts.days > 0 ? Math.floor(opts.days) : MAX_PERMISSION_DAYS, MAX_PERMISSION_DAYS);
    let raw = opts.raw || null;
    const errors = [];
    if (!raw) {
      if (!isSupported()) return { ok: false, code: 'unsupported', message: 'Android 앱에서만 사용할 수 있어요' };
      raw = await readRaw(days, now.toISOString());
      errors.push.apply(errors, raw.__errors || []);
    }

    const counts = rawCounts(raw);
    const syncedAt = now.toISOString();
    const built = W.buildDailyRecords(raw, {
      today: todayStr,
      days: days,
      utcOffsetMinutes: offset,
      platform: opts.platform || 'health_connect',
      syncedAt: syncedAt,
      appVersion: APP_VERSION
    });

    let records = Array.isArray(state.records) ? state.records : [];
    const prevByKey = {};
    records.forEach(function (r) { if (r) prevByKey[r.dedupeKey || r.id] = r; });
    let inserted = 0;
    let updated = 0;
    let hrvSwitch = false;
    built.records.forEach(function (rec) {
      if (rec.date === todayStr && state.today) {
        rec.tags = Array.isArray(state.today.tags) ? state.today.tags.slice() : [];
        rec.memo = state.today.memo || '';
      }
      const prev = prevByKey[rec.dedupeKey || rec.id] || null;
      if (W.isHrvMetricSwitch(prev, rec)) hrvSwitch = true;
      const m = W.mergeDailyRecord(records, rec);
      records = m.records;
      if (m.action === 'insert') inserted++;
      else if (m.action === 'update') updated++;
    });
    /* 오늘 워치 레코드가 생기면 오늘의 샘플 자리표시자는 치운다(기존 addRecord와 같은 규칙) */
    if (built.records.some(function (r) { return r.date === todayStr; })) {
      records = records.filter(function (r) { return !(r.date === todayStr && r.isSample); });
    }
    records.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    state.records = records;
    PC.Baseline.recomputeScores(state.records);

    /* 오늘 워치 수면이 있으면 오늘의 수면 카테고리를 워치 값으로 맞춘다(점수·1줄 행동 일관성) */
    if (state.today) {
      let todayWatch = null;
      state.records.forEach(function (r) {
        if (r && r.date === todayStr && W.isWatchRecord(r) && (!todayWatch || r.ts > todayWatch.ts)) todayWatch = r;
      });
      if (todayWatch && todayWatch.sleep) state.today.sleep = todayWatch.sleep;
    }

    const s = built.stats;
    const summary = {
      ok: true,
      at: syncedAt,
      received: built.records.length,
      inserted: inserted,
      updated: updated,
      skipped: built.skipped,
      stats: s,
      counts: counts,
      errors: errors,
      hrvSwitch: hrvSwitch
    };
    state.settings.watchSync = {
      at: syncedAt,
      days: days,
      received: built.records.length,
      inserted: inserted,
      updated: updated,
      recordedRhrDays: s.recordedRhrDays,
      derivedRhrDays: s.derivedRhrDays,
      hrvDays: s.hrvDays,
      sleepDays: s.sleepDays,
      stepsDays: s.stepsDays,
      bpDays: s.bpDays,
      noRhrDays: s.noRhrDays,
      hrvSwitch: hrvSwitch,
      lastCounts: counts,
      errors: errors.slice(0, 8)
    };
    return summary;
  }

  /* 연결하기(권한 요청) → 최근 14일 동기화. 이미 권한이 있으면 요청 없이 동기화만. */
  async function connectAndSync(state, opts) {
    opts = opts || {};
    if (!opts.raw && !isSupported()) {
      return { ok: false, code: 'unsupported', message: 'Android 앱에서만 사용할 수 있어요' };
    }
    let status = null;
    let availability = null;
    if (!opts.raw) {
      availability = await isAvailable();
      if (!availability.available) {
        return { ok: false, code: 'unavailable', availability: availability, message: '이 기기에서는 Health Connect를 사용할 수 없어요' };
      }
      status = await checkAuthorization();
      if (!authorizedTypes(status).length) {
        status = await requestAuthorization();
      } else if (missingTypes(status).length) {
        /* 일부(예: HRV·안정시 심박)가 빠져 있으면 한 번 더 요청 — 거부돼도 가용한 것만으로 진행 */
        const second = await requestAuthorization();
        if (second && !second.error) status = second;
      }
      if (!authorizedTypes(status).length) {
        return { ok: false, code: 'denied', status: status, message: '권한이 허용되지 않았어요 — Health Connect에서 읽기 권한을 켜 주세요' };
      }
    }
    const res = await sync(state, opts);
    return Object.assign({ authorized: true, status: status }, res);
  }

  /* ---------- 표시용 도우미 ---------- */
  function lastSyncedAt(state) {
    return state && state.settings && state.settings.watchSync ? state.settings.watchSync.at : null;
  }
  function watchDaysInRange(state, days, today) {
    const PC = core();
    const W = watch();
    if (!PC || !W || !state) return 0;
    const end = today || (global.Store ? global.Store.todayStr() : null);
    if (!end) return 0;
    const from = PC.date.addDays(end, -(days - 1));
    let n = 0;
    (state.records || []).forEach(function (r) {
      if (r && W.isWatchRecord(r) && r.date >= from && r.date <= end) n++;
    });
    return n;
  }
  /* 최근 워치 레코드의 기기(우선순위: 가장 많은 기기 → 최근) */
  function latestWatchDevice(state) {
    const W = watch();
    if (!W || !state) return null;
    const recs = (state.records || []).filter(function (r) { return W.isWatchRecord(r); })
      .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return recs.length ? recs[0].device : null;
  }

  global.HealthSync = {
    VERSION: APP_VERSION,
    PLUGIN_NAME: PLUGIN_NAME,
    MAX_DAYS: MAX_PERMISSION_DAYS,
    PERMISSIONS: PERMISSIONS,
    READ_TYPES: READ_TYPES,
    WRITE_TYPES: WRITE_TYPES,
    TYPE_LABEL: TYPE_LABEL,
    isNative: isNative,
    getPlugin: getPlugin,
    isSupported: isSupported,
    isAvailable: isAvailable,
    checkAuthorization: checkAuthorization,
    requestAuthorization: requestAuthorization,
    authorizedTypes: authorizedTypes,
    missingTypes: missingTypes,
    openHealthConnectSettings: openHealthConnectSettings,
    showPrivacyPolicy: showPrivacyPolicy,
    readRaw: readRaw,
    rawCounts: rawCounts,
    sync: sync,
    connectAndSync: connectAndSync,
    lastSyncedAt: lastSyncedAt,
    watchDaysInRange: watchDaysInRange,
    latestWatchDevice: latestWatchDevice
  };
})(typeof window !== 'undefined' ? window : globalThis);
