# 배관 용접 육안검사(VT) 판독 및 NCR 자동화 시스템

> **현장 배관 용접부 AI 육안검사(VT) 판독 · 프로젝트 시방서 최우선 적용 · 회사 표준 NCR 자동화 PWA**

상세 운영 및 아키텍처 가이드는 **[MANUAL.md](./MANUAL.md)**를 참조하세요.

---

## 🚀 빠른 시작

### 1. 로컬 개발 환경 실행
```bash
npm install
npm run dev
```

### 2. 프로덕션 빌드 및 실행
```bash
npm run build
npm start
```

### 3. 모바일 원격 접속 (Cloudflare Quick Tunnel)
```bash
npx cloudflared tunnel --url http://localhost:3000
```
- 스마트폰 브라우저에서 생성된 `https://*.trycloudflare.com` URL로 접속 후 **[홈 화면에 추가]**하여 PWA로 사용합니다.

---

## 📋 핵심 기능
- **프로젝트 시방서(Project Spec) 최우선 적용 엔진**: ASME/API 표준 코드보다 발주처/현장 시방서 기준을 최우선 판정에 반영
- **현실적 CWI 판정 영점**: SUS TIG Heat Tint/헤어라인 연마결 ACCEPT, 치명 결함(언더컷, 크랙, 핏, 아크스트라이크) 엄격 REJECT
- **회사 표준 다중 페이지 NCR 양식 복제기**: 실제 회사 양식(PDF/이미지) 업로드 시 A4 HTML 템플릿 자동 생성 및 사진/데이터 자동 바인딩
- **수동 사진 다중 제어**: 현장 전경 사진, 도면 마킹 사진 수동 교체 및 추가
- **일일 검사 이력(Daily VT Log)**: 자동 누적 및 UTF-8 BOM 엑셀(CSV) 내보내기
- **모바일 최적화 및 PWA 지원**: 현장 스마트폰 환경 반응형 UI 및 오프라인 홈화면 설치
