'use client';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { cropPhoto, type CropSelection } from '@/lib/photo-crop';
export function PhotoCrop({
  source,
  onApply,
  onCancel,
}: {
  source: string;
  onApply: (result: Awaited<ReturnType<typeof cropPhoto>>) => void;
  onCancel: () => void;
}) {
  const [selection, setSelection] = useState<CropSelection>({ x: 0, y: 0, width: 0, height: 0 }),
    [preview, setPreview] = useState<Awaited<ReturnType<typeof cropPhoto>> | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const generation = useRef(0),
    alive = useRef(true),
    drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, []);
  function change(next: CropSelection) {
    generation.current++;
    setSelection(next);
    setPreview(null);
    setConfirmed(false);
    setBusy(false);
    setError('');
  }
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))),
      y: Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100))),
    };
  };
  async function prepare() {
    const token = ++generation.current;
    setBusy(true);
    setError('');
    setPreview(null);
    setConfirmed(false);
    try {
      const result = await cropPhoto(source, selection);
      if (alive.current && token === generation.current) setPreview(result);
    } catch (e) {
      if (alive.current && token === generation.current) setError((e as Error).message);
    } finally {
      if (alive.current && token === generation.current) setBusy(false);
    }
  }
  return (
    <section aria-label="대상 의류 자르기">
      <h3>의류 한 벌만 선택해주세요</h3>
      <p>
        사진 위를 드래그하거나 아래 숫자(%)를 키보드로 조절하세요. 원본은 바꾸지 않고 브라우저에
        준비된 최대 900px 사진에서 잘라요. 분석은 아직 요청하지 않아요.
      </p>
      <div
        data-testid="crop-surface"
        style={{
          overflow: 'hidden',
          position: 'relative',
          maxWidth: 400,
          touchAction: 'none',
          userSelect: 'none',
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = point(e);
          e.currentTarget.setPointerCapture(e.pointerId);
          change({ ...drag.current, width: 0, height: 0 });
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const p = point(e),
            start = drag.current;
          change({
            x: Math.min(start.x, p.x),
            y: Math.min(start.y, p.y),
            width: Math.abs(p.x - start.x),
            height: Math.abs(p.y - start.y),
          });
        }}
        onPointerUp={(e) => {
          drag.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.releasePointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <img
          src={source}
          alt="자르기 전 사진"
          draggable={false}
          style={{ display: 'block', width: '100%', height: 'auto' }}
        />
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            pointerEvents: 'none',
            left: selection.x + '%',
            top: selection.y + '%',
            width: selection.width + '%',
            height: selection.height + '%',
            border: '2px solid #375442',
            boxSizing: 'border-box',
            background: 'rgba(80,110,80,.12)',
          }}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
        {(
          [
            ['x', '왼쪽'],
            ['y', '위쪽'],
            ['width', '가로'],
            ['height', '세로'],
          ] as const
        ).map(([key, label]) => (
          <label className="field" key={key}>
            {label} (%)
            <input
              type="number"
              autoFocus={key === 'x'}
              aria-label={'자르기 ' + label}
              min={0}
              max={100}
              step={1}
              value={selection[key]}
              onChange={(e) => change({ ...selection, [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <button className="button secondary" disabled={busy} onClick={() => void prepare()}>
        선택 영역 미리보기
      </button>
      <button className="button secondary" onClick={onCancel}>
        자르기 취소
      </button>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <div>
          <img
            src={preview.image}
            alt="자른 사진 미리보기"
            style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain' }}
          />
          <p role="status">
            잘라낸 크기: {preview.bounds.width} × {preview.bounds.height}px · 아직 분석하지
            않았어요.
          </p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            자른 사진의 분석 대상이 의류 한 벌임을 확인했어요
          </label>
          <button
            className="button primary"
            disabled={!confirmed || busy}
            onClick={() => onApply(preview)}
          >
            이 자른 사진 확정
          </button>
        </div>
      )}
    </section>
  );
}
