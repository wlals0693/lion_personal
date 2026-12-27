'use client';
import type { DesignFact, DesignGoal } from '@/lib/purchase-design';
export function DesignGoalSelect({
  value,
  onChange,
}: {
  value: DesignGoal;
  onChange: (goal: DesignGoal) => void;
}) {
  return (
    <label className="field">
      색 구성에서 우선할 점
      <select
        aria-label="색 구성 우선 기준"
        value={value}
        onChange={(e) => onChange(e.target.value as DesignGoal)}
      >
        <option value="none">차이만 비교 · 강제 우열 없음</option>
        <option value="repeat">확인한 같은 색 반복 우선</option>
        <option value="contrast">확인한 흑백 대비 우선</option>
      </select>
    </label>
  );
}
export function DesignEvidence({
  facts,
  label = '비교에 사용한 색 근거',
}: {
  facts: DesignFact[];
  label?: string;
}) {
  if (!facts.length) return null;
  return (
    <details className="design-evidence" data-testid="design-evidence">
      <summary>{label}</summary>
      {facts.map((f, i) => (
        <div key={f.kind + ':' + i}>
          <p>{f.observation}</p>
          <p>{f.principle}</p>
          <a href={f.source.url} target="_blank" rel="noreferrer">
            {f.source.title} · {f.source.locator}
          </a>
        </div>
      ))}
      <p className="caption">
        교육 자료의 원리를 확인한 색 속성에 적용한 제한적 해석이에요. 전체 어울림·소재·핏·구매
        결론을 검증한 연구 점수가 아니에요.
      </p>
    </details>
  );
}
