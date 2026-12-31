# PulseNote — 오늘의 컨디션·회복 코치 (프로토타입 v1.3.3 — Android 워치 연동 MVP: Health Connect + 혈압 참고)

> **"복잡한 숫자 20개 대신, 30초 체크 → 오늘 컨디션 점수 1개 + 오늘 바로 할 행동 1줄."**
> v1.1: 신호 품질 게이트(저관류·불안정 차단)에 더해, **기기마다 달라도 같은 기기·같은 지표의 최근 14일 개인 평균 대비 변화율(%)**로 일관되게 추적합니다.
> v1.1.1: 신호 품질 튜닝 표현을 「공개 PPG 데이터셋(BIDMC) 기반 신호 품질 튜닝」으로 순화하고, 식약처 지침서 공식 명칭(`지침서-0091-03`, 2026-02-12 개정)으로 교정했습니다. 측정 중·결과 하단에 실기기 물리 측정용 **신호 세기(perf)** 1줄을 표시하고, GitHub Actions CI(문법 검사·코어 단위 검증·금지 문구 스캔)를 추가했습니다.
> v1.2: 측정 화면에 **손가락 3줄 가이드(위치·압력·움직임)** 와 실패 시 원탭 **「다시 측정하기」 + 이유별 팁**, **30초 (기본) / 60초 (HRV 권장)** 모드 토글, 최근 측정의 **{t, r} 원시 샘플 로그 JSON 저장**(기기명·목표 fps/초·perf·상태·사유, 로컬 생성·서버 전송 0), 홈의 접이식 **14일 기준선 온보딩** 안내를 추가했습니다. 비의료 표현(「간이 RMSSD 추정」 + 상대 기준선 %)은 그대로 유지합니다.
> v1.2.1: 실기기 4조건 실측 로그에서 찾은 버그를 고쳤습니다 — ① 완료된 측정 결과·JSON 메타의 `quality`가 `measuring`(측정 중)으로 남던 문제(완료 호출 `final: true`에서는 게이트 통과·비안정 결과를 최종 품질 **`fair`(양호)**로 확정), ② 카메라 선두 `r <= 1` 워밍업 프레임을 안전하게 제거(`trimmedHead`·`trimmedHeadMs`로 기록, 최대 90프레임·20샘플 보존), ③ 토스트가 버튼 뒤에 겹치지 않도록 `z-index` 최상단(1000) · 하단 탭바 위 안전 여백(`calc(84px + env(safe-area-inset-bottom))`). 캐시 `pulsenote-v6`.
> v1.3.0 (Android 워치 연동 MVP): `android-shell/`(Capacitor 9 + `@capgo/capacitor-health`)로 감싼 Android 앱에서 **Health Connect 읽기 전용 5권한**(심박 · 안정시 심박 · HRV(RMSSD) · 수면 · 걸음)으로 최근 14일을 자동 동기화합니다. 삼성헬스 → Health Connect에 HRV · 안정시 심박이 없어도 **일반 심박(HR) 시계열에서 안정시 심박을 파생(`restingHrSource:'derived'`)**하고, HRV가 비어 있는 것은 정상 케이스로 처리합니다. 웹(PWA)에서는 `window.Capacitor`가 없어 워치 카드가 "Android 앱에서 사용 가능" 안내만 보이고 기존 카메라 PPG 흐름은 그대로입니다. 캐시 `pulsenote-v7`.
> v1.3.1 (실기기 피드백 수정): ① Android 엣지-투-엣지(Capacitor 9 SystemBars passthrough)에서 상단 상태바(`KT 14:29` 등)와 `.topbar` 로고·배지가 겹치던 문제를 `.topbar` `padding-top: calc(14px + env(safe-area-inset-top, 0px))` + `.app` 하단 `env(safe-area-inset-bottom, 0px)`로 고쳤고, `android-shell/capacitor.config.json`에 `SystemBars`(insetsHandling native · style DARK · initialViewportFitValueHint cover)를 명시했습니다. ② `health-sync.js`가 최근 14일 조회 결과 항목별 원시 샘플 건수(`counts: { heartRate, restingHr, hrv, sleep, steps }`)를 `settings.watchSync.lastCounts`에 저장하고, 설정 카드에 `항목별 수신 건수 · 심박 0 · 수면 0 · 걸음 0 · 안정심박 0 · HRV 0` 1줄과 전부 0건일 때 `"Health Connect에 아직 삼성 헬스 기록이 없어요. 워치 착용 후 삼성 헬스 새로고침 → 다시 동기화해 주세요."` 안내를 표시합니다. ③ 설정 카드에 `테스트 요약 복사` 버튼 1개(개인 식별자·원시 날짜·건강 수치 없이 버전·플랫폼·기준 기기·watchSync 상태·항목별 건수·HR 파생 일수·HRV 유무·총 기록 일수·에러 코드만 클립보드 복사, 실패 시 토스트 + 선택 가능한 텍스트 상자). 캐시 `pulsenote-v8`.
> v1.3.2 (Health Connect 혈압 읽기 · 비의료 참고용): `@capgo/capacitor-health` 9.0.1의 혈압 데이터 타입 `bloodPressure`(샘플 필드 `systolic`/`diastolic` mmHg)를 읽기 전용으로 추가했습니다 — 권한 `android.permission.health.READ_BLOOD_PRESSURE` 1개만 늘려 **읽기 6개 · 쓰기 0**(기존 `WRITE_*` 미사용 권한은 계속 `tools:node="remove"`). 최근 14일 혈압 샘플을 하루 단위로 묶어 같은 날 여러 번이면 수축기·이완기 각각 중앙값·횟수(`bp:{systolic,diastolic,count}`)로 워치 일일 레코드에 저장하고 `mergeDailyRecord`가 보존합니다. 홈에는 `혈압 120/80 mmHg (참고)`(기록 없으면 `혈압 기록 없음`)와 내 최근 14일 평균 대비 차이만 표시하며, 설정 카드 항목별 수신 건수에 `혈압 N`·`읽기 권한 6개`로 갱신, `테스트 요약 복사`에는 `혈압` 건수만 넣고 실제 mmHg 값은 넣지 않습니다. 점수·기준선 계산에는 쓰지 않고 병명 표현·해석 없이 개인 기록 기반 참고 요약만 보여 줍니다. 캐시 `pulsenote-v9`.
> v1.3.3 (홈 UX·오타 수정): ① 심박(안정시 심박)이 없어 `no_rhr`로 건너뛴 날에도 최근 14일 원시 수신 건수(`lastCounts`)에 걸음·수면·혈압이 있으면 홈 워치 카드에 받은 항목만(`걸음 14 · 심박 대기 중`) 표시합니다(점수·기준선 계산은 그대로). ② 권한을 허용했거나 동기화 이력·수신 건수가 있으면 홈 버튼 라벨을 `지금 동기화`로 바꾸고, 탭하면 `동기화 완료 · 심박 N · 수면 N · 걸음 N · 혈압 N` 항목별 수신 건수 토스트를 바로 띄웁니다. ③ `patch-android.mjs` 주석의 패키지명 오타(`zhealth` → `com.google.android.apps.healthdata`)와 권한 사유서 제목 오타(`읽는 데이터과` → `읽는 데이터와`)를 고쳤습니다. ④ 카메라 손가락 PPG(`getUserMedia` + 플래시/torch)가 APK에서 열리도록 `android.permission.CAMERA`와 `<uses-feature>`(camera · camera.flash, `required="false"`)를 `patch-android.mjs`·`AndroidManifest.permissions.xml`에 추가했습니다(중복 선언 없이 idempotent, 헬스 읽기 6개·쓰기 0 정책 그대로). 캐시 `pulsenote-v10`.

모바일 우선(390×844) **웹/PWA 프로토타입 + Android 워치 연동 껍데기**입니다. 웹은 의존성 0(순수 HTML/CSS/JS), 서버 0, 비용 `$0`,
모든 기록은 브라우저 `localStorage`에만 저장되며 **영상·생체 데이터를 외부로 전송하지 않습니다.**

- 프로젝트 위치: `vital-wellness-app/prototype/` (기존 프로젝트와 완전 분리)
- 기획·설계 근거: `../PROJECT_BRIEF.md`, `../MVP_SPEC.md`
- 범위: **1안(일반 B2C 공통 코어)** — 이후 2안(운동인 모드)·3안(가족 안심 보드)·워치 연동 확장 슬롯 포함

---

## 1. 화면 구성 (하단 탭 4개)

| 탭 | 내용 |
| --- | --- |
| **홈** | 원형 컨디션 게이지(0~100) + 상태 배지(안정 / 보통 / 회복 권장) + **7일 개인 기준선 대비 변화(예: `+7점`)**, **내 기준선 카드**(선택 기기 기준 보정 상태 / 평소 대비 BPM·HRV `%`, 예: `평소 범위 · BPM +0.6% · HRV −0.9%` 또는 `보정 중 N/3회`), 접이식 **「왜 14일 기준선이 필요할까요?」** 온보딩(`<details>` — 기기별 절대값 대신 같은 기기 최근 14일 평균 대비 변화(%), 3회 이상이면 기준선 · 기기 변경 시 7일 재보정), **오늘의 1줄 행동 카드**(규칙 엔진), 컨디션 태그 퀵 토글(카페인 · 음주 · 야근 · 운동 → 즉시 1줄 행동·점수 재계산), 핵심 3지표(심박 BPM · HRV/RMSSD 추정 ms · 수면/회복 메모), `30초 측정 시작` CTA |
| **측정** | 후면 카메라 + 플래시(torch) 온디바이스 PPG 30초/60초 측정: 상단 **손가락 3줄 가이드**(📍 위치 — 렌즈·플래시를 함께 덮기 · ✋ 압력 — 살짝만 · 🤚 움직임 — 손가락·팔 고정), **측정 모드 토글 `30초 (기본)` / `60초 (HRV 권장)`**(타이머·진행바·수집·코어 분석 창이 선택한 초에 맞춰 동작), 카운트다운, 실시간 캔버스 맥파 파형, 신호 품질(손가락 위치 확인 / 측정 중 / 안정 / 양호 / 신호 불안정 · 재측정 권장), 실시간 BPM·HRV, 결과 확인 → `오늘 기록에 저장`. 측정 실패·`unstable` 시 즉시 **`다시 측정하기`** 원탭 동선 + 이유별 짧은 팁(신호 약함 → 손가락 위치·손 따뜻하게, 움직임 → 팔 고정·힘 빼기, 저조도 → 렌즈·플래시 덮기). 측정 완료·실패 후 **`측정 로그 저장 (JSON)`** 버튼 → 최근 측정의 `{t, r}` 원시 샘플 배열 + 메타(기기명 · 목표 fps/초 · perf · 상태 · 사유 · 선두 트림 프레임 `trimmedHead`/`trimmedHeadMs`)를 로컬 JSON 파일로 다운로드(또는 복사, 서버 전송 0). 측정 중·결과 하단에 **`신호 세기(perf) 0.0124 · 기준 ≥ 0.005`**(실기기 물리 측정 점검용 1줄), 결과 하단에 **`내 평소 대비 · BPM/HRV %`** (보정 중이면 `보정 N/3회`) 표시. 카메라가 없거나 PC/헤드리스에서도 **「데모 파형으로 체험하기」**(정상 30초/60초 · 빠르게 3초/6초)로 끝까지 체험 가능 |
| **추세** | 7일 / 30일 전환, 컨디션 점수 · 심박 · HRV SVG 라인 차트 3종, 태그별 평균 컨디션 비교 막대 + 한 줄 패턴 요약, 기록 목록(개별 삭제 — 2단계 확인), 초기 10일치 **샘플 데이터**(`샘플 데이터` 배지, 삭제/초기화/복원 가능) |
| **설정 · 확장 로드맵** | 아침 체크 알림 시간 저장(ON/OFF), **기준 기기 선택**(스마트폰 손가락 PPG · 갤럭시워치 · 애플워치 · 오우라 링 · 수동·외부 측정기 — "기기마다 절대값이 달라도 같은 기기 내 변화율(%)로 일관되게 추적해요" 안내 + HRV 지표 혼용 금지 안내), 워치 연동 준비 카드(Android Health Connect / Apple HealthKit — `본편 앱 전환 시 연결 예정`·`준비 중`), 확장 모드 미리보기(운동인 모드 2안 · 가족 안심 보드 3안 — `준비 중`), 데이터 JSON 내보내기 / 샘플 다시 불러오기 / 전체 초기화, **비의료 웰니스 고지** |

---

## 2. 로컬 실행 방법

```bash
cd vital-wellness-app/prototype
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000 접속 → 개발자도구 모바일 뷰포트 390×844 권장
```

- `index.html`을 파일(`file://`)로 직접 열어도 화면·데모·저장은 동작합니다.
- 단, **카메라(`getUserMedia`)와 서비스 워커(오프라인)** 는 보안 컨텍스트가 필요하므로
  `http://localhost` 또는 **HTTPS**(예: GitHub Pages)에서만 동작합니다.
- 배포: 이 폴더 전체를 정적 호스팅(GitHub Pages 등)에 그대로 올리면 됩니다. 빌드 과정 없음.
- 배포 저장소 `choikg9968/Pulsenote-mvp`(`main` · `gh-pages` 동기화)에는 프로덕션 파일 + `.github/workflows/ci.yml` + `tests/ci_check.mjs`만 올라갑니다(무거운 벤치마크·스크린샷·Playwright 의존성 없음).

### 코어 vs UI 분리 구조 (B2C 앱 · B2B 버전 공용)

- **순수 코어 — `js/core-engine.js` (`window.PulseCore`)**: PPG 신호처리(BPM·RMSSD·신호 품질), 데모 파형 생성, 개인 7일 기준선, **v1.1 기기별 개인 기준선 정규화**, 컨디션 점수, 1줄 행동 규칙을 담은 DOM·localStorage 독립 모듈입니다. 입력은 배열/객체, 출력은 값/객체뿐이라 브라우저·Node·추후 네이티브 앱·B2B 서버 어디서든 그대로 실행됩니다.
- **UI·저장 계층 — `store.js` · `charts.js` · `app.js` · `index.html` · `css/`**: `PulseCore`를 소비해 localStorage 저장·샘플 데이터·화면·이벤트만 처리합니다. 앞으로 B2C 앱과 B2B(생보사·기업) 버전은 **코어(70~80%)를 공유**하고 화면·DB·운영만 각각 분리해 붙이면 됩니다.

### 파일 구조

```
prototype/
├── index.html               # 4개 뷰 + 측정 화면 스켈레톤 + 메모 시트
├── css/styles.css           # 다크 웰니스 테마 (디자인 토큰·컴포넌트)
├── js/
│   ├── core-engine.js       # ★ 순수 코어(PulseCore): PPG 신호처리·데모 파형, 7일 기준선, 점수, 1줄 행동 규칙 — DOM·localStorage·타이머·네트워크 의존 0 (브라우저/Node 단독 실행)
│   ├── store.js             # [UI·저장 계층] localStorage 영속화, 샘플 10일, 내보내기, esc(), todayRecordFor(기기별 대표 레코드) — 계산은 PulseCore에 위임
│   ├── health-sync.js       # [UI·브리지 계층] 워치 어댑터 — Capacitor 네이티브에서만 @capgo/capacitor-health 호출(웹 비활성), 14일 동기화 → PulseCore.Watch → 머지·재계산
│   ├── charts.js            # [UI 계층] 의존성 없는 SVG 라인 차트
│   └── app.js               # [UI 계층] 화면 렌더링 · 이벤트 · 카메라/데모 측정 세션 · 워치 연동 카드 (PulseCore 소비)
├── icons/                   # icon.svg + icon-192.png / icon-512.png (tests/make_icons.py로 생성)
├── manifest.webmanifest     # PWA 매니페스트 (standalone)
├── sw.js                    # 오프라인 캐시 서비스 워커 (pulsenote-v10)
├── privacypolicy.html       # Health Connect 개인정보처리방침 (GitHub Pages 공개 URL · APK assets에도 복사)
├── android-shell/           # Capacitor 9 Android 껍데기 — package.json · capacitor.config.json · build-sync.mjs · patch-android.mjs · health-connect/ 권한 사유 템플릿 · README.md
├── tests/
│   ├── verify.py            # Playwright 실증 검증 (390×844)
│   ├── verify-report.json   # 최근 검증 결과 (통과 수·측정값)
│   ├── export-sample.json   # JSON 내보내기 결과 예시
│   └── make_icons.py        # PNG 아이콘 생성 스크립트
├── screenshots/             # 대표 스크린샷 (01-home, 02-measure, 03-trends, 04-settings …)
└── README.md
```

---

## 3. 실기기(Android Chrome · 후면 카메라 + 플래시) 테스트 방법

> 브라우저만으로는 **애플워치·갤럭시워치 백그라운드 자동 동기화가 불가능**하므로, 1단계는 폰 카메라 PPG로 UX와 신호처리를 검증하는 단계입니다.

1. **HTTPS로 열기** — 이 폴더를 GitHub Pages 등 HTTPS 호스팅에 올리거나, PC에서 `python3 -m http.server 8000` 실행 후 같은 Wi‑Fi의 안드로이드 Chrome에서 HTTPS 터널로 접속합니다.
   (평문 `http://<PC IP>:8000`은 브라우저가 카메라를 차단합니다. 꼭 필요하면 Chrome `chrome://flags/#unsafely-treat-insecure-origin-as-secure`에 해당 주소를 등록하세요.)
2. 안드로이드 Chrome에서 사이트를 열고 **`측정` 탭 → `카메라로 측정 시작`** 을 누릅니다.
3. 카메라 권한을 **허용**합니다. (권한을 거부하면 안내 카드가 뜨고 데모로 체험할 수 있습니다.)
4. 지원 기기에서는 `track.getCapabilities().torch` 확인 후 **후면 플래시가 자동으로 켜집니다.** 미지원 기기는 “플래시 제어(torch)를 지원하지 않아요” 안내가 표시됩니다.
5. **검지 손가락 지문 면으로 후면 렌즈 + 플래시를 부드럽게 덮습니다.** 힘을 주지 말고, 손을 움직이지 말고 30초 유지합니다.
   - 화면의 `PPG 맥파 파형` 캔버스에 주기적인 물결이 그려지면 신호가 잡힌 것입니다.
   - 품질 배지가 `손가락 위치 확인 → 측정 중 → 안정`으로 바뀌는지 확인합니다.
   - 카메라 미리보기에서 손가락이 빨갛게 비치고, 너무 어둡거나 하얗게 포화되지 않게 하세요. (생각보다 **약하게 대는 것**이 잘 잡힙니다.)
   - 플래시가 켜진 채 30초 이상 두면 손끝이 뜨거울 수 있으니 30초만 측정하세요.
6. 30초 뒤 결과 화면(심박 BPM · HRV 간이 RMSSD 추정 · 감지 맥박 수 · 유효 간격 · 신호 품질)에서 **`오늘 기록에 저장`** → 홈 게이지·점수·1줄 행동·추세에 즉시 반영됩니다.
7. 실측 결과는 `후면 카메라 · 실측` / `카메라 측정` 배지로, 데모 결과는 `데모 파형 · 실제 카메라 아님` / `데모 측정` 배지로 **명확히 구분**됩니다.

### 신호처리 파이프라인 (`js/core-engine.js` → `PulseCore.PPG`)

1. 640×480 후면 영상을 48×48로 축소해 **중앙 영역의 적색(R) 채널 평균**을 약 30fps로 샘플링 (영상은 저장·전송하지 않음)
2. **선두 워밍업 프레임 트림** — 맨 앞에서 연속으로 `r <= 1`인 카메라 첫 프레임(실기기에서 4~6프레임 확인)을 제거(최대 90프레임 · 남은 샘플 20개 보존, `trimmedHead`·`trimmedHeadMs`로 반환)
3. 타임스탬프 기준 **30Hz 균일 격자로 선형 리샘플**
4. 평균(DC) 제거 → **0.7–3.5 Hz 제로위상 대역통과 필터**(2차 Butterworth HP+LP를 정·역방향 2회 적용, 피크 시각 위상 왜곡 제거)
5. 적응 임계값(0.32×RMS) **피크 검출 + 포물선 보간**으로 피크 시각을 30Hz 프레임보다 정밀하게 추정, 불응기 0.30초
6. RR 간격 검증: 0.30–1.70초 범위, 중앙값의 ±35% 벗어나면 제외
7. **BPM = 60 / mean(RR)**, **RMSSD(간이 HRV) = √mean(ΔRR²)** — 연속 유효 간격이 3개 이상일 때만 표시
8. 품질 게이트(창 길이에 비례): ① 유효 간격 ≥ max(3, round(창초×0.5)) (30초 창이면 ≥15개) ② 유효 간격 비율 ≥ 60% ③ 감지 맥박 수(N−1)와 `BPM×창초/60` 정합(±max(2, 30%)) ④ 관류 지수 `perf = 대역통과 RMS / DC ≥ 0.005` — 측정 중·결과 하단에 `신호 세기(perf) 0.0124 · 기준 ≥ 0.005`로 표시(숫자일 때 `toFixed(4)`, 없으면 미표시)
   - 게이트 통과 + 전체 유효 RR 변동계수 < 0.14 + AC/DC > 0.0015 → **안정**
   - 게이트 통과지만 리듬이 불규칙하거나 변동계수가 큼 → 실시간 표시는 **측정 중**, 측정이 끝난 완료 호출(`final: true`)에서는 최종 품질 **양호** (`fair` — 측정 완료 결과·저장 기록·JSON 메타에 `measuring`이 남지 않음)
   - 게이트 실패(예: 30초에 13회 감지·유효 7개로 119 BPM을 주장) → **신호 불안정 · 재측정 권장** (`ok=false`, 결과 저장 차단)
   - 유효 간격 < 3 또는 DC < 12(너무 어두움)·평탄 신호 → **손가락 위치 확인**

---

## 4. 데모 모드 설명

카메라가 없거나(PC·헤드리스·권한 거부) 실제 손가락 측정 전에 흐름을 확인할 때 쓰는 **내장 파형 체험 모드**입니다.

- `js/core-engine.js`의 `PulseCore.PPG.generateDemo()`가 30초 분량의 적색 채널 시계열(약 66 bpm, 호흡에 따른 맥박 간격 변동(RSA) + AR(1) 잡음, 수축기/중복맥파 펄스 템플릿, 저주파 기준선 드리프트, 센서 잡음)을 결정적 시드로 생성합니다.
- 생성된 파형은 **실제 카메라 측정과 완전히 같은 파이프라인**(리샘플 → DC 제거 → 대역통과 → 피크 검출 → RR 검증)을 그대로 통과합니다. 즉 “그래프를 흉내 낸 것”이 아니라 같은 계산 경로를 검증하는 용도입니다.
- 속도 선택: **정상 30초**(실시간 카운트다운) / **빠르게 3초**(같은 30초 분량을 10배속으로 소비). 두 모드의 최종 결과(BPM·RMSSD)는 동일합니다(예: 67 BPM · 53 ms).
- 결과 화면·기록 목록·홈 배지 어디에서도 `데모` 라벨이 붙으며, 실제 측정과 섞이지 않습니다.
- 데모 결과를 저장하면 **오늘의 샘플(가짜) 기록을 대체**하고, 추세 리포트에는 `데모 측정`으로 표시됩니다.

---

## 5. 점수 엔진 · 1줄 행동 규칙 엔진 v1 (`js/core-engine.js` → `PulseCore.Engine` · `PulseCore.Baseline`)

### 컨디션 점수 (0~100, 개인 기준선 대비)

- **기준선** = 해당 날짜 이전 7일(달력일)의 일별 최신 기록 평균. 이전 기록이 3일 이상이면 개인 기준선, 2일 이상이면 그 평균을 사용하고, 부족하면 기본값(심박 65 BPM · RMSSD 45 ms)으로 대체합니다. 변화량(예: `+7점`)은 이전 기록이 2일 이상일 때만 표시합니다.
- `HRV 점수(50%) = clamp(70 + (RMSSD/기준RMSSD − 1) × 100, 0, 100)`
- `심박 점수(30%) = clamp(80 − (심박/기준심박 − 1) × 250, 0, 100)`
- `수면 점수(20%) = 부족 40 / 보통 65 / 푹 잠 85`
- 태그 보정: 음주 −6, 야근 −5, 카페인 −2, 운동 +3
- 상태 배지: **≥75 안정 / 55–74 보통 / <55 회복 권장**

### 오늘의 1줄 행동 (우선순위: 음주 > 야근 > 카페인 > 운동 > 점수 밴드 기본)

| 조건 | 예시 문구 |
| --- | --- |
| 측정 전 | 아직 오늘 측정 기록이 없어요 — 30초 체크로 오늘의 1줄 행동을 받아 보세요. |
| 음주 (회복 밴드) | 음주 다음 날은 회복 우선 — 카페인 대신 물을 두 잔 더 마시고, 저녁엔 20분 가벼운 산책으로 마무리해요. |
| 음주 | 음주 기록이 있는 날 — 오늘은 술을 쉬고, 물을 평소보다 두 잔 더 마셔요. |
| 야근 (회복) | 야근으로 지친 날 — 오후 2시 이후 카페인은 컷하고, 평소보다 30분 먼저 잠자리에 들어요. |
| 카페인 (오후 2시 이후) | 오후 2시가 넘었어요 — 남은 카페인은 컷하고, 대신 물 한 잔을 마셔요. |
| 카페인 (오후 2시 이전) | 오늘 카페인을 마셨다면 오후 2시 이후에는 컷 — 이후엔 물로 바꿔 마셔요. |
| 운동 (안정/보통/회복) | 운동한 날의 좋은 컨디션 — 평소 루틴대로 가고, 밤엔 10분 스트레칭으로 마무리해요. / 운동으로 몸을 쓴 날 … / 오늘은 강도를 낮추고 20분 가벼운 산책만 해요. |
| 태그 없음 · 회복 | 오늘은 회복 우선 — 오후 2시 이후 카페인 컷, 20분 가벼운 산책을 추천해요. |
| 태그 없음 · 보통 | 오늘은 평소 페이스 유지 — 점심 후 10분 걷기와 물 한 컵을 챙겨 보세요. (수면 부족이면 15분 낮잠 제안) |
| 태그 없음 · 안정 | 오늘은 컨디션 좋은 날 — 평소보다 10분 더 움직여도 좋아요. 가볍게 20분 산책을 추천해요. |

태그를 켜고 끄면(또는 수면 느낌·메모를 바꾸면) 점수와 1줄 행동이 **즉시** 다시 계산되어 홈에 반영됩니다.

### v1.1 개인 기준선 정규화 (`PulseCore.Baseline`)

> "일관되게 맞으면 베스트지만, 일관되게 틀려도 평균 대비 변화로 알람이 가능" → **일관성에 초점, 변화율(%)로 비교**.

- **기기 소스 5종**: `phone_ppg`(스마트폰 손가락 PPG) · `galaxy_watch` · `apple_watch` · `oura_ring` · `manual`(수동·외부 측정기). 레코드의 기기 필드는 `device`이며, 없으면 `source`가 기기 id일 때 그 값, 둘 다 아니면 `phone_ppg`로 호환합니다(기존 레코드·샘플 데이터 그대로 동작).
- `computePersonalBaseline(records, source, { today, windowDays = 14, minSamples = 3, hrvMetric = 'RMSSD' })`
  - 같은 `source`의 최근 14일(오늘 포함) **안정 측정(`ok !== false`)** 만 사용 → BPM·HRV 각각 `{ n, mean, median, std(표본 n−1), min, max }`, 보정 상태 `ready`(표본 ≥ 3) / `calibrating`, 진행도 `N/3`.
  - `ok === false`(신호 불안정으로 차단된 측정)는 기준선에서 제외하고 `skippedUnstable`로 셉니다.
- `compareToBaseline(current, baseline, { bpmThresholdPct = 5, hrvThresholdPct = 15, recalibrationBaseline })`
  - 절대값이 아니라 **개인 기준선 대비 변화율(%)** `deltaPct`/`hrvDeltaPct`(소수 1자리)와 해석 배지 `normal`(평소 범위) · `elevated`(주의 · 상승) · `lowered`(주의 · 하락) · `calibrating`(보정 중 N/3회) · `recalibrating`(기기 변경 · 재보정 중 N/3회)을 반환.
  - **기기 변경**: `current.device !== baseline.source` 이면 이전 기기 기준선을 쓰지 않고 `recalibrating`을 반환. 새 기기 기준은 `recalibrationBaseline(records, source, { today })` — **최근 7일 · 최소 3회**로 자동 재보정.
  - **HRV 지표 구분**: 레코드 `hrvMetric` 기본 `RMSSD`. `SDNN`으로 표시된 값은 RMSSD 기준선에 섞지 않습니다(`HRV_METRIC_NOTE` 안내 문구).
  - 예: 폰 PPG RMSSD 기준선 55 ms·현재 60.5 ms → `+10.0%` / 오우라 링 기준선 45 ms·현재 49.5 ms → `+10.0%` (절대값 차이와 무관하게 같은 변화율).

---

## 6. 데이터 저장 · 샘플 데이터 · 내보내기

- 저장 위치: `localStorage["pulsenote.v1"]` — `{ version, records[], today{date,tags,sleep,memo}, settings{reminderOn,reminderTime,deviceSource,deviceChangedAt} }`
- 기록 1건: `{ id, date, ts, bpm, rmssd, rmssdOk, sleep, tags[], memo, source: 'sample'|'demo'|'camera', device: 'phone_ppg'|'galaxy_watch'|'apple_watch'|'oura_ring'|'manual', hrvMetric: 'RMSSD', ok, isSample, beats, quality, score }`
- **초기 샘플 데이터 10일치**(오늘 포함, `isSample: true`, `샘플 데이터` 배지): 운동·야근·음주·카페인 태그와 수면 상태가 섞인 시나리오. 하루 중 실제 측정을 저장하면 **그날의 샘플은 실측/데모 기록으로 교체**됩니다.
- 개별 삭제(기록 목록 → `삭제` → `삭제 확인`), `샘플 데이터 다시 불러오기`(빠진 샘플 날짜만 복원), `전체 초기화`(기록·설정 모두 삭제 → 빈 상태), `JSON 내보내기`(`pulsenote-backup-YYYYMMDD.json` 다운로드).
- 기록을 추가/삭제하면 모든 기록의 점수를 날짜순으로 다시 계산해 기준선이 항상 최신 데이터와 일치합니다.
- XSS 방어: 메모 등 모든 동적 문자열은 `Store.esc()`로 이스케이프해 `innerHTML`에 넣습니다.

---

## 7. 워치 연동 — v1.3.3 Android Health Connect MVP · 확장 포인트

### 7.1 1단계 구현 범위 (완료 · 2026-12-31)

- **네이티브 껍데기**: `android-shell/` (Capacitor 9.2 + `@capacitor/android` + `@capgo/capacitor-health` 9.0.1). 루트 정적 웹 자산은 `build-sync.mjs`로 `www/`에 그대로 복사하며 GitHub Pages PWA는 수정 없이 유지합니다.
- **읽기 전용 최소 권한 6개** (쓰기 0 · 최근 14일 · Health Connect 기본 조회 한도 30일 이내): `READ_HEART_RATE` · `READ_RESTING_HEART_RATE` · `READ_HEART_RATE_VARIABILITY` · `READ_SLEEP` · `READ_STEPS` · `READ_BLOOD_PRESSURE`(v1.3.2).
- **카메라 권한(v1.3.3)**: 손가락 PPG(`getUserMedia` + 플래시/torch)용 `android.permission.CAMERA`와 `<uses-feature android:name="android.hardware.camera" android:required="false" />` · `android.hardware.camera.flash`(`required="false"`)를 `patch-android.mjs`가 보장합니다(이미 있으면 다시 쓰지 않아 중복 선언 0 · idempotent · 카메라 없는 기기에서도 설치 가능). `patch-android.mjs`가 플러그인이 병합하는 나머지 health 권한(WRITE_* 포함)을 `tools:node="remove"`로 제거합니다.
- **혈압은 비의료 참고용**: Health Connect 혈압 샘플(`systolic`/`diastolic` mmHg)을 `bloodPressure` 타입으로 읽어 하루 단위 `bp:{systolic, diastolic, count}`(같은 날 여러 번이면 각각 중앙값 · 유효 범위 수축기 60–250 · 이완기 30–150 · 수축기 > 이완기)로만 저장합니다. 점수·기준선 계산에는 넣지 않고, 홈에 `혈압 120/80 mmHg (참고)` · `내 최근 14일 평균 대비 ±N/±N (참고)`만 표시합니다(기록 없으면 `혈압 기록 없음`). `mergeDailyRecord`는 새 동기화에 혈압이 비어 있으면 이전 값을 보존합니다.
- **삼성헬스 → Health Connect 공식 매핑에는 HRV(RMSSD) · 안정시 심박(RHR)이 없습니다.** 그래서 RHR 기록이 없으면 일반 심박(HR) 시계열에서 안정시 심박을 계산(`PulseCore.Watch.deriveRestingHr`: 수면 시간대 샘플 5개 이상이면 하위 15% 중앙값 `sleep_low_median`, 아니면 그날 하위 15% 중앙값 `day_low_median`)해 `restingHrSource: 'derived'`로 붙입니다. 직접 기록이 있으면 그 값을 우선합니다(`recorded`).
- **HRV가 비어 있는 것은 정상**: `rmssd:null · rmssdOk:false`로 레코드를 만들고 휴식심박(파생 포함) · 수면 · 걸음만으로 14일 기준선 · 변화율 · 점수가 동작합니다.
- **HRV 지표 분리**: Android Health Connect = `RMSSD`, Apple HealthKit = `SDNN` 고정. 환산 · 혼용 금지, 같은 기기에서 지표가 바뀌면 `hrvSwitch` 재보정 트리거.
- **기기 소스 정합성**: `DEVICE_SOURCES` 7종(`phone_ppg` · `galaxy_watch` · `apple_watch` · `oura_ring` · `garmin` · `health_connect` · `manual`). 알 수 없는 device 문자열은 `phone_ppg`로 조용히 떨어뜨리지 않고 `unknown`으로 차단합니다(`recordSource` · `compareToBaseline` → `unknown_device`). `baselineContext()`는 기준 기기의 레코드(`Store.todayRecordFor`)만 비교해 기기 변경 재보정 오표시를 없앴습니다.
- **UI**: 설정 → `워치 연동 · Health Connect` 카드(상태 · 마지막 동기화 · 14일 수신 일수 · HR 파생 일수 · HRV 없음(정상) · 항목별 수신 건수 `혈압 N` 포함 · 권한 6개 버튼 · Galaxy Watch 4 → Samsung Health → Health Connect 순서 `<details>` · 정책 문구 `읽기 권한 6개`), 홈의 워치 요약 1줄 · 혈압 참고 1줄(`#home-bp-line`) · 연동 스트립(네이티브만), 기록 목록의 `워치 자동 · 갤럭시워치` 배지와 수면 시간 · 걸음 수 표시. 웹에서는 "Android 앱에서 사용 가능" 안내만 보입니다.
- **정책 문구**: "건강관리(웰니스) 개인 추적 전용이며, 보험 인수 · 신용 · 고용 판단에 사용되지 않아요." + 기존 비의료 웰니스 고지 + 개인정보처리방침 `privacypolicy.html`.

### 7.2 2단계 이후 연결 지점

| 확장 | 1단계(현재) | 2단계(본편 앱) 연결 지점 |
| --- | --- | --- |
| **Android Health Connect** | **v1.3.2 구현**: `android-shell/`(Capacitor 9) + `js/health-sync.js` + `PulseCore.Watch` — 읽기 6권한(혈압 추가) · 최근 14일 자동 동기화 · HRV 없음/HR 파생 RHR 정상 처리 · 혈압 참고 표시 | 앱 시작 동기화 유지 + WorkManager 백그라운드 워커(2단계) · 아침 로컬 알림 · Play 등록($25 + 12명×14일 closed test) 호출. 레코드 스키마·점수 엔진·차트는 그대로 재사용 |
| **Apple HealthKit** | 설정 화면 `준비 중`(3단계) | HealthKit `HKQuantityType(.heartRate)`, `.heartRateVariabilitySDNN`(또는 RMSSD 지원 시), `.sleepAnalysis` → 같은 레코드 형식으로 주입 |
| **운동인 모드(2안)** | 설정 화면 미리보기 카드 | 같은 `records`/`Engine.computeScore` 공유. 경기·운동 전후 비교 뷰와 회복 타이머는 `tags`에 `경기`/`훈련`을 추가하고 별도 화면만 얹으면 됨 (SwingCheck 연동 여지) |
| **가족 안심 보드(3안)** | 설정 화면 미리보기 카드 | 원시 생체 데이터 대신 **하루 1회 요약(점수·상태 배지·1줄 행동)** 만 공유. 계정·공유가 필요해지면 `Supabase` 전환 (현재는 로컬 전용) |

> 웹(PWA)만으로는 워치의 백그라운드 자동 동기화가 되지 않습니다. 그래서 1단계에서 폰 카메라 PPG·점수·행동 UX를 웹으로 검증하고, 2단계에서 워치 연동을 위해 네이티브로 올리는 2단 전략을 전제로 설계했습니다. 비용은 두 단계 모두 `$0`(기본 API)입니다.

> 참고: 아침 체크 알림은 현재 **시간 설정 저장만** 하며 실제 푸시 발송은 하지 않습니다(설정 화면에 동일 문구 표시). 본편 앱에서 로컬 알림으로 구현할 자리입니다.

---

## 8. 비의료 웰니스 고지 — 문구 유의사항

설정 화면 하단에 아래 문장을 **그대로** 노출합니다(이 고지 문장 외에는 앱 어디에도 의료 행위를 연상시키는 표현이 없습니다).

> 본 앱은 비의료 건강관리(웰니스) 참고용이며, 질병의 진단·치료·예방을 목적으로 하지 않습니다.

- 2026년 식약처 「의료기기와 개인용 건강관리제품(웰니스) 판단기준」(지침서-0091-03, 2026-02-12 개정)의 **비의료 웰니스 범위**(심(맥)박수 등 모니터링, 추이 그래프·색상 표시, 일반적 생활습관·휴식 가이드) 안에서만 문구를 설계했습니다.
- 새 문구를 추가할 때는 **개인의 병명을 단정하거나, 특정 병을 암시하거나, 약 용법을 안내하는 표현을 쓰지 마세요.** 허용 범위는 “개인 평균 대비 안정/피로 추세”와 “휴식·수면·수분·산책·호흡 등 일반 생활습관 제안”입니다.
- 수치의 성격: 카메라 맥파 기반 **참고용 추정치**이며, 같은 자세·같은 시간대에 반복 측정해 **추세**로 보는 용도입니다. 결과 화면과 측정 화면에도 같은 안내를 표시합니다.
- 데이터: 영상은 저장하지도 전송하지도 않으며, 수치·메모는 이 기기의 브라우저에만 저장됩니다.

---

## 9. 검증 (Playwright, 390×844) · GitHub Actions CI

```bash
cd vital-wellness-app/prototype
python3 tests/verify.py          # 필요: Python playwright + Chromium (pip install playwright && playwright install chromium)
```

- 결과: **124/124 체크 통과** — 상세 수치·라벨·통과 내역은 `tests/verify-report.json` 참조
- **GitHub Actions CI** (`.github/workflows/ci.yml`, 배포 저장소): `main` push / PR마다 Node.js 24에서 `node --check` 5개 파일 문법 검사 → `tests/ci_check.mjs`(PulseCore 단위 검증 + 금지 의료 문구·오인 표현 0건 스캔). 의존성 0, 10~20초 내 완료.
- 검증 내용:
  - **v1.3.3**: `tests/ci_check.mjs` **103/103** — 홈 워치 카드 원시 수신 표시(`걸음 14 · 심박 대기 중` — `no_rhr`로 레코드가 없어도 걸음·수면·혈압만 표시, 점수·기준선 동일) · 버튼 라벨 `지금 동기화`(권한 허용·동기화 이력·수신 건수) · 탭 시 `동기화 완료 · 심박 N · 수면 N · 걸음 N · 혈압 N` 토스트 · 오타 0건(`zhealth`·`데이터과` 제거) · `pulsenote-v10` · 버전 1.3.3. Playwright 390×844: 모의 네이티브 `걸음 14 · 심박 0 · 수면 0 · 혈압 0` 시나리오 + 기존 웹·혈압 시나리오 무회귀.
  - **v1.3.2**: `tests/ci_check.mjs` **92/92** — `READ_BLOOD_PRESSURE` 1개만 추가(읽기 6 · 쓰기 0, `WRITE_BLOOD_PRESSURE`는 `tools:node="remove"` 유지) · `bloodPressure` 타입 확인 · 하루 여러 번 측정 → 수축기/이완기 중앙값 · `bp:{systolic,diastolic,count}` 저장 · `mergeDailyRecord`가 혈압 보존 · 범위 밖 샘플 제외 · `bpText`/`bpContext` 참고 요약 · 모의 Health Connect 14일 시나리오(혈압 샘플 포함)에서 `lastCounts.bloodPressure` · `watchSync.bpDays` · 홈 `혈압 N/M mmHg (참고)` · 기록 없으면 `혈압 기록 없음` · 설정 카드 `혈압 N`·`읽기 권한 6개` · 테스트 요약에 혈압 건수만(실제 mmHg 수치 부재) · `pulsenote-v9` · 금지 의료 문구 0건(금지어 목록에 혈압 관련 금지 표현 추가). Playwright 390×844: 웹 무회귀 + 모의 네이티브 혈압 포함 14일 시나리오.
  - **v1.3.1**: `tests/ci_check.mjs` **74/74** — 상단 `.topbar` `padding-top: calc(14px + env(safe-area-inset-top, 0px))` · `.tabbar`/`.app` 하단 safe-area · `SystemBars` 설정(insetsHandling native · style DARK · viewport-fit cover) · 버전 1.3.1 · `health-sync.js` `rawCounts`(5종) · 동기화 후 `watchSync.lastCounts` 저장 · 전부 0건 동기화(ok true · received 0 · 다섯 항목 모두 0) · 설정 카드 `#watch-counts` 항목별 수신 건수 · 전부 0건 안내 1줄 · `테스트 요약 복사`(버전·플랫폼·기준 기기·watchSync·건수·HR 파생·HRV·기록 일수·에러 코드, 원시 날짜/수치 미포함) · 실패 시 `#report-fallback`. Playwright 390×844 스모크: 상태바 여백 시뮬레이션 · 0건 안내 · 복사 동작.
  - **v1.3.0 워치 연동**: `tests/ci_check.mjs` **62/62** — ① 미지 device(`smartphone_ppg`) → `unknown` 차단 · phone_ppg 기준선 안 썪임 · 비교 `unknown_device`, ② `garmin` · `health_connect` 기기 소스 등록, ③ RMSSD/SDNN 분리 · 지표 전환 감지, ④ `buildDailyRecord` 픽스처(RHR 52 · HRV [38,44,41]→41 · 수면 402→ok · 걸음 6842 · galaxy_watch), ⑤ `deriveRestingHr`(수면 창 우선 · 하위 15% 중앙값), ⑥ **삼성헬스 시나리오(HRV=0 · restingHR=0 · HR 시계열 + Sleep + Steps만, 14일)** → 전부 HR 파생 레코드 · HRV null 정상 · 기준선 ready · 점수 유한, ⑦ 모의 Health Connect 14일 동기화(read 5종 · write [] → 14일 머지 → recompute → watchSync · 재동기화 멱등 upsert · 태그 보존 · 오늘 수면 반영), ⑧ 웹 환경(no Capacitor)에서 `isNative/isSupported` false · 플러그인 호출 0 · 예외 0, ⑨ 권한 일부 허용 · 전부 거부 · 정책 문구 · 정적 배선. Playwright 390×844 웹 스모크: 콘솔 에러 0 · 워치 안내 카드 · 기존 카메라 데모 · 토스트 · 기준선 UI.
  - **v1.2.1**: `tests/ci_check.mjs` **32/32** — 선두 `r <= 1` 워밍업 6프레임 트림(`trimmedHead 6`·200 ms, 데모 안정 유지) · 정상 신호는 트림 0 · 안전 한도(전부 `r=0` → 90프레임·`too_dark`) · 완료 측정 최종 품질(게이트 통과·비안정: 실시간 `measuring` → 완료 `fair`/`양호`) · 앱 배선(`final: true`·로그 메타 `trimmedHead`·버전 1.2.1) · 토스트 `z-index 1000`·하단 안전 여백 · `pulsenote-v6` 캐시 · BIDMC 자동 벤치마크 10개 시나리오 전 지표 동일(무회귀)
  - **v1.2**: `tests/ci_check.mjs` **26/26**(60초 모드 코어 호환 — 데모 60초 67 BPM · 52 ms · 안정 · perf 0.0102 · 유효 간격 65, 저관류 60초도 unstable 차단, 측정 가이드 3줄 · 원탭 재시도 · 30/60초 토글 · `{t, r}` 로그 로컬 JSON · `<details>` 온보딩 · `pulsenote-v5` 캐시) · Playwright 390×844(콘솔 에러 0, 데모 30초/60초 토글 완주, 실패 로그 저장 버튼 노출, 온보딩 펼침, 가로 오버플로 0)
  - **v1.1.1**: 프로덕션 파일 의료 오인 표현 0건 · 식약처 지침서 공식 명칭(`지침서-0091-03`, 2026-02-12 개정) 교정 · 서비스 워커 캐시 `pulsenote-v4` · 측정 중(`#m-live-perf`)·결과(`#result-perf`) `신호 세기(perf) 0.0106 · 기준 ≥ 0.005` 1줄 표시(`toFixed(4)`)
  - 코어 분리: `PulseCore`가 DOM·저장소 없이 PPG(데모 67 BPM·53 ms·안정)·7일 기준선·점수·1줄 행동을 단독 계산, `core-engine.js`에 DOM·localStorage·타이머·네트워크 API 0건
  - **v1.1 개인 기준선(코어)**: ① 동일 기기 안정 3회 → `ready`·평균/중앙값/표준편차·`deltaPct` 정확, ② `ok=false` 불안정 측정 제외(`skippedUnstable`), ③ 기기 변경 → 새 기기 기준 자동 분리·`calibrating`/`recalibrating`(7일·3회), ④ 이기종 절대값 차이(폰 55 ms vs 오우라 45 ms)에도 각 기기 기준 변화율(%) 정상, ⑤ 레거시 기본 `phone_ppg` 호환·5개 기기 소스·HRV RMSSD/SDNN 혼용 금지
  - **v1.1 UI**: 홈 내 기준선 카드(기기명·평소 범위·`BPM +0.6% · HRV −0.9%`·표본 10회), 측정 결과 `내 평소 대비 BPM/HRV %`(보정 중엔 `보정 0/3회`), 설정 기준 기기 5종 선택·변경 시 저장소 반영·자동 재보정 토스트·홈 `재보정 중 0/3회`·기기 복귀 시 즉시 `평소 대비 %` 복귀
  - 4개 탭 전환 · 콘솔 에러/페이지 에러 0 · 모든 화면 가로 오버플로 0(`scrollWidth ≤ 390`)
  - 홈: 게이지·배지·기준선 변화·1줄 행동·3지표·태그 4종·샘플 배지
  - 태그 토글(카페인·야근·음주·운동) → 1줄 행동·점수 즉시 변경/복귀, 4종이 각각 다른 문구 생성
  - 메모 시트: 수면 선택·메모 저장 → 점수 반영, `<img onerror>` 주입 시 실행/생성 0(문자열로만 표시), 추세 목록에서도 동일
  - 데모 가속(3초) 완주: 품질 라벨 `측정 중 → 안정`, 실시간 BPM, 캔버스 파형, 결과 BPM 67 · RMSSD 53 ms · 품질 안정, `데모 측정 · 실제 카메라 아님` 라벨
  - 저장 → 홈 배지 `데모 측정`, 오늘 샘플이 데모 기록으로 교체(총 10건), 점수 77 · `+11점`, 1줄 행동 재계산
  - 추세: 차트 3종, 7일(7건)/30일(10건) 전환, 태그 막대 4종, 패턴 요약 문장, 기록 삭제(취소/확인), 샘플 복원
  - 설정: 워치·확장 슬롯 `준비 중`/`본편 앱 전환 시 연결 예정`, 고지 문장, 알림 토글·시간 07:30 저장·원복
  - JSON 내보내기(다운로드 파일 파싱), 전체 초기화(취소/확인 → 빈 상태), 샘플 복원, 새로고침 후 localStorage 유지
  - 금지 의료 문구 0건(UI 렌더링 텍스트 + 소스 파일, 필수 고지 문장 제외)
  - 데모 정상 30초 완주(30.1초, 카운트다운 30→1, 결과 67 BPM · 53 ms 일치, `안정` 도달)
  - PWA: manifest 유효, 서비스 워커 `activated`, **오프라인 재로드에서도 앱 셸 표시**
  - 카메라: 가짜 카메라 장치로 `getUserMedia` 시작·실시간 미리보기·캔버스·중지 확인(실제 플래시는 미검증), 카메라 없음/거부 시 안내 카드 + 데모 대안
- 대표 스크린샷(`screenshots/`): `01-home.png`, `02-measure.png`(데모 측정 중), `02-measure-result.png`(측정 완료), `03-trends.png` · `03-trends-pattern.png` · `03-trends-records.png` · `03-trends-30d.png`, `04-settings.png` · `04-settings-bottom.png`, `05-home-after-save.png`, `06-measure-idle.png`, `07-home-empty.png`, `08-camera-fake-device.png`, **`11-home-baseline.png`(홈 내 기준선 카드) · `12-settings-device.png`(설정 기준 기기 선택) · `13-measure-result-baseline.png`(측정 결과 평소 대비 %)**

### 확인된 한계 (실기기 미검증 포함)

- **실제 손가락 + 후면 플래시에서의 PPG 정확도는 실기기(Android Chrome)에서 미검증**입니다. 이 환경(헤드리스 Chromium + 가짜 카메라 장치)에서는 `getUserMedia`·캔버스·중지 흐름만 확인했고, `torch` 제어는 가짜 장치가 지원하지 않아 실제 발광도 확인하지 못했습니다.
- 손가락 위치 구분은 어림 규칙(어두움·포화·주기성·AC/DC)이라 주변광·누르는 힘·손 움직임에 민감합니다. 같은 자세·같은 시간대 반복 측정으로 추세를 보는 용도로만 설계했습니다.
- 30Hz 카메라 프레임 기반 피크 시각 추정은 프레임 간격(≈33ms) 한계가 있어 RMSSD는 **간이 추정치**입니다(워치/링의 연속 측정보다 데이터가 얇음).
- 아침 알림은 시간 저장만 되고 실제 알림 발송은 없습니다(브라우저 프로토타입 한계).
- 워치 연동(Health Connect)은 Android 앱 껍데기(`android-shell/`)에서 구현했고, **실기기(갤럭시워치4 + 삼성헬스 → Health Connect → APK 설치) 동기화는 아직 미검증**입니다(v1.3.1은 실기기에서 본 상단 상태바 겹침·0건 안내·테스트 요약 복사를 반영했고, v1.3.2의 혈압 읽기(`READ_BLOOD_PRESSURE`)와 v1.3.3의 홈 워치 카드(`걸음 14 · 심박 대기 중` · `지금 동기화` · 건수 토스트)도 모의 플러그인으로만 검증했고, APK 재설치 후 확인이 필요합니다 — 삼성헬스가 혈압을 기록하는 경우에만 값이 들어오며, 손목형 워치 단독 측정 혈압은 기기에 따라 없을 수 있습니다). Apple HealthKit은 3단계 예정입니다.
- 계정·다기기 동기화·가족 공유는 없습니다(로컬 전용). 브라우저 저장소를 지우면 기록도 사라지므로 JSON 내보내기로 백업하세요.
- 오프라인 캐시는 최초 1회 온라인 방문 후 서비스 워커가 활성화된 상태에서 동작합니다.

---

## 10. 다음 단계 제안

1. **실기기 신호 검증**: 안드로이드 Chrome 실기기에서 30초 × 여러 회 측정 → 손가락 누르는 힘·위치별 품질 배지와 BPM 안정성 튜닝(플래시 강도, 노출 고정, ROI 축소 등).
2. **점수·행동 규칙 캘리브레이션**: 실사용 2주 데이터로 기준선(7일/14일)과 가중치 조정.
3. **네이티브 래퍼 전환 여부 결정**: 워치 연동(Health Connect/HealthKit) 포함 Flutter/React Native 전환 → 같은 UI·로직·레코드 스키마 재사용.
4. **수익화 경계(MVP_SPEC 기준)**: 무료 = 하루 1회 측정·오늘 점수·7일 기록 / 프리미엄 = 무제한 측정·30/90일 리포트·태그 분석·운동인 모드·가족 공유.
