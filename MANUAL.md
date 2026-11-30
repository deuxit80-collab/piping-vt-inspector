# 배관 용접 육안검사(VT) 판독 및 NCR 자동화 웹 애플리케이션 매뉴얼

## 1. 시스템 개요 및 개발 아키텍처
본 시스템은 현장 배관 용접부의 육안검사(Visual Testing, VT) 사진을 AI로 즉시 판독하고, **프로젝트 시방서(Project Specification) 최우선 적용**, **회사 표준 다중 페이지 NCR 양식 자동 복제**, **일일 검사 이력(Daily VT Log) 엑셀 추출**까지 한 번에 처리하는 현장 실무용 PWA(Progressive Web App)입니다.

### 검증된 개발 파이프라인 (표준 개발 공식)
1. **1단계 — 핵심 판정 엔진 구축 (Google AI Studio):**
   - 최신 Flash 모델 및 적정 추론 예산(`thinkingBudget: 1024`) 적용
   - `responseMimeType: "application/json"` 기반 8개 구조화 필드 강제 출력
   - 현장 CWI(공인용접검사원) 판정 영점 조절: 정상적인 스테인리스(SUS) TIG 열변색(Heat Tint) 및 헤어라인 연마결은 `ACCEPT` 처리하고, 치명 결함(크랙, 언더컷, 공식, 아크 스트라이크 등)만 `REJECT` 판정
2. **2단계 — 현장 특화 기능 고도화 및 배포 패키징 (Google Antigravity):**
   - 핵심 판독 엔진(`server.ts`) 보호 잠금 후 프론트엔드(`src/App.tsx`) 집중 확장
   - 다중 페이지 NCR 양식 클로너, 사진 자동/수동 슬롯 바인딩, 프로젝트 시방서 우선순위 엔진, 모바일 PWA 매니페스트 통합

---

## 2. 핵심 기능 명세

### ① 규격 적용 우선순위 엔진 (Project Spec Priority)
* **1순위 (최우선 기준): 프로젝트 시방서 (`Project Specification`)**
  - 발주처/현장 시방서 파일(`PDF`, `PNG`, `JPG`, `TXT`) 업로드 또는 핵심 조항 직접 입력 지원
  - 등록 시 `localStorage`에 영구 저장되며, 일반 코드(ASME/API)보다 시방서 조항이 우선 적용되어 합격/불합격을 판정
* **2순위 (보완 기준): 국제 표준 코드 (`Applicable Code`)**
  - `ASME B31.3 (Normal Fluid Service)`
  - `ASME B31.3 (Category M / Severe Cyclic)`
  - `API 1104 (Pipeline Welding)`
  - `ASME BPE / SEMI (반도체·클린룸 오비탈/TIG)`

### ② 8개 구조화 판독 데이터 스키마
판독 결과는 매 실행 시 아래 8개 필드로 일관되게 생성됩니다.
1. `verdict`: 판정 결과 (`ACCEPT` / `REJECT`)
2. `defect_name_ko` / `defect_name_en`: 결함명 (국문 및 영문 표준 용어)
3. `code_reference`: 우선 적용된 프로젝트 시방서 번호·조항 및 참조 표준 코드
4. `observation`: 용접 비드, 토우(Toe), 열영향부(HAZ) 상세 관찰 소견
5. `root_cause`: 결함 발생 추정 원인 (`ACCEPT` 시 `"해당 없음"`)
6. `corrective_action`: 보수 용접, 재작업 등 시정 조치 방안
7. `ncr_summary`: 부적합 보고서용 한 줄 요약 문구
8. 현장 메타데이터 연동: `Line No.`, `Joint No.`, `재질 / 용접법`, `검사원 성명(Inspector)`

### ③ 회사 표준 다중 페이지 NCR 양식 자동 복제 및 사진 바인딩
* **양식 자동 변환 (`[+ 회사 양식 등록]`):** 실제 현장에서 사용하는 회사 NCR 빈 양식(단일 이미지, 다중 이미지, 다중 페이지 PDF)을 업로드하면 레이아웃·결재란·테이블 스타일을 A4 인쇄 규격 HTML/CSS로 자동 복제하여 저장
* **사진 자동/수동 제어:**
  - 판독된 결함 사진이 양식 내 1번 사진 칸(`{{PHOTO_1}}`)에 자동 삽입
  - 사진 박스 직접 클릭 또는 상단 `[+ 사진 추가]` 버튼을 통해 전경 사진, 마킹 사진 등 수동 교체 및 다중 추가 지원
  - 보고서 내 모든 텍스트 직접 편집(`contentEditable`) 및 `[인쇄 / PDF 저장]` 지원

### ④ 일일 육안검사 이력 누적 및 엑셀 다운로드
* 모든 검사 이력은 브라우저 `localStorage`에 자동 저장
* `[검사 이력 CSV(엑셀) 다운로드]` 클릭 시 한글 깨짐 방지(UTF-8 BOM)가 적용된 `.csv` 파일 즉시 생성

---

## 3. 현장 모바일 접속 및 상시 운영 가이드

### A. 즉시 테스트용 임시 터널링 (노트북 실행 중 사용)
노트북(`localhost:3000`) 서버가 켜진 상태에서 외부 스마트폰으로 즉시 접속할 때 사용합니다.
```bash
npx cloudflared tunnel --url http://localhost:3000
```
* 출력된 `https://*.trycloudflare.com` 주소를 스마트폰 크롬에서 연 뒤, 우측 상단 **`⋮` 메뉴 → `홈 화면에 추가`**를 선택하면 바탕화면에 **「배관VT」** 앱 아이콘이 생성됩니다.

### B. 24시간 상시 클라우드 배포 (Render.com 기준)
노트북을 끈 상태에서도 현장에서 24시간 접속하려면 아래 순서로 1회 배포합니다.
1. **GitHub 업로드:** Antigravity 좌측 `Source Control` 탭에서 `Publish to GitHub` (Private 저장소 권장)
2. **Render 웹 서비스 생성:**
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Environment Variables:** `GEMINI_API_KEY` 등록
3. 발급된 `https://*.onrender.com` 주소를 스마트폰 홈 화면에 추가하여 상시 사용

---

## 4. 차기 앱 확장 표준 템플릿 (P&ID–ISO 비교 / 3D 뷰어용)
* **원칙 1 (속도 및 정확도):** Google AI Studio에서 핵심 도면/비전 판독 프롬프트와 JSON 출력 스키마를 먼저 고정한 뒤 Antigravity로 이관
* **원칙 2 (코어 잠금):** 검증된 API 라우트(`server.ts`)는 잠금 처리하고, UI 및 보고서 출력 로직만 단계별로 증분 빌드
