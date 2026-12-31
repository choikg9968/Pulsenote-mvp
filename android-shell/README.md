# PulseNote Android 셸 (Capacitor 9 + Health Connect) — v1.3.3

루트의 정적 웹(PWA) 자산을 **그대로** `www/`로 복사해 Capacitor 9 Android 앱으로 감싸는 격리 폴더입니다.
루트 정적 웹(`index.html`, `js/`, `css/`, `sw.js`, `manifest.webmanifest`)은 GitHub Pages 라이브 PWA로 그대로 남아 있고, 이 폴더가 있는 동안에도 웹 화면은 100% 동일하게 동작합니다(웹에서는 `window.Capacitor`가 없어 워치 연동 버튼이 동작하지 않고 "Android 앱에서 사용 가능" 안내만 보입니다).

- 앱 ID(임시): `com.pulsenote.app` · 앱 이름: `PulseNote`
- 플러그인: `@capgo/capacitor-health` 9.0.1 (MPL-2.0, 무료) — Android는 Google Health Connect, iOS는 HealthKit
- 비용 `$0` · 서버 0 · 데이터는 전부 기기 안(`localStorage`)에만 저장 · 사이드로드 APK(Play 등록 없음)

## 폴더 구성

```
android-shell/
├── package.json                    # Capacitor 9.2.x + @capacitor/android + @capgo/capacitor-health
├── capacitor.config.json           # appId com.pulsenote.app · webDir www · SystemBars(insetsHandling native · style DARK · initialViewportFitValueHint cover)
├── build-sync.mjs                  # 루트 웹 자산 → www/ 복사 (수정 없음)
├── patch-android.mjs               # npx cap add android 후 매니페스트를 최소 권한(읽기 6개 · v1.3.2 혈압 추가)으로 패치
├── health-connect/
│   ├── HealthConnectPermissionsRationale.md   # 권한 사용 사유 템플릿 (Play Health apps declaration · 앱 내 고지)
│   └── AndroidManifest.permissions.xml        # 최소 권한 선언 스니펫(참고)
└── README.md
```

`node_modules/`, `www/`, `android/`는 커밋하지 않습니다(빌드할 때마다 생성).

## v1.3.1 엣지-투-엣지 상태바 여백 (실기기 겹침 수정)

Capacitor 9는 Android 15+ 엣지-투-엣지에서 `MainActivity`의 `EdgeToEdge.enable(this)`(생성 템플릿)와 내장 `SystemBars` 플러그인으로 윈도 인셋을 처리합니다. `viewport-fit=cover` 메타가 있는 페이지 + WebView 140+에서는 인셋이 웹으로 넘어와 CSS `env(safe-area-inset-*)`가 실제 상태바·제스처바 높이가 됩니다.

- `capacitor.config.json` → `plugins.SystemBars`: `insetsHandling: "native"`(기본값 유지 — 구형 WebView에서는 네이티브가 WebView를 직접 패딩), `style: "DARK"`(어두운 배경에 흰 상태바 아이콘), `initialViewportFitValueHint: "cover"`(첫 프레임부터 passthrough 계산).
- `css/styles.css` → `.topbar` `padding-top: calc(14px + env(safe-area-inset-top, 0px))`, `.app` `padding-bottom: calc(70px + env(safe-area-inset-bottom, 0px))`, `.tabbar`/`.toast`/`.sheet`의 기존 `env(safe-area-inset-bottom, 0px)` 유지.
- 웹 390px 브라우저에서는 `env(...)`가 0px이라 기존 레이아웃과 동일합니다.
- `MainActivity.java`는 `npx cap add android`가 만드는 생성 파일(이미 `EdgeToEdge.enable(this)` 포함)이라 별도 패치하지 않습니다.

## 로컬 빌드 (APK 만들기)

사전 요구사항: **Node.js 24+**, **JDK 21**, **Android SDK**(platform-tools · cmdline-tools · platform 37 · build-tools). Capacitor 9는 Android **minSdk 26 / compileSdk 37** 기준입니다.

```bash
cd android-shell
npm install                      # 또는 npm ci (package-lock.json이 있을 때)
node build-sync.mjs              # 루트 웹 자산 → www/
npx cap add android              # android/ 네이티브 프로젝트 생성 (최초 1회)
node patch-android.mjs           # 매니페스트 최소 권한 패치(읽기 6개 유지 · WRITE/미사용 health 권한 제거)
npx cap sync android             # www/ → android/app/src/main/assets/public 복사 (privacypolicy.html 포함)
cd android && ./gradlew assembleDebug
# 결과: android/app/build/outputs/apk/debug/app-debug.apk
```

- 웹 코드를 고친 뒤에는 `node build-sync.mjs && npx cap sync android`만 다시 실행하면 됩니다.
- `patch-android.mjs`는 여러 번 실행해도 안전합니다(idempotent). `android/`를 지웠다 다시 만들면 `npx cap add android` → `node patch-android.mjs` → `npx cap sync android` 순서로 다시 실행하세요.
- Release 서명: 러너마다 새 debug 키를 만들면 업데이트 설치가 안 되고 앱을 지워야 합니다(=로컬 데이터 삭제). **고정 keystore 1개**를 만들어 `android-shell/keystore/pulsenote-release.jks`(로컬 보관 · 커밋 금지)로 두고 `android/keystore.properties`(또는 GitHub Secrets `KEYSTORE_B64` · `KEYSTORE_PASSWORD` · `KEY_ALIAS`)로 `assembleRelease`에 서명하세요. 1단계 POC는 `assembleDebug` 사이드로드로 충분합니다.

## GitHub Actions로 APK 빌드 (워크플로 파일은 저장소 밖에 준비)

이 저장소의 Pickle GitHub 앱 권한에는 `workflows` 쓰기가 없어 `.github/workflows/*` 커밋이 HTTP 403으로 거부될 수 있습니다(2026-12-30 이력). 그래서 APK 워크플로 YAML은 저장소에 push하지 않고 **로컬 `vital-wellness-app/android-apk.yml`** 과 PR 본문 안내로만 준비했습니다.

1. GitHub 웹에서 `.github/workflows/android-apk.yml` 새 파일을 만들고 `vital-wellness-app/android-apk.yml` 내용을 그대로 붙여 커밋(또는 로컬에서 `git push`).
2. Actions 탭 → **Android APK (Health Connect)** → Run workflow.
3. 아티팩트 `pulsenote-apk` 다운로드 → 폰에서 "출처를 알 수 없는 앱 설치 허용" 후 APK를 탭해 설치.

워크플로 요약: `ubuntu-latest` + Node 24 + JDK 21(Temurin) + `android-actions/setup-android` → `npm ci` → `node build-sync.mjs` → `npx cap add android` → `node patch-android.mjs` → `npx cap sync android` → `./gradlew assembleDebug` → APK 아티팩트 업로드. 1단계는 debug APK 사이드로드 POC입니다(같은 러너가 매번 새 debug 키로 서명하므로 업데이트 설치 시 앱을 지워야 할 수 있음 — 고정 keystore `assembleRelease` 서명은 2단계에서 `android/app/build.gradle` signingConfigs와 Secrets를 연결해 켭니다).

검증 메모(2026-12-31, 이 샌드박스): `npm install` → `node build-sync.mjs` → `npx cap add android` → `node patch-android.mjs` (v1.3.1 기준 읽기 5개 유지 · 42개 제거 · 2회 실행 idempotent; v1.3.2에서 `READ_BLOOD_PRESSURE` 추가로 읽기 6개 · 제거 41개) → `npx cap sync android`까지 성공 확인(minSdk 26 · compileSdk 37, `privacypolicy.html` → `android/app/src/main/assets/public/`). `./gradlew assembleDebug`는 이 환경에 JDK·Android SDK가 없어 미실행 — GitHub Actions에서 확인합니다.

## 갤럭시워치4 → 삼성헬스 → Health Connect 연결 순서

실기기 1순위 타깃: **Samsung Galaxy Watch 4 → Samsung Health → Google Health Connect**

1. 갤럭시워치4를 폰의 **Galaxy Wearable** 앱으로 페어링하고, **삼성헬스(Samsung Health)** 앱에서 워치를 연결합니다.
2. 삼성헬스 앱 → 오른쪽 위 **⋮(더 보기)** → **설정** → **Health Connect**(또는 "연결된 서비스 · Health Connect")로 들어갑니다.
3. **"Health Connect에 데이터 보내기"** 를 켜고, 항목(심박 · 수면 · 걸음)을 허용합니다.
4. 폰 **설정 → Health Connect → 앱 권한 → PulseNote** 에서 **심박 · 안정시 심박 · HRV · 수면 · 걸음 · 혈압**을 허용합니다(앱의 "권한 요청하고 최근 14일 동기화" 버튼을 누르면 같은 권한 시트가 열립니다).
5. PulseNote 앱 → 설정 → **워치 연동 · Health Connect** → **권한 요청하고 최근 14일 동기화**.

- Android 14 이상은 Health Connect가 OS에 내장되어 있습니다. Android 13 이하는 Play 스토어에서 **"Health Connect by Android"** 를 설치해야 합니다(`Health.isAvailable()`로 확인 후 안내).
- 이후로는 앱을 열 때마다 최근 14일을 자동으로 다시 읽습니다(앱 시작·설정 진입 시). 백그라운드 주기 동기화(WorkManager)와 아침 알림은 2단계입니다.

### 꼭 알아 둘 사실 — 삼성헬스는 HRV·안정시 심박을 Health Connect로 보내지 않는다

2026-12 삼성 공식 문서 기준으로 Samsung Health → Health Connect 공식 매핑에는 **HRV(RMSSD) · 안정시 심박(Resting Heart Rate) · 호흡수 · 스트레스 · ECG** 가 빠져 있습니다(Samsung Health Data SDK도 HRV·안정시 심박을 제공하지 않음). 반면 **일반 심박(Heart Rate) 시계열 · 수면(수면 단계 포함) · 걸음 · 운동 · SpO2 · 혈압 · 혈당 · 체중/체지방 · VO2 max** 는 양방향 동기화됩니다.

그래서 이 앱은:

- 최소 권한에 **`READ_HEART_RATE`** 를 반드시 포함합니다 — 읽기 권한 6개: `READ_HEART_RATE` · `READ_RESTING_HEART_RATE` · `READ_HEART_RATE_VARIABILITY` · `READ_SLEEP` · `READ_STEPS` · `READ_BLOOD_PRESSURE`(v1.3.2) (쓰기 0).
- **v1.3.3(홈 UX·오타 수정)**: 심박(안정시 심박) 없이 걸음·수면·혈압만 수신된 날에도 홈 워치 카드에 받은 항목을 표시(`걸음 14 · 심박 대기 중`), 권한 허용·동기화 이력이 있으면 버튼 라벨 `지금 동기화` + 탭 시 항목별 수신 건수 토스트(`동기화 완료 · 심박 N · 수면 N · 걸음 N · 혈압 N`). 카메라 손가락 PPG(`getUserMedia` + 플래시/torch)가 APK에서 열리도록 `android.permission.CAMERA` + `<uses-feature>` camera · camera.flash(`required="false"`)를 `patch-android.mjs`가 보장합니다(중복 선언 없이 idempotent, 헬스 읽기 6 · 쓰기 0 유지). `patch-android.mjs` 주석의 패키지명 오타를 실제 Health Connect 패키지 `com.google.android.apps.healthdata`로 고쳤습니다.
- **혈압(v1.3.2)**: `@capgo/capacitor-health` 9.0.1의 `bloodPressure` 타입(샘플 `systolic`/`diastolic` mmHg)을 읽어 하루 단위 `bp:{systolic,diastolic,count}`(같은 날 여러 번이면 각각 중앙값)로만 저장합니다. 점수·기준선에는 넣지 않고 홈 참고 표시(`혈압 120/80 mmHg (참고)`)에만 씁니다.
- 안정시 심박 기록이 없으면 **심박(HR) 시계열에서 안정시 심박을 직접 계산(파생, `restingHrSource: 'derived'`)** 합니다: 수면 시간대(수면 세션 구간) HR 샘플이 5개 이상이면 그중 하위 15%의 중앙값(`sleep_low_median`), 아니면 그날 전체 HR의 하위 15% 중앙값(`day_low_median`). 기록이 있으면 그 값을 우선 씁니다(`restingHrSource: 'recorded'`).
- **HRV가 비어 있는 것은 정상 케이스**로 처리합니다(`rmssd: null`, `rmssdOk: false`). HRV 없이도 휴식심박(파생 포함) · 수면 · 걸음만으로 14일 개인 기준선과 변화율이 정상 동작하며, 콘솔 에러·크래시가 없습니다.
- HRV가 들어오면 지표는 **Android = RMSSD, iPhone(HealthKit) = SDNN** 으로 고정 태깅하고 절대 환산·혼용하지 않습니다. 같은 기기에서 지표가 바뀌면 재보정 트리거(`hrvSwitch`)를 세웁니다.

## 검증 상태 (2026-12-31)

- `node tests/ci_check.mjs` (저장소 루트): 순수 코어 단위 + **삼성헬스 시나리오(HRV=0 · restingHR=0 · HR 시계열 + Sleep + Steps만)** + 모의 Health Connect 14일 동기화 + 웹 비활성 안전성 + 금지 문구 스캔 전부 PASS.
- Playwright 390×844 웹 스모크: 카메라 데모 · 토스트 · 기준선 UI · 워치 안내 카드 콘솔 에러 0.
- **미확인(실기기 필요)**: 실제 갤럭시워치4 + 삼성헬스 → Health Connect에서 ① 심박 시계열 · 수면 · 걸음이 실제로 들어오는지(삼성헬스 → Health Connect 동기화 ON 상태), ② HR 파생 RHR 값이 타당한지, ③ APK가 실제 폰에서 설치·동기화 되는지. APK를 빌드해 폰에서 1회 확인이 필요합니다.
