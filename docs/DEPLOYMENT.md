# EC2 배포

현재 Node.js/Next.js 서버를 직접 운영하는 구성입니다. 이 문서는 인스턴스 생성이나 DB 변경을 자동 실행하지 않습니다.

## 최초 준비

1. 대상 EC2와 SSH 사용자·키 경로, 도메인을 확인합니다. 키 내용은 저장소에 넣지 않습니다.
2. Node.js 22 이상, npm, nginx와 HTTPS 인증서를 준비합니다. 앱은 일반 사용자로 실행합니다.
3. Git 저장소를 받고 `npm ci`를 실행합니다.
4. 서버 전용 `.env.production`에 `.env.example`의 값을 설정하고 파일 권한을 제한합니다. 로컬 개발용 인증 예외는 운영에 사용하지 않습니다.
5. `NEXT_PUBLIC_SUPABASE_URL`과 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`는 빌드 시점 값입니다. 서버 키는 브라우저 공개 변수로 만들지 않습니다.
6. `npm run build` 후 `npm run start -- --hostname 127.0.0.1 --port 3000`으로 실행합니다. 재부팅 후에도 실행되도록 systemd 등 프로세스 관리자를 설정합니다.
7. nginx는 HTTPS를 제공하고 localhost:3000으로 연결합니다. 앱 포트를 인터넷에 직접 열지 않습니다. 코디 요청을 위해 프록시 시간 제한을 120초 이상으로, 사진 등록 본문 한도를 13MB 이상으로 검토합니다.

## 운영 전 확인

- `WARDROBE_RELEASE_MODE=live`, `WARDROBE_AI_PROVIDER=bedrock` 설정. AI 사용은 `WARDROBE_AI_ENABLED=true`와 DB 정책이 모두 필요합니다.
- Supabase Auth Site URL/허용 redirect를 실제 HTTPS 주소로 확인합니다.
- 비공개 Storage `stylai-garments`, 사용자별 RLS, 공용 AI 한도 RPC를 확인합니다. 테이블·버킷을 공개로 바꾸어 오류를 해결하지 않습니다.
- 실제 합성 테스트 계정으로 로그인 → 사진 등록·저장 → 새로고침 → 로그아웃·재로그인과 컬렉션 저장을 확인합니다. 다른 계정에는 보이지 않아야 합니다.
- 실제 모델 확인은 별도로 정한 호출 횟수 안에서 진행합니다. 익명 요청은 모델까지 도달하면 안 됩니다.

## DB 변경 순서

`supabase/migrations/`의 다음 파일이 있습니다. **이미 운영 중인 DB에 001부터 무조건 다시 실행하지 않습니다.** 적용 이력과 백업을 확인하고 빠진 단계만 검토합니다.

1. `202612010001_wardrobe.sql`
2. `202612010002_save_wardrobe.sql`
3. `202612120003_outfit_dislikes.sql`
4. `202612120004_ai_request_allowance.sql`
5. `202612130005_collections.sql`

## 수정 배포

현재 커밋을 기록하고 `git pull --ff-only` → 필요한 경우 `npm ci` → `npm run build` → 서비스 재시작 → 로그인/사진/코디·컬렉션 점검 순서입니다. **폴더를 최신화하는 것만으로 production 빌드가 갱신되지는 않습니다.** 실행 중인 디렉터리에서 빌드하기보다 별도 릴리스 디렉터리를 만들어 성공 후 전환하는 방식이 안전합니다.

빌드·점검 실패 시 새 릴리스를 노출하지 않고 이전 릴리스로 유지합니다. 이전 코드로 되돌릴 때도 DB·사진을 삭제하지 않습니다. AI에 문제가 있으면 서버의 AI 스위치를 끄고 원인을 확인합니다. 원격 SQL, 스토리지 정리 및 유료 모델 시험을 배포 스크립트에 자동 포함하지 않습니다.
