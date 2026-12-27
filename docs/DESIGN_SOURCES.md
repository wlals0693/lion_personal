# 코디 판단 근거

실제 입력은 `lib/compose-guidance.ts`의 정적 근거 카드와 `scripts/outfit_knowledge.json`의 기준을 사용합니다. 사진에서 관찰한 색·무늬·형태와 원칙 ID를 연결해 출력하고 서버에서 소유 ID·슬롯·제외 상태·근거를 검증합니다.

- [The Museum at FIT: Elements and Principles of Fashion Design](https://www.fitnyc.edu/museum/documents/elements-and-principles-of-fashion-design.pdf): pp. 3–4의 색, 강조, 반복 등 디자인 원리.
- [Utah State University Extension: Principles of Design](https://extension.usu.edu/research/principles-of-design): Balance, Proportion/Scale, Emphasis, Rhythm, Harmony.

이 자료는 디자인 원리를 설명하며 개별 코디가 반드시 어울린다는 증명이 아닙니다. 원문 전체를 매번 검색·학습시키는 방식이 아니고, 검토해 요약한 내용을 입력합니다. 실제 착용감·원단 성분·보온·방수·체형 보완은 사진만으로 확정하지 않습니다.

아래 연구는 유사성과 호환성 분리, 전체 코디 관계 및 설명 구조의 **설계 참고**입니다. 해당 논문의 모델을 구현·학습하거나 성능을 재현했다는 의미가 아닙니다.

- [ECCV 2018: Learning Type-Aware Embeddings for Fashion Compatibility](https://www.ecva.net/papers/eccv_2018/papers_ECCV/html/Mariya_Vasileva_Learning_Type-Aware_Embeddings_ECCV_2018_paper.php)
- [OutfitTransformer](https://arxiv.org/abs/2204.04812)
- [패션 호환성 설명 연구](https://arxiv.org/abs/2312.11554)
