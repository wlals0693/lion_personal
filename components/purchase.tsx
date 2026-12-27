'use client';
import {requestComposition} from '@/lib/compose-client';
import type {ComposeResult} from '@/lib/compose-looks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { outfitInputKey } from '@/lib/outfit-recovery';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { categoryForType, categories, colors, styles, garmentTypes, sleeveTypes, type Garment } from '@/lib/types';
import { localDate, uid } from '@/lib/utils';
import { analyzeGarment, type PhotoAnalysis } from '@/lib/garment-analysis';
import { aiAuthHeaders } from '@/lib/ai-auth-headers';
import { productLinkNotice } from '@/lib/product-link';
import { matchProductLink, type ImportedProduct } from '@/lib/product-link-contract';
import { reviewPurchase, type PurchaseReview } from '@/lib/purchase-review';
import { useWardrobe } from './store';
import { ImagePicker } from './wardrobe';
import { PhotoCrop } from './photo-crop';
import { DesignGoalSelect, DesignEvidence } from './design-evidence';
import type { DesignGoal } from '@/lib/purchase-design';
import { PageHeading, GarmentImage, GarmentCard, OutfitCollage, ErrorBox } from './ui';
export function Purchase() {
  const { cloudUser, state } = useWardrobe();
  return <PurchaseSession key={(cloudUser || 'local') + ':' + String(state.loggedIn)} />;
}
function PurchaseSession() {
  const { state, update, notify, analysisSession } = useWardrobe(),
    router = useRouter();
  const wardrobeKey = useMemo(() => outfitInputKey(state.garments, '구매 검토', undefined, 0, state.profile.styles), [state.garments, state.profile.styles]);
  const cached = analysisSession?.purchase;
  const [restored] = useState(() => cached?.wardrobeKey === wardrobeKey && !state.garments.some(g => g.id === cached.product.id) ? cached : undefined);
  const [comparisonIndex, setComparisonIndex] = useState(restored?.comparison ?? 0);
  const [lookIndex,setLookIndex]=useState(restored?.lookIndex??0);
  const [image, setImage] = useState(restored?.product.image ?? ''),
    [confirmed, setConfirmed] = useState(false);
  const [values, setValues] = useState<Pick<Garment, 'name' | 'category' | 'color' | 'style'>>(restored ? {name:restored.product.name,category:restored.product.category,color:restored.product.color,style:restored.product.style} : {
    name: '구매 예정 의류',
    category: '상의',
    color: '잘 모르겠어요',
    style: '잘 모르겠어요',
  });
  const [manual,setManual]=useState(!!restored && !restored.composition),[needsReview,setNeedsReview]=useState(false),[quickBusy,setQuickBusy]=useState(false);
  const quickLock=useRef(false),quickQueued=useRef(false);
  const productId = useRef(restored?.product.id ?? uid('purchase'));
  const [product, setProduct] = useState<Garment | null>(restored?.product ?? null),
    [result, setResult] = useState<PurchaseReview | null>(() => restored ? reviewPurchase(state.garments,restored.product,state.likes,state.records,{designGoal:restored.designGoal,preferredStyles:state.profile.styles}) : null),
    [error, setError] = useState('');
  const [composition,setComposition]=useState<ComposeResult|null>(restored?.composition ?? null);
  const [aiError,setAIError]=useState(''),[aiBusy,setAIBusy]=useState(false);
  const aiController=useRef<AbortController|null>(null),aiEpoch=useRef(0),aiPending=useRef(false);
  const [designGoal, setDesignGoal] = useState<DesignGoal>(restored?.designGoal ?? 'none');
  const [photoScope, setPhotoScope] = useState(''),
    [cropOpen, setCropOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false),
    [analysis, setAnalysis] = useState<PhotoAnalysis | null>(restored?.analysis ?? null),
    [link, setLink] = useState(''),
    [linkMessage, setLinkMessage] = useState('');
  const [linkProduct, setLinkProduct] = useState<ImportedProduct | null>(null),
    [linkOption, setLinkOption] = useState(''),
    [linkConfirmed, setLinkConfirmed] = useState(false),
    [linkBusy, setLinkBusy] = useState(false);
  const cropTrigger = useRef<HTMLButtonElement | null>(null),
    analysisTrigger = useRef<HTMLButtonElement | null>(null);
  const currentFile = useRef<File | null>(null),
    generation = useRef(0),
    controller = useRef<AbortController | null>(null),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      controller.current?.abort();
    };
  }, []);
  async function importLink() {
    setLinkMessage('');
    setLinkProduct(null);
    setLinkOption('');
    setLinkConfirmed(false);
    if (!matchProductLink(link)) {
      setLinkMessage(productLinkNotice(link));
      return;
    }
    const token = ++generation.current;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLinkBusy(true);
    setPhotoBusy(false);
    try {
      const response = await fetch('/api/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await aiAuthHeaders()) },
        body: JSON.stringify({ url: link }),
        signal: request.signal,
        redirect: 'error',
      });
      if (!response.ok) throw Error();
      const data = (await response.json()) as ImportedProduct;
      if (!mounted.current || token !== generation.current) return;
      setLinkProduct(data);
      setLinkMessage(
        '대표 이미지와 선택 옵션을 확인해주세요. 색상·카테고리·스타일은 직접 확인해야 해요.',
      );
    } catch {
      if (mounted.current && token === generation.current && !request.signal.aborted)
        setLinkMessage('이 링크를 가져올 수 없어요. 상품 캡처를 첨부해주세요.');
    } finally {
      if (mounted.current && token === generation.current) setLinkBusy(false);
    }
  }
  function useLinkProduct() {
    if (!linkProduct || !linkConfirmed || (linkProduct.variants.length && !linkOption)) return;
    const variant = linkProduct.variants.find((v) => v.id === linkOption);
    generation.current++;
    controller.current?.abort();
    currentFile.current = null;
    setCropOpen(false);
    setPhotoBusy(false);
    productId.current = uid('purchase');
    setImage(linkProduct.image);
    setAnalysis(null);
    setConfirmed(false);
    setResult(null);
    setProduct(null);
    setError('');
    setValues({
      name: (linkProduct.title + (variant ? ' · ' + variant.title : '')).slice(0, 60),
      category: '상의',
      color: '잘 모르겠어요',
      style: '잘 모르겠어요',
    });
  }
  async function analyzePhoto(file: File, quick=false) {
    if (!mounted.current || (!quick&&photoScope !== 'single') || cropOpen) return;
    setLinkBusy(false);
    setLinkProduct(null);
    const token = ++generation.current;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    currentFile.current = file;
    setPhotoBusy(true);
    setError('');
    setAnalysis(null);
    setConfirmed(false);
    try {
      const data = await analyzeGarment(file, request.signal);
      if (!mounted.current || token !== generation.current) return;
      setAnalysis(data);
      setValues({
        name: data.name,
        category: categoryForType(data.type, '상의'),
        color: data.color,
        style: data.style,
      });
      return data;
    } catch (e) {
      if (mounted.current && token === generation.current && !request.signal.aborted)
        setError((e as Error).message);
    } finally {
      if (mounted.current && token === generation.current) setPhotoBusy(false);
    }
  }
  const lastWardrobeKey = useRef(wardrobeKey);
  useEffect(() => {
    if (lastWardrobeKey.current === wardrobeKey) return;
    lastWardrobeKey.current = wardrobeKey;
    generation.current++; controller.current?.abort(); quickQueued.current = false;
    setResult(null); setProduct(null); setConfirmed(false);
  }, [wardrobeKey]);
  function analyze(quick=false) {
    if (
      !image ||
      (!quick&&!confirmed) ||
      (!quick&&photoBusy) ||
      linkBusy ||
      (linkProduct && !linkConfirmed) ||
      cropOpen ||
      (!quick&&currentFile.current && photoScope !== 'single')
    )
      return;
    if (!values.name.trim()) {
      setError('상품 이름을 입력해주세요.');
      return;
    }
    const built=buildPurchase(values,analysis);setProduct(built.next);setResult(built.review);setError('');
    if (!quick && analysisSession) analysisSession.purchase = { product:built.next,composition:null,analysis,designGoal,wardrobeKey,comparison:0 };
    if(quick){setManual(false);setNeedsReview(false);quickQueued.current=true;}
  }
  function buildPurchase(v:typeof values,draft:PhotoAnalysis|null){
    const next:Garment={id:productId.current,...v,name:v.name.trim(),image,excluded:false,source:'upload',createdAt:localDate(),type:draft&&categoryForType(draft.type,v.category)===v.category?draft.type:undefined,sleeve:draft&&categoryForType(draft.type,v.category)===v.category?draft.sleeve:undefined,pattern:draft?.pattern,uncertainFields:draft?.uncertainFields.filter(k=>!['category','color','style'].includes(k))||[],reviewed:true};
    return {next,review:reviewPurchase(state.garments,next,state.likes,state.records,{designGoal,preferredStyles:state.profile.styles})};
  }
  async function quickAnalyze(){
    if(quickLock.current||photoBusy||aiBusy||cropOpen||!image)return;
    if(currentFile.current&&photoScope&&photoScope!=='single'){setCropOpen(true);return;}
    quickLock.current=true;setQuickBusy(true);setPhotoScope('single');setError('');setAIError('');
    try{
      const draft=analysis||(currentFile.current?await analyzePhoto(currentFile.current,true):null);
      if(!mounted.current)return;
      if(currentFile.current&&!draft)return;
      const v=draft&&!analysis?{name:draft.name,category:categoryForType(draft.type,'상의'),color:draft.color,style:draft.style}:values;
      if(draft?.uncertainFields.some(k=>['target','scope'].includes(k))){setCropOpen(true);setError('분석할 한 벌만 보이도록 영역을 선택해주세요.');return;}
      if(!draft||['unknown','other'].includes(draft.type)||v.color==='잘 모르겠어요'||draft.uncertainFields.some(k=>['category','type','color'].includes(k)||(draft.type==='knit_sweater'&&k==='sleeve'))){setNeedsReview(true);setManual(true);setError('분석할 한 벌의 종류·색상 등 표시된 정보를 확인해주세요.');return;}
      const built=buildPurchase(v,draft);setPhotoScope('single');setConfirmed(true);setProduct(built.next);setResult(built.review);quickQueued.current=true;
    }finally{quickLock.current=false;setQuickBusy(false);}
  }
  const activeInput = useRef({product,result,wardrobeKey});
  useEffect(() => {
    const previous = activeInput.current;
    if (previous.product !== product || previous.result !== result || previous.wardrobeKey !== wardrobeKey) {
      activeInput.current = {product,result,wardrobeKey};
      aiEpoch.current++; aiController.current?.abort(); aiPending.current = false;
      setAIBusy(false); setComposition(null); setComparisonIndex(0); setLookIndex(0); setAIError('');
    }
    return () => { aiEpoch.current++; aiController.current?.abort(); };
  }, [product,result,wardrobeKey]);
  async function judgePurchase(){
    if(!product||!state.garments.some(g=>!g.excluded)||aiPending.current)return;
    aiPending.current=true;const token=++aiEpoch.current;const request=new AbortController();aiController.current?.abort();aiController.current=request;setAIBusy(true);setAIError('');
    try{const value=await requestComposition({items:[product,...state.garments],productId:product.id,occasion:'구매 검토',styles:state.profile.styles,dislikes:[]},request.signal);if(token===aiEpoch.current&&!request.signal.aborted){setComposition(value);setComparisonIndex(0);setLookIndex(0);if(analysisSession)analysisSession.purchase={product,composition:value,analysis,designGoal,wardrobeKey,comparison:0};}}
    catch(e){if(token===aiEpoch.current&&!request.signal.aborted)setAIError(e instanceof Error?e.message:'구매 판단을 마치지 못했어요.');}
    finally{if(token===aiEpoch.current){aiPending.current=false;setAIBusy(false);}}
  }
  useEffect(()=>{if(quickQueued.current&&product&&result){quickQueued.current=false;void judgePurchase();}},[product,result]);
  function add() {
    if (!product) return;
    if (
      update((s) => ({
        ...s,
        garments: s.garments.some((g) => g.id === product.id)
          ? s.garments
          : [product, ...s.garments],
      }))
    ) {
      if (analysisSession?.purchase?.product.id === product.id) delete analysisSession.purchase;
      notify('구매한 옷을 내 옷장에 추가했어요.');
      router.push(`/collections?anchor=${encodeURIComponent(product.id)}&source=purchase`);
    }
  }
  const ownedMatches = (composition?.overlapIds ?? []).flatMap(id => {
    const item = state.garments.find(g => g.id === id);
    return item ? [{item, facts:composition?.overlaps?.find(row => row.id === id)}] : [];
  });
  const matchIndex = Math.min(comparisonIndex, Math.max(ownedMatches.length - 1, 0));
  const match = ownedMatches[matchIndex];
  const looks=composition?.outfits||[];
  const activeLook=Math.min(lookIndex,Math.max(0,looks.length-1));
  function stepLook(step:number){const next=Math.max(0,Math.min(looks.length-1,activeLook+step));setLookIndex(next);if(analysisSession?.purchase)analysisSession.purchase.lookIndex=next;}

  function stepComparison(step: number) {
    const index = Math.max(0, Math.min(ownedMatches.length - 1, matchIndex + step));
    setComparisonIndex(index);
    if (analysisSession?.purchase?.composition === composition && analysisSession?.purchase) analysisSession.purchase.comparison = index;
  }
  const patch = (value: Partial<typeof values>) => {
    setValues((v) => ({ ...v, ...value }));
    setConfirmed(false);
  };
  return (
    <>
      <PageHeading
        title="이 옷, 내 옷장에 어떨까요?"
        description="실물 사진·쇼핑 캡처로 보유 옷과 비교하고 구매 후 코디를 모아보세요."
      />
      {!result || !product ? (
        <div className={"editor-layout"+(!manual||needsReview?" purchase-quick-editor":"")}>
          <ImagePicker
            image={image}
            onChange={(next, sample, upload) => {
              quickQueued.current=false;quickLock.current=false;setNeedsReview(false);
              generation.current++;
              controller.current?.abort();
              setCropOpen(false);
              currentFile.current = upload?.file || null;
              productId.current = uid('purchase');
              setPhotoScope('');
              setLinkBusy(false);
              setLinkProduct(null);
              setPhotoBusy(false);
              setAnalysis(null);
              setImage(next);
              setConfirmed(false);
              setError('');
              setValues(
                sample
                  ? {
                      name: sample.name + ' (구매 예정)',
                      category: sample.category,
                      color: sample.color,
                      style: sample.style,
                    }
                  : {
                      name: '구매 예정 의류',
                      category: '상의',
                      color: '잘 모르겠어요',
                      style: '잘 모르겠어요',
                    },
              );
              // Selecting a file stages it only. Explicit single-target confirmation precedes AI.
            }}
          />
          <section className={manual ? "editor-panel" : "editor-panel purchase-quick-actions"}>
            {!manual&&<div className="purchase-simple-input" data-testid="purchase-simple-input"><button type="button" className="button primary full" disabled={!image||quickBusy||photoBusy||aiBusy||cropOpen||linkBusy} onClick={()=>void quickAnalyze()}>{quickBusy||photoBusy?'옷을 확인하고 있어요…':'분석하기'}</button>{currentFile.current&&<button className="button secondary" onClick={()=>setCropOpen(true)}>여러 상품·옵션이 보여요 · 자르기</button>}<button className="text-button" onClick={()=>setManual(true)}>직접 확인하며 분석</button><p className="caption">여러 벌이 보이면 먼저 한 벌만 잘라주세요.</p>{error&&<ErrorBox message={error}/>}</div>}
            {manual&&<><h2>{needsReview?'필요한 정보만 확인해주세요':'사진의 정보를 직접 확인해주세요'}</h2>
            <p hidden={needsReview}>
              실물 사진이나 쇼핑 캡처에서 의류 한 벌을 확인한 뒤 직접 분석을 요청해주세요. 분석값은
              확인·수정한 뒤 비교해주세요. 이미지 유사도나 실제 착용 검증은 아니에요. 구매 전에는
              옷장에 넣지 않아요.
            </p></>}
            {cropOpen && currentFile.current && (
              <PhotoCrop
                source={image}
                onCancel={() => {
                  setCropOpen(false);
                  requestAnimationFrame(() => cropTrigger.current?.focus());
                }}
                onApply={(cropped) => {
                  generation.current++;
                  controller.current?.abort();
                  currentFile.current = cropped.file;
                  setImage(cropped.image);
                  setCropOpen(false);
                  setPhotoScope('single');
                  requestAnimationFrame(() => analysisTrigger.current?.focus());
                  setAnalysis(null);
                  setConfirmed(false);
                  setError('');
                  setValues((v) => ({
                    ...v,
                    name: '구매 예정 의류',
                    color: '잘 모르겠어요',
                    style: '잘 모르겠어요',
                  }));
                }}
              />
            )}
            {manual&&<div data-testid="purchase-manual-input" className={needsReview?"purchase-correction":""}>
            {!needsReview&&currentFile.current && !cropOpen && (
              <section aria-label="사진 분석 대상 확인">
                <button
                  className="button secondary"
                  ref={cropTrigger}
                  onClick={() => {
                    generation.current++;
                    controller.current?.abort();
                    setPhotoBusy(false);
                    setLinkBusy(false);
                    setLinkProduct(null);
                    setError('');
                    setAnalysis(null);
                    setConfirmed(false);
                    setCropOpen(true);
                  }}
                >
                  대상 의류 자르기
                </button>
                <p className="caption">선택 파일: {currentFile.current.name.slice(0, 100)}</p>
                <label className="field">
                  사진 구성
                  <select
                    aria-label="구매 사진 구성"
                    value={photoScope}
                    onChange={(e) => {
                      setPhotoScope(e.target.value);
                      generation.current++;
                      controller.current?.abort();
                      setPhotoBusy(false);
                      setAnalysis(null);
                      setConfirmed(false);
                      setError('');
                      setValues((v) => ({
                        ...v,
                        name: '구매 예정 의류',
                        color: '잘 모르겠어요',
                        style: '잘 모르겠어요',
                      }));
                    }}
                  >
                    <option value="">선택해주세요</option>
                    <option value="single">의류 한 벌 / 대상이 분명한 캡처</option>
                    <option value="person">사람 착장 사진</option>
                    <option value="multiple">여러 제품·옵션이 함께 보임</option>
                    <option value="unknown">대상을 정하기 어려움</option>
                  </select>
                </label>
                {photoScope && photoScope !== 'single' && (
                  <p role="status">
                    분석할 의류 한 벌만 보이도록 잘라서 다시 선택해주세요. 지금 사진으로는 분석이나
                    구매 비교를 진행하지 않아요.
                  </p>
                )}
                <p className="caption">
                  옵션 이름·가격·하단 색상 예시는 본품의 색상 근거가 아니에요. 선택 옵션과 대표
                  이미지가 다르면 캡처를 바꿔주세요.
                </p>
                <button
                  className="button secondary"
                  disabled={photoScope !== 'single' || photoBusy || linkBusy}
                  ref={analysisTrigger}
                  onClick={() => void analyzePhoto(currentFile.current!)}
                >
                  이 단일 의류 사진 분석
                </button>
              </section>
            )}
            <p role="status" hidden={needsReview}>
              {photoBusy
                ? '사진을 분석하고 있어요.'
                : analysis
                  ? '사진 분석 초안이에요. 직접 확인해주세요.'
                  : image
                    ? '직접 확인할 정보를 입력해주세요.'
                    : ''}
            </p>
            {!needsReview&&analysis?.uncertainFields.length ? (
              <p>
                확인 필요:{' '}
                {analysis.uncertainFields
                  .slice(0, 5)
                  .map((v) => v.slice(0, 60))
                  .join(' · ')}
              </p>
            ) : null}
            {!needsReview&&error && currentFile.current && (
              <button
                type="button"
                className="button secondary"
                disabled={photoBusy || linkBusy || cropOpen || photoScope !== 'single'}
                onClick={() => void analyzePhoto(currentFile.current!)}
              >
                사진 분석 다시 시도
              </button>
            )}
            <details hidden={needsReview}>
              <summary>상품 링크로 가져오기</summary>
              <p>
                검증된 쇼핑몰 연동은 아직 없어요. 링크를 읽거나 임의 페이지·이미지를 요청하지
                않아요.
              </p>
              <label className="field">
                상품 링크
                <input
                  type="url"
                  disabled={photoBusy || cropOpen}
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setLinkMessage('');
                    generation.current++;
                    controller.current?.abort();
                    setLinkBusy(false);
                    setLinkProduct(null);
                    setLinkConfirmed(false);
                  }}
                />
              </label>
              <button
                type="button"
                className="button secondary"
                disabled={linkBusy || photoBusy || cropOpen}
                onClick={() => void importLink()}
              >
                링크 지원 확인
              </button>
              {linkBusy && <p role="status">상품 링크를 확인하고 있어요.</p>}
              {linkMessage && <p role="status">{linkMessage}</p>}
              {linkProduct && (
                <section aria-label="가져온 상품 확인">
                  <h3>{linkProduct.title}</h3>
                  <img
                    alt="가져온 상품 대표 이미지"
                    src={linkProduct.image}
                    width={160}
                    height={180}
                    style={{ objectFit: 'contain' }}
                  />
                  <p>
                    상점의 대표 이미지예요. 선택한 색상·옵션의 사진과 다를 수 있어요. 가격·재고·핏은
                    판단하지 않아요.
                  </p>
                  {!!linkProduct.variants.length && (
                    <label className="field">
                      상품 옵션
                      <select
                        aria-label="상품 옵션"
                        value={linkOption}
                        onChange={(e) => {
                          setLinkOption(e.target.value);
                          setLinkConfirmed(false);
                          setConfirmed(false);
                          setImage('');
                        }}
                      >
                        <option value="">직접 선택해주세요</option>
                        {linkProduct.variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.title} · {v.options.join(' / ')}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={linkConfirmed}
                      onChange={(e) => setLinkConfirmed(e.target.checked)}
                    />
                    상품과 선택 옵션을 확인했어요
                  </label>
                  <button
                    className="button secondary"
                    disabled={!linkConfirmed || (!!linkProduct.variants.length && !linkOption)}
                    onClick={useLinkProduct}
                  >
                    선택 상품으로 비교 준비
                  </button>
                </section>
              )}
            </details>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                analyze(needsReview);
              }}
            >
              {needsReview&&analysis&&<><label className="field">옷 종류<select aria-label="구매 옷 종류" value={analysis.type} onChange={e=>{const type=e.target.value as PhotoAnalysis['type'];setAnalysis({...analysis,type,uncertainFields:analysis.uncertainFields.filter(k=>k!=='type')});patch({category:categoryForType(type,values.category)});}}>{Object.entries(garmentTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>{analysis.type==='knit_sweater'&&<label className="field">소매<select aria-label="구매 소매" value={analysis.sleeve} onChange={e=>{setAnalysis({...analysis,sleeve:e.target.value as PhotoAnalysis['sleeve'],uncertainFields:analysis.uncertainFields.filter(k=>k!=='sleeve')});setConfirmed(false);}}>{Object.entries(sleeveTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}</>}
              <label className="field" hidden={needsReview}>
                옷 이름
                <input
                  disabled={photoBusy || linkBusy || cropOpen}
                  value={values.name}
                  maxLength={60}
                  required
                  onChange={(e) => patch({ name: e.target.value })}
                />
              </label>
              <label className="field" hidden={needsReview}>
                카테고리
                <select
                  aria-label="카테고리"
                  disabled={photoBusy || linkBusy || cropOpen}
                  value={values.category}
                  onChange={(e) => patch({ category: e.target.value as Garment['category'] })}
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                주 색상
                <select
                  aria-label="주 색상"
                  disabled={photoBusy || linkBusy || cropOpen}
                  value={values.color}
                  onChange={(e) => patch({ color: e.target.value })}
                >
                  {[...new Set([...colors, '잘 모르겠어요', values.color])].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="field" hidden={needsReview}>
                스타일
                <select
                  aria-label="스타일"
                  disabled={photoBusy || linkBusy || cropOpen}
                  value={values.style}
                  onChange={(e) => patch({ style: e.target.value })}
                >
                  {[...styles, '잘 모르겠어요'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <div hidden={needsReview}><DesignGoalSelect
                value={designGoal}
                onChange={(goal) => {
                  setDesignGoal(goal);
                  setConfirmed(false);
                }}
              />
              <p className="caption">
                확인한 주색상과 자료 근거가 충분한 경우에만 이 기준을 후보 선택에 적용해요. 전체
                어울림·구매 권장 점수는 아니에요.
              </p>
              </div><label hidden={needsReview}>
                <input
                  type="checkbox"
                  disabled={photoBusy || linkBusy || cropOpen}
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                사진의 카테고리·색상·스타일을 확인했어요
              </label>
              {error && <ErrorBox message={error} />}
              <button
                className="button primary full"
                disabled={
                  !image ||
                  (!needsReview&&!confirmed) ||
                  (needsReview&&(!analysis||['unknown','other'].includes(analysis.type)||values.color==='잘 모르겠어요'||analysis.uncertainFields.includes('type')||(analysis.type==='knit_sweater'&&analysis.uncertainFields.includes('sleeve')))) ||
                  photoBusy ||
                  linkBusy ||
                  (!!linkProduct && !linkConfirmed) ||
                  cropOpen ||
                  (!!currentFile.current && photoScope !== 'single')
                }
              >
                {needsReview?'확인하고 분석 계속':'내 옷장과 비교하기'}
              </button>
            </form></div>
            }
          </section>
        </div>
      ) : !manual ? (
        <div className="purchase-simple-result" data-testid="purchase-simple-result">
          <div className="purchase-result-header"><div className="purchase-product">{!match && <GarmentImage item={product}/>}<div><h2>{product.name}</h2><p>{product.category} · {product.color}</p></div></div><button className="button secondary" onClick={()=>{quickQueued.current=false;setResult(null);setProduct(null);setConfirmed(false);}}>다른 옷 분석</button></div>
          <section aria-label="구매 비교 요약" data-testid="purchase-ai">
            <h2>{aiBusy?'내 옷과 비교하고 있어요…':'내 옷과 비교'}</h2>
            {composition&&<div data-testid="purchase-ai-result">
              {match ? <div className="purchase-photo-comparison" role="region" aria-label="구매 예정 옷과 내 옷 사진 비교">
                {ownedMatches.length > 1 && <div className="purchase-compare-controls">
                  <button type="button" className="button secondary" aria-label="이전 비교 옷" disabled={matchIndex === 0} onClick={() => stepComparison(-1)}><ArrowLeft size={18} aria-hidden="true" /></button>
                  <span role="status" aria-label="비교 순서">{matchIndex + 1} / {ownedMatches.length}</span>
                  <button type="button" className="button secondary" aria-label="다음 비교 옷" disabled={matchIndex === ownedMatches.length - 1} onClick={() => stepComparison(1)}><ArrowRight size={18} aria-hidden="true" /></button>
                </div>}
                <p className="purchase-pair-description" data-testid="purchase-pair-description" aria-live="polite" aria-atomic="true">
                  {match.facts?.similarity ? [match.facts.similarity, match.facts.difference || '사진에서 뚜렷한 차이는 확인되지 않아요.'].join(' ')
                    : '공통점과 차이점을 보려면 다시 분석해주세요.'}
                </p>
                <div className="purchase-compare-pair">
                  <figure><GarmentImage item={product} /><figcaption><span>구매 예정</span><strong>{product.name}</strong></figcaption></figure>
                  <figure key={match.item.id}><GarmentImage item={match.item} /><figcaption><span>내 옷</span><strong>{match.item.name}</strong></figcaption></figure>
                </div>
              </div> : <p>비교한 옷 중 겹치는 옷을 확인하지 못했어요.</p>}
            </div>}
            {!state.garments.some(g=>!g.excluded)&&<p>비교할 옷을 옷장에 추가해주세요.</p>}
            {aiError&&<><p role="alert">{aiError}</p><button className="button secondary" onClick={()=>void judgePurchase()}>분석 다시 시도</button></>}
          </section>
          <section><h2>내 옷으로 입어볼 조합</h2>
            {composition?.outfits.length===0&&<p>사진 근거가 충분한 조합을 찾지 못했어요.</p>}
            {looks.length>1&&<div className="purchase-compare-controls" aria-label="코디 넘기기">
              <button type="button" className="button secondary" aria-label="이전 조합" disabled={activeLook===0} onClick={()=>stepLook(-1)}><ArrowLeft size={18} aria-hidden="true"/></button>
              <span role="status" aria-label="조합 순서">{activeLook+1} / {looks.length}</span>
              <button type="button" className="button secondary" aria-label="다음 조합" disabled={activeLook===looks.length-1} onClick={()=>stepLook(1)}><ArrowRight size={18} aria-hidden="true"/></button>
            </div>}
            <div className="purchase-result-looks" aria-live="polite">{looks.slice(activeLook,activeLook+1).map(outfit=><article key={outfit.id} data-testid="purchase-candidate">
              <div className="purchase-look-photos">{[product, ...outfit.itemIds.filter(id => id !== product.id).flatMap(id => state.garments.find(g => g.id === id) ?? [])].map(item =>
                <figure key={item.id}><GarmentImage item={item} /><figcaption>{item.id === product.id && <span>구매 예정</span>}{item.name}</figcaption></figure>
              )}</div>
              <div className="purchase-outfit-copy"><h3>{outfit.title}</h3>
              <div className="outfit-explanation">
                <p><strong>선정 이유</strong> {outfit.evaluation?.reasons[0]?.observation}</p>
                <p><strong>이 코디의 장점</strong> {outfit.evaluation?.contextReason}</p>
              </div>
              </div>
            </article>)}</div>
          </section>
          <div className="purchase-footer"><p>구매 전에는 옷장에 저장하지 않아요.</p><button className="button primary" disabled={aiBusy} onClick={add}>구매했어요 · 옷장에 추가</button></div>
        </div>
      ) : (
        <>
          <div className="purchase-result-header">
            <div className="purchase-product">
              <GarmentImage item={product} />
              <div>
                <h2>{product.name}</h2>
                <p>
                  {product.category} · {product.color} · {product.style}
                </p>
                <p className="caption">
                  옷장에 아직 저장하지 않았어요
                </p>
              </div>
            </div>
            <button
              className="button secondary"
              onClick={() => {
                setResult(null);
                setConfirmed(false);
              }}
            >
              다른 상품 분석
            </button>
          </div>
          <section className="utility-panel" aria-label="AI 구매 판단" data-testid="purchase-ai">
            <button className="button primary" disabled={aiBusy||!state.garments.some(g=>!g.excluded)} onClick={()=>{setManual(false);void judgePurchase();}}>AI로 구매 판단받기</button>
          </section>
          <section className="utility-panel">
            <h2>새 옷이 더해주는 가능성</h2>
            {designGoal !== 'none' && !result.outfits.some((r) => r.designEffect) && (
              <p>
                표시 후보는 이 색 기준으로 추가 순서를 바꾸지 않았어요. 확인 정보 부족·동률·이미
                먼저인 경우에는 상승 이유를 만들지 않아요.
              </p>
            )}
            <p>
              확인된 속성과 다양성으로 추린 상품 포함 코디 {result.outfits.length}개를 보여줘요. 이 수는 신규 코디
              수나 구매 권장 점수가 아니에요.
            </p>
            <p className="caption">
              각 카테고리 전체의 확인된 속성을 살핀 뒤 최대 12개로 좁혀 조합 {result.generated}개를 생성하고, 다른
              보유 옷이 등장하는 예시를 우선해 최대 6개 표시해요.
              {result.bounded ? ' 전체 옷장을 모두 비교한 것은 아니에요.' : ''}
            </p>
          </section>
          <section className="purchase-section" data-testid="purchase-overlap">
            <h2>입력 속성이 겹치는 보유 옷</h2>
            <p>
              세부 종류·입는 자리와 추가 속성 근거가 있는 옷만 중복 후보로 표시해요. 실제 이미지 유사도·핏·소재는 비교하지 않았어요. 옷장에 입력된 정보도 틀리거나 모호할
              수 있어요.
            </p>
            {result.overlapState === 'insufficient' ? (
              <p role="status">
                판단 보류 · 세부 종류·색상 또는 소매·패턴 정보가 부족해 중복 여부를 판단하지 않았어요.
              </p>
            ) : result.overlapState === 'none' ? (
              <p role="status">
                뚜렷한 중복 없음 · 비교 가능한 세부 종류와 확인한 속성에서 중복 후보를 찾지 못했어요. 새 코디라는 뜻은 아니에요.
              </p>
            ) : (
              <>
                <p>
                  속성이 겹치는 옷 {result.overlaps.length}개 중 최대 6개 표시 · 가능한 대체 후보{' '}
                  {result.substitutes.length}개 (미검증)
                </p>
                <div className="purchase-similar-grid">
                  {result.overlaps.slice(0, 6).map(({ item, matched }) => (
                    <div key={item.id}>
                      <GarmentCard item={item} />
                      <p>
                        {matched.map((k) => ({type:'세부 종류·입는 자리',color:'색상',style:'스타일',sleeve:'소매',pattern:'패턴'}[k] || k)).join('·')} 일치 ·
                        카테고리 {item.category}
                      </p>
                    </div>
                  ))}
                </div>
                {!result.substitutes.length && (
                  <p>일부 속성만 겹쳐 같은 자리의 대체 후보로 판단하기는 부족해요.</p>
                )}
              </>
            )}
            {result.overlapState==='overlap'&&result.pendingOverlapCount>0&&<p>판단 보류 {result.pendingOverlapCount}벌 · 정보가 부족한 옷은 중복 목록에 넣지 않았어요.</p>}
          </section>
          <section className="purchase-section">
            <h2>상품과 함께 구성한 코디</h2>
            {result.defaultExcludedShorts>0&&<p data-testid="purchase-default-exclusion">확인된 긴팔 니트와 반바지는 구매 기본 후보에서 제외했어요. 계절이나 보온성을 판단한 것은 아니에요.</p>}
            {!result.outfits.length ? (
              <p role="status">
                {result.defaultExcludedShorts>0?`현재 확인한 옷으로는 구매 기본 후보를 만들 수 없어요. 함께 입을 ${result.missing.join('·')||'다른 하의'} 정보를 확인하거나 추가해주세요.`:<>조합를 만들려면 {result.missing.join('·') || '함께 입을 옷'} 정보가 더 필요해요.</>} 활용 가치가 없다는 판단은 아니에요.
              </p>
            ) : (
              <div
                className={
                  'purchase-outfits' +
                  (result.outfits.some((r) => r.designComparison || r.designEffect)
                    ? ' design-readable'
                    : '')
                }
              >
                {result.outfits.map(
                  (
                    {
                      outfit,
                      relations,
                      selectionReasons,
                      replacement,
                      pattern,
                      designEffect,
                      designFacts,
                      designComparison,
                    },
                    i,
                  ) => (
                    <article key={outfit.id} data-testid="purchase-candidate" data-candidate-id={outfit.id}>

                      <OutfitCollage outfit={outfit} items={[...state.garments, product]} />
                      <div className="purchase-outfit-copy">

                        <h3>상품 활용 후보 {i + 1}</h3>
                        {selectionReasons.length>0&&<details data-testid="purchase-selection-reasons"><summary>이 후보를 먼저 살핀 근거</summary>{selectionReasons.map((r,n)=><p key={n}>{r.text}{r.source&&<> <a href={r.source.url} target="_blank" rel="noreferrer">{r.source.title}</a> · {r.source.locator}</>}</p>)}</details>}
                        {relations.length ? (
                          relations.map((text) => <p key={text}>{text}</p>)
                        ) : (
                          <p>비교할 색상·스타일 정보가 부족해요. 구성만 확인해주세요.</p>
                        )}
                        {designEffect && (
                          <>
                            <p>
                              {designGoal === 'repeat' ? '같은 색 반복' : '흑백 대비'}를 우선한다는
                              선택과 확인된 색 관계로{' '}
                              {designEffect === 'included'
                                ? '표시 후보에 포함했어요.'
                                : '기본 표시 순서보다 앞에 두었어요.'}
                            </p>
                            <DesignEvidence
                              facts={designFacts}
                              label="선택 순서에 사용한 색 근거"
                            />
                          </>
                        )}
                        {designComparison && (
                          <details
                            className="purchase-design-comparison"
                            data-testid="purchase-design-comparison"
                          >
                            <summary>지금 입기 / 사면 달라지는 점</summary>
                            <p>
                              같은 하의·신발을 고정하고 상의만 바꿔본 구성이에요. 대체 가능성·구매
                              필요를 확정하지 않아요.
                            </p>
                            <h4>지금 입기 · 보유 상의 구성</h4>
                            <OutfitCollage outfit={designComparison.now} items={state.garments} />
                            <DesignEvidence facts={designComparison.currentFacts} />
                            <h4>사면 달라지는 점 · 구매 후보 구성</h4>
                            <p>{designComparison.reason}</p>
                            <DesignEvidence facts={designComparison.purchaseFacts} />
                          </details>
                        )}
                        {pattern && (
                          <p className="caption">
                            서로 다른 긍정 기록 조합 {pattern.outfits}개·옷 {pattern.items}개에{' '}
                            {pattern.category}의 {pattern.attribute === 'color' ? '색상' : '스타일'}{' '}
                            {pattern.value}가 반복돼, 동률 예시를 고를 때만 약하게 참고했어요.
                            상황별 취향은 확인되지 않아요.
                          </p>
                        )}
                        {replacement ? (
                          <details>
                            <summary>보유 옷으로 같은 자리 바꿔보기 (미검증)</summary>
                            <p>{replacement.reason} 나머지 옷은 같아요.</p>
                            <OutfitCollage outfit={replacement.outfit} items={state.garments} />
                            <p>{replacement.item.name}로 상품 자리만 교체</p>
                          </details>
                        ) : (
                          <p className="caption">
                            세부 종류·입는 자리와 추가 속성이 확인된 보유 대체 후보가 없어요.
                            독창성이나 신규 활용을 뜻하지 않아요.
                          </p>
                        )}
                      </div>
                    </article>
                  ),
                )}
              </div>
            )}
          </section>
          <section className="purchase-section">
            <h2>기록을 참고하는 범위</h2>
            <p>
              좋아요 또는 실제 착용이 있는 서로 다른 정확한 조합{' '}
              {result.history.positiveExactOutfits}개를 확인했어요. 같은 조합의 반복 날짜·중복
              좋아요는 새 패턴으로 세지 않아요.
            </p>
            <p>
              서로 다른 조합과 서로 다른 옷에서 반복된 색상·스타일만 약하게 참고해요. 착용 예정·예시
              착용·건너뛰기는 쓰지 않고, 거절한 조합을 개별 옷의 싫어요로 해석하지 않아요. 기록에
              상황 정보가 없어 상황별 선호는 판단하지 않아요. 일반 AI 추천 순서는 변경하지 않아요.
            </p>
          </section>
          <div className="purchase-footer">
            <p>사진과 후보는 임시 상태예요. 실제 구매 후 명시적으로 추가할 때만 저장해요.</p>
            <button className="button primary" onClick={add}>
              구매했어요 · 옷장에 추가
            </button>
            <Link href="/" className="button secondary">
              HOME으로
            </Link>
          </div>
        </>
      )}
    </>
  );
}
