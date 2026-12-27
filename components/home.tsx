'use client';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Plus,
  Shirt,
  ScanLine,
  CalendarDays,
} from 'lucide-react';
import { useWardrobe } from './store';
import { generateOutfits } from '@/lib/wardrobe-logic';
import { friendlyDate } from '@/lib/utils';
import { activityRecords, recordedActivity } from '@/lib/personalization';
import { AddButton, GarmentCard, SectionHeading } from './ui';
export function Home() {
  const { state } = useWardrobe();
  const outfit =
    state.evaluatedOutfits?.find(
      (o) =>
        o.evaluation &&
        o.itemIds.every((id) => state.garments.some((g) => g.id === id && !g.excluded)),
    ) || generateOutfits(state.garments, '일상·산책')[0];
  const outfitLink = outfit?.evaluation
    ? `/outfits/detail?items=${encodeURIComponent(outfit.itemIds.join(','))}&occasion=${encodeURIComponent(outfit.occasion)}`
    : '/outfits';
  const recent = activityRecords(state.records)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 2);
  return (
    <>
      <section className="home-outfit-prompt">
        <h1>어떤 옷을 입을지 고민중이신가요?</h1>
        <Link className="button primary" href={outfitLink}>
          오늘의 코디 보기
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </section>
      <div className="home-shortcuts">
        <Link href="/wardrobe">
          <span className="shortcut-icon">
            <Shirt size={21} />
          </span>
          <div>
            <span>나의 옷장</span>
            <strong>{state.garments.length}벌의 가능성</strong>
          </div>
          <ArrowUpRight size={18} />
        </Link>
        <Link href="/purchase">
          <span className="shortcut-icon">
            <ScanLine size={21} />
          </span>
          <div>
            <span>사기 전에 한 번 더</span>
            <strong>내 옷과 어울릴까?</strong>
          </div>
          <ArrowUpRight size={18} />
        </Link>
        <Link href="/records">
          <span className="shortcut-icon">
            <CalendarDays size={21} />
          </span>
          <div>
            <span>하루하루 쌓이는 취향</span>
            <strong>착용 기록 {recordedActivity(state.records).length}개</strong>
          </div>
          <ArrowUpRight size={18} />
        </Link>
      </div>
      <div className="home-lower">
        <section>
          <SectionHeading title="최근 옷장에 들어온 옷" href="/wardrobe" />
          {state.garments.length ? (
            <div className="home-garments">
              {state.garments.slice(0, 3).map((g) => (
                <GarmentCard key={g.id} item={g} />
              ))}
            </div>
          ) : (
            <AddButton />
          )}
        </section>
        <section>
          <SectionHeading title="최근 착용 기록" href="/records" />
          {recent.length ? (
            <div className="record-preview-list">
              {recent.map((r) => (
                <Link href={`/records?edit=${r.id}`} className="record-preview" key={r.id}>
                  <div className="record-thumbs">
                    {r.itemIds.slice(0, 2).map((id) => {
                      const g = state.garments.find((g) => g.id === id);
                      return g ? <img key={id} src={g.image} alt={g.name} /> : null;
                    })}
                  </div>
                  <div>
                    <span className="caption">{friendlyDate(r.date)}</span>
                    <h3>{r.note || '나의 하루 코디'}</h3>
                    <span className={`record-status ${r.status}`}>
                      {r.status === 'planned' ? '입을 예정' : '사용자 기록'}
                    </span>
                  </div>
                  <ArrowRight size={16} />
                </Link>
              ))}
            </div>
          ) : (
            <div className="quiet-empty">
              <CalendarDays size={24} />
              <p>아직 기록된 하루가 없어요.</p>
              <Link href="/records" className="text-button">
                첫 기록 남기기
                <Plus size={14} />
              </Link>
            </div>
          )}

        </section>
      </div>
    </>
  );
}
