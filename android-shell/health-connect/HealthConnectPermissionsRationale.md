<!-- PulseNote · Health Connect 권한 사용 사유 안내 템플릿 (Play Health apps declaration · 앱 내 고지용) -->
# Health Connect 권한 사용 사유 (PulseNote)

- 앱 이름: PulseNote — 오늘의 컨디션·회복 코치 (`com.pulsenote.app`)
- 분류: 비의료 건강관리(웰니스) — 개인 컨디션 참고 지표와 생활습관 안내
- 접근 방식: **읽기 전용 6개**(v1.3.2에서 혈압 읽기 추가), 쓰기 권한 없음, 최근 14일 조회, 데이터는 기기 안(localStorage)에만 저장, 서버 전송 없음

## 읽는 데이터과 사용 사유

| 권한 | 읽는 데이터 | 사용 사유 |
| --- | --- | --- |
| `android.permission.health.READ_HEART_RATE` | 일반 심박(HR) 시계열 | 안정시 심박 기록이 없는 기기(삼성헬스 → Health Connect)에서 수면 시간대·하위 구간 중앙값으로 안정시 심박을 계산(파생)해 개인 기준선에 사용 |
| `android.permission.health.READ_RESTING_HEART_RATE` | 안정시 심박 | 기록이 있으면 그 값을 우선 사용해 같은 기기 최근 14일 평균 대비 변화(%)를 표시 |
| `android.permission.health.READ_HEART_RATE_VARIABILITY` | HRV(RMSSD) | 같은 기기 최근 14일 평균 대비 HRV 변화(%) 표시 |
| `android.permission.health.READ_SLEEP` | 수면 세션·수면 단계 | 어젯밤 수면 시간을 계산해 부족/보통/푹 잠 구분과 수면 시간 표시 |
| `android.permission.health.READ_STEPS` | 걸음 수 | 그날 걸음 수 표시(점수 가중치에는 넣지 않음) |
| `android.permission.health.READ_BLOOD_PRESSURE` | 수축기/이완기 혈압(mmHg) | 같은 날 측정이 여러 번이면 각각 중앙값으로 하루 참고 수치(`혈압 120/80 mmHg (참고)`)를 만들고 내 최근 14일 평균 대비 차이만 표시. 점수·기준선 계산에는 쓰지 않음 |

## 흐름

1. 사용자가 설정 → **워치 연동 · Health Connect**에서 버튼을 눌러야 권한 시트가 열립니다.
2. 권한을 허용하면 최근 14일 기록을 한 번 읽어 **하루 1건 요약 레코드**로 만듭니다(원시 시계열은 저장하지 않음).
3. 만든 레코드는 기기 안 저장소에만 보관하고 같은 기기 평균 대비 변화(%) 계산에 씁니다.
4. 혈압은 비의료 참고용으로만 표시합니다 — 수치와 내 최근 14일 평균 대비 차이만 보여 주고, 병명 해석·안내에는 쓰지 않습니다.
5. 사용자가 Health Connect 설정에서 권한을 끄면 다음 동기화부터 읽지 않으며, 앱은 폰 카메라 30초 체크로 그대로 동작합니다.

## 정책 고지 (앱 설정 화면·개인정보처리방침과 동일)

- 건강관리·웰니스 개인 추적 전용이며, 보험 인수 · 신용 · 고용 판단에 사용하지 않습니다.
- 광고, 데이터 판매, 제3자 제공에 사용하지 않습니다. 서버가 없으며 건강 데이터를 외부로 전송하지 않습니다.
- 본 앱은 비의료 건강관리(웰니스) 참고용이며, 질병의 진단·치료·예방을 목적으로 하지 않습니다.

## 개인정보처리방침

- 앱 내: `privacypolicy.html` (웹 자산에 포함되어 `android/app/src/main/assets/public/privacypolicy.html`로 복사됨 · `Health.showPrivacyPolicy()`가 표시)
- 공개 URL: https://choikg9968.github.io/Pulsenote-mvp/privacypolicy.html
