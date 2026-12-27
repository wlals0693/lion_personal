# STYLAI

내 옷 사진으로 옷장을 관리하고, 구매 예정 옷과 기존 옷을 비교하며 코디를 저장하는 서비스입니다.

- 사진 등록: Claude가 만든 의류 정보 초안을 사용자가 확인·수정한 뒤 저장합니다.
- 코디: 보유 옷·날씨·선택한 분위기를 바탕으로 최대 4개를 한 번에 분석합니다. 다음 코디를 볼 때 추가 호출하지 않습니다.
- 구매 분석: 실물 사진이나 쇼핑 캡처에서 대상 한 벌을 선택하고, 보유 옷과의 공통점·차이와 코디를 확인합니다. 구매 확정 전에는 옷장에 추가하지 않습니다.
- 컬렉션: 직접 만들거나 마음에 드는 코디를 저장·편집합니다. 실제 착용 기록과 예정 기록은 구분합니다.
- 계정 저장: Supabase Auth·Postgres·비공개 Storage를 사용합니다. 마지막 코디 분석은 같은 탭에서 새로고침 시 복원합니다.

## 로컬 실행

Node.js 22 이상과 npm이 필요합니다. 실제 서비스는 Supabase와 Bedrock 설정이 필요합니다.

```bash
npm ci
# .env.example을 .env.local로 복사하고 실제 값 설정
npm run dev
```

기본 환경 예제는 실제 AI가 꺼진 상태입니다. 실제 계정 앱은 `WARDROBE_RELEASE_MODE=live`, AI는 `WARDROBE_AI_PROVIDER=bedrock`, `WARDROBE_AI_ENABLED=true`를 명시합니다. Supabase 서버 인증과 공용 DB 요청 한도 검증이 성공해야 유료 요청을 보냅니다.

키는 서버 환경에만 보관하세요. `AWS_BEARER_TOKEN_BEDROCK`과 `SUPABASE_SERVICE_ROLE_KEY`에 `NEXT_PUBLIC_`를 붙이지 않습니다. production에서는 개발용 인증 예외가 적용되지 않습니다.

## 검증

```bash
npm test          # 합성 이미지·모의 응답, 외부 fetch 차단
npm run typecheck
npm run test:web # 별도 production 빌드 + PC/모바일 브라우저 + 모의 계정 격리
```

브라우저 검증에는 로컬 Chrome이 필요합니다. 개인 사진이나 `.env.local`을 테스트 빌드에 복사하지 않으며, 실제 모델·원격 DB를 호출하지 않습니다. 테스트 결과·빌드 캐시는 Git에서 제외됩니다.

## 운영

```bash
npm run build
npm run start -- --hostname 127.0.0.1 --port 3000
```

EC2 배포와 업데이트 순서는 [배포 가이드](docs/DEPLOYMENT.md), 판단 자료와 한계는 [디자인 근거](docs/DESIGN_SOURCES.md)를 참고하세요. 실제 쇼핑몰 링크 지원은 기본 비활성이며 미지원 링크는 캡처 업로드로 안내합니다.

이 저장소에는 개인 의류 사진, 실험 결과, 모델 학습·GPU 서버 및 과거 발표 자료를 포함하지 않습니다. 서비스 데이터는 GitHub에 저장하지 않습니다.
