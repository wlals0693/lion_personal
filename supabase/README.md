# STYLAI schema

## 별로예요 연결 (2026-12-12)

001 → 002를 적용한 DB에는 `migrations/202612120003_outfit_dislikes.sql`을 추가 적용한다. 이 작업에서는 파일 작성과 로컬 DB 검증만 수행했으며 원격에는 적용하지 않았다. 새 클라이언트는 `wardrobe_save_feedback` RPC를 사용하므로 003을 적용하지 않으면 저장 실패 안내가 나타난다. 001/002를 다시 실행하지 않는다.

별로예요는 정렬한 의류 ID 집합과 상황의 정확한 일치만 제외한다. 다른 조합이나 상황, 비슷한 색/스타일로 일반화하지 않는다. 코디 화면의 ‘별로예요로 제외한 조합’에서 취소할 수 있다. 제외·취소·상황 전환·새로고침만으로 AI를 호출하지 않는다. 해당 조합의 좋아요와 별로예요는 함께 선택하지 않으며 별로예요 선택 시 해당 좋아요를 해제한다. 취소가 이전 좋아요를 자동 복원하지는 않는다. 기존 착용 기록과 다른 조합의 좋아요는 유지한다.

데모는 기존 브라우저 데이터에 선택적 `dislikedOutfits` 필드를 저장하고, 계정 모드에서는 `wardrobe_feedback`의 dislike 행으로 복원한다. 취소 시 행을 제거한다. 기존 데이터에 필드가 없어도 빈 목록으로 동작한다. DB 저장 시 사진 변경이 없으면 기존 의류 배열을 유지하여 피드백 저장만으로 열린 평가 결과가 초기화되지 않게 했다.

모의 브라우저 증빙: `test-results/cloud-dislikes.json` (Supabase 및 AI 응답 대체, 유료 호출 0). 여기의 evaluation 4건은 사용자가 명시적으로 버튼을 누른 모의 요청이며 실제 Claude 호출이 아니다. 실제 원격 SQL·계정 복원 검증은 별도로 남아 있다.

## 앱 연결 (2026-12-01)

첫 마이그레이션을 이미 실행했다면 **`migrations/202612010002_save_wardrobe.sql`만 추가 실행**한다. 새 프로젝트는 001 → 002 순서로 실행한다. 002는 사용자 권한과 RLS를 유지하는 `wardrobe_save` 함수로 옷·사진 메타데이터·코디·좋아요·착용 기록·프로필을 한 트랜잭션에 저장한다. 기기 간 수정 버전이 다르면 덮어쓰기를 거절한다.

`.env.local`에 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 설정하고 개발 서버를 재시작한다. secret/service_role 키는 사용하지 않는다. Authentication의 이메일 로그인을 활성화하고 Site URL/Redirect URLs를 실행 주소에 맞춘다. 이메일 확인을 켠 경우 회원가입 후 확인 메일을 거쳐 로그인한다.

실제 이메일 로그인은 사용자 JWT로 DB/Storage에 접근한다. 데모 체험은 기존 브라우저 저장을 유지한다. 로그인 후 상단의 **브라우저 옷 가져오기**는 없는 의류 ID만 계정으로 복사하며 브라우저 원본을 지우지 않는다. 기존 브라우저의 프로필·좋아요·기록은 자동 이관하지 않는다. 계정에서 새로 만든 프로필·좋아요·착용 기록은 서버 저장된다.

사진 파일은 비공개 Storage, DB는 영구 경로만 보관한다. 표시용 링크는 1시간 유효하며 새로고침으로 재발급된다. AI 요청에는 인증된 Storage 다운로드로 원본을 전달한다. 저장 중/실패 상태를 상단에 표시하고 실패 변경은 계정별 IndexedDB에 복구한다. 기기 간 충돌 시 재저장으로 덮어쓸 수 없으며 **서버 버전 불러오기**를 명시적으로 선택한다. 이때 기존 변경은 IndexedDB의 `<user-id>:recovery`에 별도로 남는다. 브라우저 저장소를 삭제하면 이 복구본도 사라진다.

### 확인할 순서

1. 002 SQL 적용 후 `npm run dev`로 다시 실행한다.
2. 회원가입/로그인 → 빈 옷장 → 사진 한 장 등록 → 상단 **서버 저장 완료** 확인.
3. 새로고침 및 로그아웃/재로그인 후 사진과 수정값 확인.
4. 좋아요·착용 기록·프로필 변경도 재로그인 후 확인.
5. 다른 테스트 계정으로 로그인해 첫 계정의 옷이 보이지 않는지 확인.

자동 검증: `npm test`의 PGlite 테스트는 두 마이그레이션 원문을 로컬 PostgreSQL에서 실행해 원자적 저장, RLS, 충돌, 삭제를 확인한다. `node scripts/test-cloud-web.mjs`는 3013 포트의 배포 빌드에서 Supabase 응답을 대체해 로그인·사진 업로드·새로고침 복원을 검사한다. **실제 원격 계정 로그인·저장 검증을 대신하지 않는다.** 테스트는 실제 가입 메일이나 사진 업로드를 발생시키지 않는다.

현재 범위: 분석 원본 이력(`wardrobe_analyses`)과 실행 로그(`wardrobe_recommendation_runs`) 테이블은 준비만 했고 자동 적재는 아직 연결하지 않았다. 임베딩/개인화 순위 학습도 아직 없다. 삭제·교체하거나 업로드 후 DB 저장이 실패한 사진은 Storage에 남을 수 있어 고아 파일 정리 작업이 후속으로 필요하다. DB 행을 삭제해도 파일까지 삭제되는 것은 아니다.

아래는 최초 스키마 설계 설명이다.

Supabase SQL Editor에서 `migrations/202612010001_wardrobe.sql` 전체를 한 번 실행한다. 기존 동명 테이블이 있으면 덮어쓰지 않고 트랜잭션이 실패한다. 적용 후 재실행하지 않는다.

9개 테이블: profiles, garments, images, analyses, outfits, outfit_items, feedback, wear_records, recommendation_runs. 실제 이름은 모두 `wardrobe_` 접두사를 사용한다. 임베딩은 제외했다.

모든 행은 Supabase Auth 사용자가 소유하며 RLS를 적용한다. 자식의 사용자와 부모의 사용자는 복합 FK로 일치시킨다. Publishable 키만 있고 로그인 세션이 없으면 읽고 쓸 수 없다. 기존 체험 로그인은 Supabase Auth 세션이 아니므로 이 스키마를 적용하는 것만으로 서비스 저장 방식이 바뀌지는 않는다.

사진은 비공개 `stylai-garments` 버킷에 `<auth-user-id>/<garment-id>/<image-id>.jpg` 형식으로 저장한다. DB에는 영구 storage_path를 저장하고, 만료되는 signed URL이나 base64 원문은 저장하지 않는다. 모델의 추정 원본은 analyses.result에, 사용자가 수정한 값은 garments에 저장한다. analyses에는 API 키나 원본 사진을 넣지 않는다.

현재 의류 ID는 text라 기존 브라우저 ID를 이관할 수 있다. 코디 ID도 text지만 추천 실행 ID와 구분한다. combination_key는 정렬한 고유 의류 ID 배열의 JSON 문자열로 생성한다. 같은 조합·상황에 like/dislike 한 건만 존재하도록 upsert한다. 코디 구성 저장은 다음 연결 단계에서 트랜잭션 RPC로 묶어야 한다. 이번 SQL만으로 조합 완성도나 combination_key와 구성 목록의 일치까지 보장하지 않는다.

의류 수정 시 앱은 revision을 증가시키고 이전 evaluation을 무효화해야 한다. 삭제로 outfit_items가 빠진 코디도 앱/RPC가 정리해야 한다. DB 행의 cascade 삭제는 실제 Storage 파일을 삭제하지 않으므로 Storage API 삭제와 실패 복구 처리가 별도로 필요하다. 이미지 삭제 전에 연결 분석 행의 image_id를 null로 바꾸거나 분석 행을 삭제해야 한다.

recommendation_runs는 실행 결과 보관용이며, pending 상태를 만든다고 백그라운드 작업 큐가 생기지 않는다. 클라이언트 쓰기가 가능한 로그는 보안 감사나 청구 근거로 신뢰하지 않는다. 서버 연결 시 토큰·모델 정보의 작성 주체를 구분한다.

적용 확인: Table Editor에서 9개 테이블의 RLS enabled, Storage에서 private 버킷을 확인한다. 이후 별도 테스트 계정 두 개로 자신의 저장/조회 성공, 타인 행 조회 0건, 타인 부모 FK 참조 실패, 타인 경로 업로드 실패를 실제 검증한다. 현재 파일 작성 단계에서는 원격 DB에 적용하거나 이 검증을 실행하지 않았다.

공식 문서:
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/storage/security/access-control

## AI 요청 한도 (로컬 준비)
004: migrations/202612120004_ai_request_allowance.sql을 001→002→003 다음에 적용하는 설계이며 원격에는 적용하지 않았다. 기본 비활성·0회, 서버 전용 RPC만 예약 가능. 실제 운영 설정과 검증은 AI_ALLOWANCE_BATCH17.md 참고. 요청 수 제한이며 금액 상한이 아니다.
