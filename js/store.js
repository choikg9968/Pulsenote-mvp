/*
 * PulseNote — 저장·데이터 계층 (UI/저장 레이어).
 * localStorage 영속화, 초기 10일 샘플 데이터, 내보내기, HTML 이스케이프만 담당.
 * PPG·기준선·점수·규칙 계산은 순수 코어(core-engine.js → PulseCore)에 위임합니다.
 * Nothing leaves the device.
 */
(function (global) {
  'use strict';

  const KEY = 'pulsenote.v1';
  const APP_VERSION = 1;

  /* ---------- small helpers ---------- */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDate(s) { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); }
  function todayStr() { return dateStr(new Date()); }
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  function weekdayKo(s) { return WEEKDAYS[parseDate(s).getDay()]; }
  function fmtMonthDay(s) { const d = parseDate(s); return (d.getMonth() + 1) + '/' + d.getDate(); }
  function fmtKoDate(s) { const d = parseDate(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WEEKDAYS[d.getDay()] + '요일'; }
  function fmtTime(ts) { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  /* Escape every dynamic string before it goes into innerHTML. */
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function mean(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i]; return arr.length ? s / arr.length : 0; }

  /* ---------- state ---------- */
  function defaultState() {
    return {
      version: APP_VERSION,
      records: [],
      today: { date: todayStr(), tags: [], sleep: 'ok', memo: '' },
      settings: { reminderOn: true, reminderTime: '08:00', deviceSource: 'phone_ppg', deviceChangedAt: null, measureSeconds: 30, watchSync: null }
    };
  }

  function sortRecords(state) {
    state.records.sort(function (a, b) { return b.ts - a.ts; });
  }

  function isValidState(s) {
    return !!(s && typeof s === 'object' && Array.isArray(s.records) && s.today && typeof s.today === 'object' && s.settings && typeof s.settings === 'object');
  }

  function load() {
    try {
      const raw = global.localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!isValidState(s)) return null;
      if (!Array.isArray(s.today.tags)) s.today.tags = [];
      if (s.today.sleep !== 'short' && s.today.sleep !== 'ok' && s.today.sleep !== 'good') s.today.sleep = 'ok';
      if (typeof s.today.memo !== 'string') s.today.memo = '';
      if (typeof s.settings.reminderTime !== 'string') s.settings.reminderTime = '08:00';
      if (typeof s.settings.reminderOn !== 'boolean') s.settings.reminderOn = true;
      /* v1.1 개인 기준선 기기 — 기존 저장소(필드 없음)는 phone_ppg로 호환 */
      const B = global.PulseCore && global.PulseCore.Baseline;
      if (!B || !B.isDeviceSource(s.settings.deviceSource)) s.settings.deviceSource = 'phone_ppg';
      if (typeof s.settings.deviceChangedAt !== 'string') s.settings.deviceChangedAt = null;
      /* v1.2 측정 모드 — 30초(기본) / 60초(HRV 권장). 기존 저장소(필드 없음)는 30초로 호환 */
      if (s.settings.measureSeconds !== 60) s.settings.measureSeconds = 30;
      /* v1.3 워치(Health Connect) 마지막 동기화 기록 — 없으면 null */
      if (!s.settings.watchSync || typeof s.settings.watchSync !== 'object') s.settings.watchSync = null;
      return s;
    } catch (e) {
      return null;
    }
  }

  function save(state) {
    try {
      global.localStorage.setItem(KEY, JSON.stringify({
        version: state.version,
        records: state.records,
        today: state.today,
        settings: state.settings
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  /* New day -> reset today's quick tags / memo (the record of the previous day stays). */
  function rolloverToday(state) {
    const t = todayStr();
    if (!state.today || state.today.date !== t) {
      state.today = { date: t, tags: [], sleep: 'ok', memo: '' };
      return true;
    }
    return false;
  }

  /* ---------- baselines & scores (계산은 순수 코어 core-engine.js에 위임) ---------- */
  function dailyLatest(records) { return PulseCore.Baseline.dailyLatest(records); }
  function baselineFromRecords(records, dateStr) { return PulseCore.Baseline.baselineFromRecords(records, dateStr); }
  function baselineFor(state, dateStr) { return PulseCore.Baseline.baselineFromRecords(state.records, dateStr); }
  function recomputeAllScores(state) { return PulseCore.Baseline.recomputeScores(state.records); }

  function todayRecord(state) {
    const t = todayStr();
    let best = null;
    state.records.forEach(function (r) { if (r.date === t && (!best || r.ts > best.ts)) best = r; });
    return best;
  }

  /*
   * v1.3 기기별 대표 레코드 — 기준 기기(src)의 오늘 레코드가 있으면 그걸, 없으면 그 기기의 가장 최근 레코드.
   * 기존 todayRecord()는 기기를 가리지 않아, 기준 기기=갤럭시워치인데 오늘 최신이 폰 PPG이면
   * compareToBaseline이 "기기 변경 · 재보정 중"을 잘못 띄우던 문제가 있었다.
   */
  function todayRecordFor(state, src) {
    const B = global.PulseCore && global.PulseCore.Baseline;
    if (!B) return null;
    const want = B.normalizeSource(src);
    const t = todayStr();
    let todayBest = null;
    let latest = null;
    state.records.forEach(function (r) {
      if (!r || B.recordSource(r) !== want) return;
      if (r.date === t && (!todayBest || r.ts > todayBest.ts)) todayBest = r;
      if (!latest || r.ts > latest.ts) latest = r;
    });
    return todayBest || latest;
  }

  function recordById(state, id) {
    for (let i = 0; i < state.records.length; i++) if (state.records[i].id === id) return state.records[i];
    return null;
  }

  function deleteRecord(state, id) {
    const idx = state.records.findIndex(function (r) { return r.id === id; });
    if (idx === -1) return false;
    state.records.splice(idx, 1);
    recomputeAllScores(state);
    return true;
  }

  function addRecord(state, rec) {
    /* A real measurement for today replaces today's sample placeholder record. */
    if (rec.date === todayStr()) {
      state.records = state.records.filter(function (r) { return !(r.date === rec.date && r.isSample); });
    }
    state.records.push(rec);
    sortRecords(state);
    recomputeAllScores(state);
    return rec;
  }

  /* ---------- 10-day sample data (clearly labelled) ---------- */
  const SAMPLE_PLAN = [
    { bpm: 63, rmssd: 48, sleep: 'ok', tags: ['운동'], memo: '저녁에 가벼운 조깅 25분' },
    { bpm: 61, rmssd: 52, sleep: 'good', tags: ['운동'], memo: '푹 잤어요' },
    { bpm: 66, rmssd: 41, sleep: 'short', tags: ['야근'], memo: '새벽 1시 취침' },
    { bpm: 64, rmssd: 45, sleep: 'ok', tags: ['카페인'], memo: '오후 3시 커피 한 잔' },
    { bpm: 60, rmssd: 55, sleep: 'good', tags: [], memo: '' },
    { bpm: 68, rmssd: 37, sleep: 'short', tags: ['음주'], memo: '회식 후 늦게 잠' },
    { bpm: 65, rmssd: 43, sleep: 'ok', tags: ['야근', '카페인'], memo: '' },
    { bpm: 62, rmssd: 50, sleep: 'good', tags: ['운동'], memo: '아침 조깅 40분' },
    { bpm: 63, rmssd: 47, sleep: 'ok', tags: ['카페인'], memo: '' },
    { bpm: 64, rmssd: 46, sleep: 'ok', tags: [], memo: '' }
  ];

  function buildSampleRecords(today, skipDates) {
    const out = [];
    const n = SAMPLE_PLAN.length;
    for (let i = 0; i < n; i++) {
      const date = addDays(today, -(n - 1 - i));
      if (skipDates && skipDates[date]) continue;
      const p = SAMPLE_PLAN[i];
      const d = parseDate(date);
      d.setHours(8, 10 + (i % 3) * 4, 0, 0);
      out.push({
        id: 'sample-' + date,
        date: date,
        ts: d.getTime(),
        bpm: p.bpm,
        rmssd: p.rmssd,
        sleep: p.sleep,
        tags: p.tags.slice(),
        memo: p.memo,
        source: 'sample',
        device: 'phone_ppg',
        hrvMetric: 'RMSSD',
        isSample: true,
        beats: 0,
        score: 0
      });
    }
    return out;
  }

  function syncTodayFromRecord(state) {
    const rec = todayRecord(state);
    if (rec && rec.isSample) {
      state.today = { date: todayStr(), tags: rec.tags.slice(), sleep: rec.sleep, memo: rec.memo || '' };
    }
  }

  function seedSamples(state) {
    const skip = {};
    state.records.forEach(function (r) { if (!r.isSample) skip[r.date] = 1; });
    const adds = buildSampleRecords(todayStr(), skip);
    state.records = state.records.concat(adds);
    sortRecords(state);
    recomputeAllScores(state);
    if (todayRecord(state) && todayRecord(state).isSample) syncTodayFromRecord(state);
    return adds.length;
  }

  function restoreSamples(state) {
    state.records = state.records.filter(function (r) { return !r.isSample; });
    const added = seedSamples(state);
    return added;
  }

  function createInitialState() {
    const s = defaultState();
    seedSamples(s);
    return s;
  }

  function resetAll() {
    try { global.localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    return defaultState();
  }

  /* ---------- JSON export ---------- */
  function buildExport(state) {
    return {
      app: 'PulseNote',
      kind: 'vital-wellness-prototype',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      notice: '비의료 건강관리(웰니스) 참고용 데이터입니다. 이 파일은 기기 안에서만 생성되었습니다.',
      today: state.today,
      settings: state.settings,
      records: state.records.slice().sort(function (a, b) { return a.ts - b.ts; })
    };
  }

  /* Calendar dates for the period ending today, ascending. */
  function rangeDates(today, period) {
    const out = [];
    for (let i = period - 1; i >= 0; i--) out.push(addDays(today, -i));
    return out;
  }

  global.Store = {
    KEY: KEY,
    esc: esc,
    pad: pad,
    dateStr: dateStr,
    parseDate: parseDate,
    addDays: addDays,
    todayStr: todayStr,
    weekdayKo: weekdayKo,
    fmtMonthDay: fmtMonthDay,
    fmtKoDate: fmtKoDate,
    fmtTime: fmtTime,
    mean: mean,
    defaultState: defaultState,
    load: load,
    save: save,
    sortRecords: sortRecords,
    rolloverToday: rolloverToday,
    dailyLatest: dailyLatest,
    baselineFromRecords: baselineFromRecords,
    baselineFor: baselineFor,
    recomputeAllScores: recomputeAllScores,
    todayRecord: todayRecord,
    todayRecordFor: todayRecordFor,
    recordById: recordById,
    deleteRecord: deleteRecord,
    addRecord: addRecord,
    seedSamples: seedSamples,
    restoreSamples: restoreSamples,
    createInitialState: createInitialState,
    resetAll: resetAll,
    buildExport: buildExport,
    rangeDates: rangeDates,
    SAMPLE_PLAN: SAMPLE_PLAN
  };
})(typeof window !== 'undefined' ? window : globalThis);
