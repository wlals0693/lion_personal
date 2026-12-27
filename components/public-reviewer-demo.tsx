// Fixed server-rendered diagrams only. No store, client hooks, SDK, files or remote assets.
const examples = [
  {
    name: '라일락 셔츠',
    kind: '상의',
    color: '라일락',
    fill: '#ada0c5',
    path: 'M45 30 L65 20 L95 20 L115 30 L145 65 L120 85 L110 70 L110 155 L50 155 L50 70 L40 85 L15 65 Z',
  },
  {
    name: '스톤 팬츠',
    kind: '하의',
    color: '베이지',
    fill: '#c6b89d',
    path: 'M45 25 L115 25 L125 155 L88 155 L80 80 L72 155 L35 155 Z',
  },
  {
    name: '와인 로퍼',
    kind: '신발',
    color: '와인',
    fill: '#773e47',
    path: 'M20 95 Q25 55 65 65 L90 85 Q125 75 145 120 L140 140 L20 140 Z',
  },
] as const;
export function PublicReviewerDemo() {
  return (
    <main id="main-content" className="public-reviewer" data-testid="public-reviewer-demo">
      <p className="eyebrow">STYLAI · 공개 리뷰어 데모</p>
      <h1>작은 옷장으로 보는 코디 과정</h1>
      <p className="reviewer-notice" role="status">
        예시·모의 결과 — 실제 AI 호출 아님
      </p>
      <p>
        직접 만든 합성 그림으로 등록 정보와 코디 설명의 형태를 살펴보세요. 개인 사진·계정·저장
        기능은 이 데모에 연결되지 않아요.
      </p>
      <h2>01 · 합성 예시 의류</h2>
      <div className="reviewer-fixture-grid">
        {examples.map((item) => (
          <article key={item.name}>
            <svg viewBox="0 0 160 180" role="img" aria-label={`${item.name} 합성 그림`}>
              <rect width="160" height="180" fill="#efede7" />
              <path d={item.path} fill={item.fill} stroke="#555" />
              <text x="80" y="172" textAnchor="middle" fontSize="9">
                SYNTHETIC EXAMPLE
              </text>
            </svg>
            <h3>{item.name}</h3>
            <p>
              {item.kind} · {item.color} · 합성 예시
            </p>
          </article>
        ))}
      </div>
      <details>
        <summary>02 · 예시 등록 정보 펼치기</summary>
        <p>
          예시 신발: 와인 로퍼 · 신발 · 와인색 · 무지. 실제 서비스에서는 사진 분석 뒤 사용자가
          정보를 확인하고 저장해요. 이 화면은 고정된 예시예요.
        </p>
      </details>
      <section aria-label="예시 코디 결과">
        <h2>03 · 셔츠를 고정한 예시 코디</h2>
        <p>출근·등교 · 클래식 선호를 가정한 모의 화면</p>
        <h3>라일락 셔츠 + 스톤 팬츠 + 와인 로퍼</h3>
        <p>
          예시 설명: 밝은 셔츠와 팬츠에 어두운 와인색 신발을 더해 발 쪽에 색 대비를 주는 구성이에요.
        </p>
        <p className="caption">
          설명 방식의 예시이며 실제 모델 평가·추천 순위·개인 취향 분석 결과가 아니에요.
        </p>
      </section>
    </main>
  );
}
