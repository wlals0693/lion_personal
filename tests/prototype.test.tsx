import { JSDOM } from 'jsdom';
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { initialState, demoState, sampleGarments } from '../lib/seed';
import { generateOutfits, mockPurchase } from '../lib/wardrobe-logic';
import { wardrobeRepository } from '../lib/repository';
import { readPhoto } from '../lib/photo';
import type { Garment, WardrobeState, Outfit } from '../lib/types';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost:3000',
});
Object.assign(globalThis, {
  self: dom.window,
  Node: dom.window.Node,
  location: dom.window.location,
});
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  HTMLInputElement: dom.window.HTMLInputElement,
  MutationObserver: dom.window.MutationObserver,
  localStorage: dom.window.localStorage,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(fn, 0),
  cancelAnimationFrame: clearTimeout,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { render, screen, within, waitFor, cleanup, fireEvent } =
  await import('@testing-library/react');
const { default: userEvent } = await import('@testing-library/user-event');
const { AppRouterContext } =
  await import('next/dist/shared/lib/app-router-context.shared-runtime.js');
const { PathnameContext, SearchParamsContext } =
  await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js');
const { StoreProvider } = await import('../components/store');
const { Application } = await import('../components/application');

const KEY = 'ai-wardrobe-prototype:v1';
function stored(): WardrobeState {
  return JSON.parse(localStorage.getItem(KEY)!);
}
function Harness({ start = '/' }: { start?: string }) {
  const [href, setHref] = useState(start);
  const url = new URL(href, 'http://localhost:3000');
  const router = {
    push: setHref,
    replace: setHref,
    back() {},
    forward() {},
    refresh() {},
    prefetch() {},
    bfcacheId: 'test',
  };
  // Exercise UI/state; framework navigation is stubbed, not a browser E2E claim.
  return (
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value={url.pathname}>
        <SearchParamsContext.Provider value={url.searchParams}>
          <div
            onClickCapture={(e) => {
              const a = (e.target as Element).closest('a');
              if (a) {
                e.preventDefault();
                e.stopPropagation();
                setHref(a.getAttribute('href') || '/');
              }
            }}
          >
            <StoreProvider>
              <Application />
            </StoreProvider>
          </div>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  );
}
const originalTestFetch = globalThis.fetch;
const originalTestImage = globalThis.Image;
const originalDecode = Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
const originalGetContext = dom.window.HTMLCanvasElement.prototype.getContext;
const originalToDataURL = dom.window.HTMLCanvasElement.prototype.toDataURL;
afterEach(() => {
  globalThis.fetch = originalTestFetch;
  globalThis.Image = originalTestImage;
  if (originalDecode) Object.defineProperty(globalThis,'createImageBitmap',originalDecode);
  else Reflect.deleteProperty(globalThis,'createImageBitmap');
  dom.window.HTMLCanvasElement.prototype.getContext = originalGetContext;
  dom.window.HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
  cleanup();
  localStorage.clear();
});

test('complete outfit slots, excluded items, and newly registered anchor are respected', () => {
  const items = sampleGarments();
  const added: Garment = { ...items[0], id: 'new-top', name: '새 상의' };
  const results = generateOutfits(
    [added, ...items.map((g) => ({ ...g, excluded: g.id === 'b001' }))],
    '일상',
    'new-top',
  );
  assert.ok(results.length > 0);
  assert.ok(results.every((o) => o.itemIds.includes('new-top') && !o.itemIds.includes('b001')));
  for (const o of results) assert.equal(o.itemIds.length, 3);
  assert.equal(
    generateOutfits(
      items.filter((g) => g.category !== '신발'),
      '일상',
    ).length,
    0,
  );
  assert.equal(generateOutfits(items, '일상', 'missing').length, 0);
});
test('onepiece and shoes can form an outfit without top or bottom', () => {
  const dress: Garment = { ...sampleGarments()[0], id: 'dress', category: '원피스' };
  const results = generateOutfits(
    [dress, ...sampleGarments().filter((g) => g.category === '신발')],
    '일상',
    'dress',
  );
  assert.equal(results.length, 4);
  assert.ok(results.every((o) => o.itemIds.length === 2 && o.itemIds.includes('dress')));
});
test('purchase fixture uses current wardrobe and separates replacement from additional combinations', () => {
  const items = sampleGarments();
  const product = { ...items[0], id: 'product' };
  const result = mockPurchase(items, product);
  assert.equal(result.mock, true);
  assert.equal(result.possible, result.replaceable + result.additional);
  assert.ok(result.outfits.every((o) => o.outfit.itemIds.includes('product')));
  assert.ok(result.replaceable > 0);
  assert.ok(result.partners.every((g) => items.some((i) => i.id === g.id)));
  assert.equal(mockPurchase([], product).possible, 0);
  const changed = mockPurchase(
    items.filter((g) => g.category !== '신발'),
    product,
  );
  assert.equal(changed.possible, 0);
});
test('repository persists shared state and reports malformed saved data', () => {
  const state = initialState();
  state.likes = ['outfit:t001:b001:s001'];
  wardrobeRepository.save(state);
  assert.deepEqual(wardrobeRepository.load(), state);
  localStorage.setItem(KEY, 'invalid');
  assert.throws(() => wardrobeRepository.load(), /읽지 못했어요/);
});
test('unsupported or oversized photos are rejected before image decoding', async () => {
  await assert.rejects(
    () =>
      readPhoto(new dom.window.File(['x'], 'bad.txt', { type: 'text/plain' }) as unknown as File),
    /JPG/,
  );
  const tooBig = { type: 'image/jpeg', size: 13 * 1024 * 1024 } as File;
  await assert.rejects(() => readPhoto(tooBig), /12MB/);
});
async function uploadSyntheticPhoto(name='인디고 데님 셔츠',type='shirt') {
  globalThis.Image = class {width=16;height=16;onload?:()=>void;set src(_:string){queueMicrotask(()=>this.onload?.());}} as unknown as typeof Image;
  dom.window.HTMLCanvasElement.prototype.getContext=(()=>({drawImage(){}})) as unknown as typeof dom.window.HTMLCanvasElement.prototype.getContext;
  dom.window.HTMLCanvasElement.prototype.toDataURL=()=>testPhoto;
  const previous=globalThis.fetch;
  globalThis.fetch=async(url,init)=>String(url)==='/api/garments/analyze'?Response.json({type,sleeve:'unknown',name,color:'네이비',style:'캐주얼',pattern:'무지',neckline:'확인 필요',materialGuess:'확인 필요',uncertainFields:[],inferenceMs:0}):previous(url,init);
  fireEvent.change(await screen.findByLabelText('의류 사진 선택'),{target:{files:[new File([new Uint8Array([1])],'synthetic.png',{type:'image/png'})]}});
  await screen.findByRole('button',{name:'사진 바꾸기'});
  assert.equal(screen.queryByText('사진이 없다면 예시로 체험해보세요'),null);
}

test('login → onboarding → registration → anchored outfit → planned record → user record → purchase → HOME', async () => {
  const user = userEvent.setup({ document });
  render(<Harness />);
  await screen.findByRole('heading', { name: '로그인' });
  assert.equal(screen.queryByRole('img'), null);
  assert.equal(screen.queryByRole('button', { name: /가입 없이 데모 체험/ }), null);
  await user.click(screen.getByRole('button', { name: /^회원가입$/ }));
  await screen.findByRole('heading', { name: '회원가입' });
  assert.equal(screen.getByLabelText('비밀번호').getAttribute('autocomplete'), 'new-password');
  await user.click(screen.getByRole('button', { name: /^로그인$/ }));
  assert.equal(screen.getByLabelText('비밀번호').getAttribute('autocomplete'), 'current-password');
  await user.type(screen.getByLabelText('이메일'), 'demo@wardrobe.local');
  await user.type(screen.getByLabelText('비밀번호'), 'offline-test');
  await user.click(screen.getByRole('button', { name: /^로그인$/ }));
  await screen.findByRole('heading', { name: /어떤 스타일/ }, { timeout: 3000 });
  await user.click(screen.getByRole('button', { name: '다음' }));
  assert.equal(screen.queryByRole('button', { name: '예시 옷 12벌로 먼저 체험' }),null);
  await user.click(screen.getByRole('button', { name: '건너뛰고 빈 옷장 둘러보기' }));
  await screen.findByRole('heading', {name: '어떤 옷을 입을지 고민중이신가요?'});
  cleanup();
  wardrobeRepository.save({...stored(),garments:sampleGarments()});
  render(<Harness />);
  await screen.findByRole('heading', { name: "어떤 옷을 입을지 고민중이신가요?" });
  await user.click(
    within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', {
      name: '옷장',
    }),
  );
  await user.click(screen.getByRole('link', { name: '옷 등록' }));
  await uploadSyntheticPhoto();
  await screen.findByRole('heading', { name: '이렇게 등록할까요?' }, { timeout: 3000 });
  await user.clear(screen.getByLabelText('옷 이름'));
  await user.type(screen.getByLabelText('옷 이름'), '새로 등록한 셔츠');
  await user.click(screen.getByRole('button', { name: '내 옷장에 저장' }));
  await screen.findByRole('heading', { name: '새로 등록한 셔츠' });
  const added = stored().garments.find((g) => g.name === '새로 등록한 셔츠')!;
  assert.ok(added);
  assert.equal(stored().garments.length, 13);
  await user.click(screen.getByRole('link', { name: '이 옷으로 코디 추천' }));
  await screen.findByRole('heading', { name: '오늘, 어떻게 입을까요?' });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = mockComposeFetch(async (input, init) => {
    assert.equal(String(input), '/api/looks/compose');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.anchor, added.id);
    return composeFixture(body, [generateOutfits(stored().garments,body.occasion,added.id)[0]]);
  });
  try {
    await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));
    await screen.findByTestId('ai-outfit-card');
  } finally { globalThis.fetch = previousFetch; }
  assert.equal(screen.queryByRole('link',{name:'코디 자세히 보기'}),null);
  await user.click(screen.getByRole('button', { name: '코디 좋아요' }));
  assert.equal(stored().likes.length, 1);
  await user.click(screen.getByRole('button', { name: '오늘 입을래요' }));
  await screen.findByRole('heading', { name: '기록 수정' });
  const planned = stored().records.find((r) => r.itemIds.includes(added.id))!;
  assert.equal(planned.status, 'planned');
  await user.selectOptions(screen.getByLabelText('기록 종류'), 'recorded');
  await user.click(screen.getByRole('button', { name: '기록 저장' }));
  assert.equal(stored().records.find((r) => r.id === planned.id)?.status, 'recorded');
  await user.click(
    within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', {
      name: '구매분석',
    }),
  );
  await user.click(await screen.findByRole('button',{name:'직접 확인하며 분석'}));
  await uploadSyntheticPhoto();
  await user.selectOptions(screen.getByLabelText('구매 사진 구성'),'single');
  await user.type(screen.getByLabelText('옷 이름'), '구매 예정 셔츠');
  await user.selectOptions(screen.getByLabelText('주 색상'),'네이비');
  await user.selectOptions(screen.getByLabelText('스타일'),'캐주얼');
  await user.click(screen.getByRole('checkbox', { name: '사진의 카테고리·색상·스타일을 확인했어요' }));
  await user.click(screen.getByRole('button', { name: '내 옷장과 비교하기' }));
  await screen.findByRole('heading', { name: '새 옷이 더해주는 가능성' }, { timeout: 3000 });
  assert.ok(screen.getByText(/옷장에 아직 저장하지 않았어요/));
  await user.click(screen.getByRole('link', { name: 'HOME으로' }));
  await screen.findByRole('heading', { name: "어떤 옷을 입을지 고민중이신가요?" });
  assert.ok(screen.getByText('13벌의 가능성'));
  cleanup();
  render(<Harness start="/wardrobe" />);
  await screen.findByRole('heading', { name: '나의 옷장' });
  assert.ok(screen.getByRole('heading', { name: '새로 등록한 셔츠' }));
});
test('recommendation error, retry, exclusion and restoration change shared results', async () => {
  const state = initialState();
  state.loggedIn = true;
  state.onboarded = true;
  wardrobeRepository.save(state);
  const user = userEvent.setup({ document });
  const previousFetch = globalThis.fetch;
  let attempts=0;
  globalThis.fetch=mockComposeFetch(async(input,init)=>{
    assert.equal(String(input),'/api/looks/compose');
    const body=JSON.parse(String(init?.body));
    return ++attempts===1 ? Response.json({}, {status:503}) : composeFixture(body,[generateOutfits(state.garments,body.occasion,'t001')[0]]);
  });
  try {
    render(<Harness start="/outfits?anchor=t001" />);
    await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button',{name:'다시 시도'}));
    await screen.findByTestId('ai-outfit-card');
    assert.equal(attempts,2);
  } finally {globalThis.fetch=previousFetch;}
  await user.click(
    within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', {
      name: '옷장',
    }),
  );
  await user.click(screen.getByRole('heading', { name: '차콜 그래픽 티셔츠' }));
  await user.click(screen.getByRole('button', { name: '추천 제외' }));
  assert.equal(stored().garments.find((g) => g.id === 't001')?.excluded, true);
  await user.click(screen.getAllByRole('link', { name: '마이페이지' })[0]);
  await user.click(screen.getByRole('button', { name: '해제' }));
  assert.equal(stored().garments.find((g) => g.id === 't001')?.excluded, false);
});
test('record editing and deletion are reflected in storage', async () => {
  const state = demoState();
  state.loggedIn = true;
  state.onboarded = true;
  wardrobeRepository.save(state);
  const user = userEvent.setup({ document });
  render(<Harness start="/records?edit=sample-record-1" />);
  const memo = await screen.findByLabelText('메모');
  await user.clear(memo);
  await user.type(memo, '수정한 메모');
  await user.click(screen.getByRole('button', { name: '기록 저장' }));
  assert.equal(stored().records.find((r) => r.id === 'sample-record-1')?.note, '수정한 메모');
  await user.click(screen.getByRole('button', { name: '기록 삭제' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제하기' }));
  assert.ok(!stored().records.some((r) => r.id === 'sample-record-1'));
});
test('garment editing and deletion clean linked records and liked outfits', async () => {
  const state = initialState();
  state.loggedIn = true;
  state.onboarded = true;
  state.likes = ['outfit:t002:b005:s002'];
  wardrobeRepository.save(state);
  const user = userEvent.setup({ document });
  render(<Harness start="/wardrobe/t002/edit" />);
  const name = await screen.findByLabelText('옷 이름');
  await user.clear(name);
  await user.type(name, '수정한 티셔츠');
  await user.click(screen.getByRole('button', { name: '수정한 정보 저장' }));
  await screen.findByRole('heading', { name: '수정한 티셔츠' });
  await user.click(screen.getByRole('button', { name: '삭제' }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제하기' }));
  assert.ok(!stored().garments.some((g) => g.id === 't002'));
  assert.equal(stored().likes.length, 0);
  assert.ok(stored().records.every((r) => !r.itemIds.includes('t002')));
});
test('empty closet can skip onboarding and shows useful empty states', async () => {
  const state = initialState();
  state.loggedIn = true;
  wardrobeRepository.save(state);
  const user = userEvent.setup({ document });
  render(<Harness start="/onboarding" />);
  await user.click(await screen.findByRole('button', { name: '나중에 설정하기' }));
  await user.click(screen.getByRole('button', { name: '건너뛰고 빈 옷장 둘러보기' }));
  await screen.findByRole('heading', { name: "어떤 옷을 입을지 고민중이신가요?" });
  assert.equal(stored().garments.length, 0);
  await user.click(
    within(screen.getByRole('navigation', { name: '주요 메뉴' })).getByRole('link', {
      name: '옷장',
    }),
  );
  await screen.findByRole('heading', { name: '아직 비어 있는 옷장' });
});

test('purchased product becomes a real wardrobe item with an anchored recommendation entry', async () => {
  const state = initialState();
  state.loggedIn = true;
  state.onboarded = true;
  wardrobeRepository.save(state);
  const user = userEvent.setup({ document });
  render(<Harness start="/purchase" />);
  await user.click(await screen.findByRole('button',{name:'직접 확인하며 분석'}));
  await uploadSyntheticPhoto('화이트 배색 스니커즈','sneakers');
  await user.selectOptions(screen.getByLabelText('구매 사진 구성'),'single');
  await user.clear(screen.getByLabelText('옷 이름'));
  await user.type(screen.getByLabelText('옷 이름'),'화이트 배색 스니커즈');
  await user.selectOptions(screen.getByLabelText('카테고리'),'신발');
  await user.selectOptions(screen.getByLabelText('주 색상'),'화이트');
  await user.selectOptions(screen.getByLabelText('스타일'),'캐주얼');
  await user.click(screen.getByRole('checkbox', { name: '사진의 카테고리·색상·스타일을 확인했어요' }));
  await user.click(screen.getByRole('button', { name: '내 옷장과 비교하기' }));
  await screen.findByRole('heading', { name: '새 옷이 더해주는 가능성' }, { timeout: 3000 });
  await user.click(screen.getByRole('button', { name: '구매했어요 · 옷장에 추가' }));
  await screen.findByRole('heading', { name: '화이트 배색 스니커즈' });
  const product = stored().garments.find((g) => g.id.startsWith('purchase-'))!;
  assert.equal(product.category, '신발');
  assert.equal(stored().garments.length, 13);
  assert.ok(
    screen
      .getByRole('link', { name: '이 옷으로 코디 추천' })
      .getAttribute('href')
      ?.includes(product.id),
  );
});

test('profile preferences and region persist', async () => {
  const state = initialState();
  state.loggedIn = true;
  state.onboarded = true;
  wardrobeRepository.save(state);
  const user = userEvent.setup({ document });
  render(<Harness start="/profile" />);
  const nickname = await screen.findByLabelText('닉네임');
  await user.clear(nickname);
  await user.type(nickname, '테스터');
  await user.selectOptions(screen.getByLabelText('날씨 지역'), '부산');
  await user.click(screen.getByRole('button', { name: '설정 저장' }));
  assert.equal(stored().profile.nickname, '테스터');
  assert.equal(stored().profile.region, '부산');
});

const testPhoto = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG1sAAAAASUVORK5CYII=';
function withRasterPhotos(items: Garment[]) {
  return items.map(g => ({...g, image: testPhoto}));
}
function mockComposeFetch(handler: typeof fetch): typeof fetch {
  // JSDOM has no image decoder. Chromium coverage exercises the real canvas and encoding.
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true, value: async () => ({width: 1,height: 1,close() {}}),
  });
  dom.window.HTMLCanvasElement.prototype.getContext = (() => ({fillRect() {}, drawImage() {}})) as unknown as typeof dom.window.HTMLCanvasElement.prototype.getContext;
  dom.window.HTMLCanvasElement.prototype.toDataURL = () => testPhoto.replace('image/png','image/jpeg');
  return async (url, init) => (String(url) === testPhoto || String(url).startsWith('data:image/') || String(url).startsWith('/clothes/')) ? new Response(new Uint8Array([1])) : handler(url, init);
}
function composeFixture(body: {occasion:string; items:Garment[]; candidates?:unknown}, ordered: Outfit[], details: Partial<NonNullable<Outfit['evaluation']>> = {}) {
  assert.equal(body.candidates, undefined);
  return Response.json({outfits: ordered.map((o,index) => ({
    ...o, occasion: body.occasion,
    evaluation:{decision:'recommend', selectionRank:index+1, visual:'ordinary', context:'suitable',
      reasons:[{aspect:'color',observation:'합성 사진의 배색을 연결해요.'}],
      contextReason:'합성 조합의 장점', limitations:['합성 응답'], ...details},
  })),summary:'합성 응답',overlapIds:[]});
}
test('candidate refresh reaches a newly appended shoe despite 20-photo cap and old wear/like signals, without auto calls', async () => {
  const { coverageCloset } = await import('./fixtures/candidate-coverage');
  const { AiOutfitEvaluator } = await import('../components/ai-outfits');
  const items = coverageCloset(),
    oldFetch = globalThis.fetch;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
    oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const payloads: { candidates?: unknown; anchor?: string; activity?: { ids: string[]; liked: boolean; wornDays: number }[]; items: { id: string }[] }[] =
    [];
  const warm = ['coverage-top', 'coverage-bottom', 'old-warm-shoe-0'];
  globalThis.fetch = mockComposeFetch(async (input, init) => {
    assert.equal(String(input), '/api/looks/compose');
    const body = JSON.parse(String(init?.body));
    payloads.push(body);
    return composeFixture(body, []);
  });
  try {
    render(
      <AiOutfitEvaluator
        items={items}
        anchor="coverage-top"
        occasion="일상·산책"
        likes={['outfit:' + warm.join(':')]}
        records={[1, 2].map((n) => ({
          id: 'saved-synthetic-' + n,
          itemIds: warm,
          date: '2026-12-0' + n,
          status: 'recorded',
          note: '합성 저장 이력',
        }))}
      />,
    );
    assert.equal(payloads.length, 0);
    const user = userEvent.setup({ document });
    await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
    await waitFor(() =>
      assert.equal(
        screen.getByRole('button', { name: '다시 추천받기' }).hasAttribute('disabled'),
        false,
      ),
    );
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].items.length, 20);
    assert.ok(payloads[0].activity?.some(r=>r.liked && r.wornDays===2));
    assert.ok(!payloads[0].items.some((g) => g.id === 'new-bright-shoe'));
    await user.click(screen.getByRole('button', { name: '비교할 옷 범위 바꾸기' }));
    assert.equal(payloads.length, 1); // refreshing candidates itself never invokes AI.
    await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
    await waitFor(() => assert.equal(payloads.length, 2));
    assert.ok(payloads[1].items.some((g) => g.id === 'new-bright-shoe'));
    for (const p of payloads) {
      assert.ok(p.items.length <= 20);
      assert.equal(p.candidates, undefined);
      assert.equal(p.anchor, 'coverage-top');
      assert.ok(p.items.some(g=>g.id===p.anchor));
    }
    assert.equal(screen.queryByTestId('ai-outfit-card'), null); // included candidate is not a model-selected recommendation.
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of [
      ['NEXT_PUBLIC_SUPABASE_URL', oldUrl],
      ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
  }
});

test('removed comparison controls never call compare; personal signals and context remain valid in two cases', async () => {
  const { presentationCase } = await import('./fixtures/comparison-presentation');
  const { AiOutfitEvaluator } = await import('../components/ai-outfits');
  const oldFetch = globalThis.fetch,
    oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
    oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  try {
    for (const kind of ['navy', 'school'] as const) {
      cleanup();
      const c = presentationCase(kind),
        [dark, white] = c.outfits;
      c.items = withRasterPhotos(c.items);
      let evaluations = 0,
        comparisons = 0;
      const pairs: string[][] = [];
      let likes: string[] = [];
      let occasion = kind === 'navy' ? '일상·산책' : '출근·등교';
      globalThis.fetch = mockComposeFetch(async (input, init) => {
        const body = JSON.parse(String(init?.body));
        assert.ok(!JSON.stringify(body).includes(c.referenceContext));

        assert.equal(String(input), '/api/looks/compose');
        evaluations++;
        const prefersDark = body.activity.some((r:{ids:string[];liked:boolean})=>r.liked&&r.ids.includes(c.items[2].id));
        return composeFixture(body, prefersDark?[dark,white]:[white,dark]);
      });
      const props = () => ({ items: c.items, anchor: c.items[0].id, occasion, likes });
      let view = render(<AiOutfitEvaluator {...props()} />);
      const user = userEvent.setup({ document });
      assert.equal(evaluations, 0);
      assert.equal(comparisons, 0);
      await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
      await screen.findAllByTestId('ai-outfit-card');
      assert.ok(screen.getAllByTestId('ai-outfit-card')[0].textContent?.includes(c.items[3].name));
      assert.equal(screen.getAllByTestId('ai-outfit-card').length, 2);
      assert.ok(screen.getAllByTestId('ai-outfit-card')[1].textContent?.includes(c.items[2].name));
      assert.equal(screen.queryByRole('button',{name:'비교할 코디 선택'}),null);
      assert.equal(screen.queryByRole('dialog'),null);
      if(kind==='navy'){
        likes=[dark.id];view.rerender(<AiOutfitEvaluator {...props()}/>);
        assert.equal(evaluations,1);assert.equal(comparisons,0);
        await user.click(screen.getByRole('button',{name:'다시 추천받기'}));
        await waitFor(()=>assert.ok(screen.getAllByTestId('ai-outfit-card')[0].textContent?.includes(c.items[2].name)));
      }
      const beforeEval = evaluations,
        beforeCompare = comparisons;
      occasion = '여행·나들이';
      view.rerender(<AiOutfitEvaluator {...props()} />);
      await waitFor(() => assert.equal(screen.queryByTestId('comparison-summary'), null));
      assert.equal(evaluations, beforeEval);
      assert.equal(comparisons, beforeCompare);
      await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
      await screen.findAllByTestId('ai-outfit-card');
      assert.equal(screen.queryByRole('button',{name:'비교할 코디 선택'}),null);
      assert.equal(evaluations,beforeEval+1);assert.equal(comparisons,0);
      view.unmount();
      view = render(<AiOutfitEvaluator {...props()} />);
      assert.equal(screen.queryByTestId('comparison-summary'), null);
      assert.equal(evaluations, beforeEval + 1);
      assert.equal(comparisons, beforeCompare);
      view.unmount();
    }
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of [
      ['NEXT_PUBLIC_SUPABASE_URL', oldUrl],
      ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
  }
});

test('first unavailable analysis keeps the unassessed gallery hidden; manual recovery and previous/current-context rules remain separate', async () => {
  const { presentationCase } = await import('./fixtures/comparison-presentation');
  const c = presentationCase('navy');
  c.items = withRasterPhotos(c.items);
  const oldFetch = globalThis.fetch,
    oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
    oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let mode = 'unavailable',
    calls = 0;
  globalThis.fetch = mockComposeFetch(async (input, init) => {
    assert.equal(String(input), '/api/looks/compose');
    calls++;
    const body = JSON.parse(String(init?.body));
    if (mode === 'unavailable')
      return Response.json({ error: 'PRIVATE_SYNTHETIC_DETAIL' }, { status: 503 });
    return composeFixture(body,[c.outfits[1]]);
  });
  const base = {
    ...initialState(),
    loggedIn: true,
    onboarded: true,
    garments: c.items,
    records: [],
    likes: [],
    dislikedOutfits: [],
    evaluatedOutfits: [],
  };
  try {
    wardrobeRepository.save(base);
    const view = render(<Harness start={'/outfits?anchor=' + c.items[0].id} />);
    const user = userEvent.setup({ document });
    await screen.findByRole('heading',{name:'오늘, 어떻게 입을까요?'});
    assert.equal(calls, 0);
    const localCards = () =>
      Array.from(view.container.querySelectorAll('.outfit-grid > .outfit-card'));
    assert.equal(localCards().length, 0);
    await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
    await screen.findByText(/지금은 코디 분석을 이용하기 어려워요/);
    assert.equal(calls, 1);
    assert.equal(screen.queryByTestId('ai-outfit-card'), null);
    assert.equal(screen.queryByTestId('previous-evaluation'), null);
    assert.equal(localCards().length, 0);
    assert.equal(screen.queryByRole('button',{name:'다른 코디 보기'}),null);
    assert.equal(calls,1);
    mode = 'success';
    await user.click(screen.getByRole('button', { name: '다시 시도' }));
    await screen.findByTestId('ai-outfit-card');
    assert.equal(calls, 2);
    assert.equal(localCards().length, 0);
    mode = 'unavailable';
    await user.click(screen.getByRole('button', { name: '다시 추천받기' }));
    await screen.findByTestId('previous-evaluation');
    assert.equal(calls, 3);
    assert.equal(localCards().length, 0);
    assert.ok(screen.getByTestId('ai-outfit-card').textContent?.includes(c.items[3].name));
    await user.click(screen.getByRole('button', { name: '깔끔함' }));
    await screen.findByRole('heading',{name:'오늘, 어떻게 입을까요?'});
    assert.equal(screen.queryByTestId('previous-evaluation'), null);
    assert.equal(screen.queryByTestId('ai-outfit-card'), null);
    assert.equal(calls, 3);
    assert.equal(localCards().length,0);
    await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
    await screen.findByText(/지금은 코디 분석을 이용하기 어려워요/);
    assert.equal(calls, 4);
    assert.equal(localCards().length, 0);
    view.unmount();
    wardrobeRepository.save({ ...base, garments: c.items.slice(0, 2) });
    render(<Harness start={'/outfits?anchor=' + c.items[0].id} />);
    await screen.findByText(/신발 등록이 필요해요/);
    assert.equal(
      screen.getByRole('button', { name: 'AI로 코디 추천받기' }).hasAttribute('disabled'),
      true,
    );
    assert.equal(calls, 4);
    assert.equal(document.querySelectorAll('.outfit-grid > .outfit-card').length, 0);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of [
      ['NEXT_PUBLIC_SUPABASE_URL', oldUrl],
      ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
  }
});

test('same-context empty AI outputs never reappear as unassessed candidates after a failed retry; exact dislike and excluded shoes stay out', async () => {
  const { presentationCase } = await import('./fixtures/comparison-presentation');
  const c = presentationCase('navy');
  c.items = withRasterPhotos(c.items);
  const oldFetch = globalThis.fetch,
    oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
    oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let unavailable = false,
    calls = 0;
  globalThis.fetch = mockComposeFetch(async (input, init) => {
    assert.equal(String(input), '/api/looks/compose');
    calls++;
    const body = JSON.parse(String(init?.body));
    if (unavailable) return Response.json({ error: 'offline' }, { status: 503 });
    return composeFixture(body, []);
  });
  try {
    {
      cleanup();
      unavailable = false;
      const base = {
        ...initialState(),
        loggedIn: true,
        onboarded: true,
        garments: c.items,
        records: [],
        likes: [],
        dislikedOutfits: [],
        evaluatedOutfits: [],
      };
      wardrobeRepository.save(base);
      render(<Harness start={'/outfits?anchor=' + c.items[0].id} />);
      const user = userEvent.setup({ document });
      await screen.findByRole('heading',{name:'오늘, 어떻게 입을까요?'});
      const before = calls;
      await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
      await screen.findByText('사진 근거가 충분한 조합을 찾지 못했어요.');
      assert.equal(calls, before + 1);
      assert.equal(document.querySelectorAll('.outfit-grid > .outfit-card').length, 0);
      unavailable = true;
      await user.click(screen.getByRole('button', { name: '다시 추천받기' }));
      await screen.findByText(/지금은 코디 분석을 이용하기 어려워요/);
      assert.equal(calls, before + 2);
      assert.equal(document.querySelectorAll('.outfit-grid > .outfit-card').length, 0);
      assert.equal(screen.queryByTestId('ai-outfit-card'), null);
    }
    cleanup();
    const state = {
      ...initialState(),
      loggedIn: true,
      onboarded: true,
      garments: c.items,
      records: [],
      likes: [],
      dislikedOutfits: [{ occasion: '일상·산책', itemIds: c.outfits[0].itemIds }],
      evaluatedOutfits: [],
    };
    wardrobeRepository.save(state);
    render(<Harness start={'/outfits?anchor=' + c.items[0].id} />);
    await screen.findByRole('heading',{name:'오늘, 어떻게 입을까요?'});
    assert.equal(document.querySelectorAll('.outfit-grid > .outfit-card').length,0);
    unavailable=false;
    const payloads: {items:Garment[]; dislikes:string[][]}[]=[];
    globalThis.fetch=mockComposeFetch(async(input,init)=>{
      assert.equal(String(input),'/api/looks/compose');
      const body=JSON.parse(String(init?.body));
      payloads.push(body);
      return composeFixture(body,[]);
    });
    const user=userEvent.setup({document});
    await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));
    await screen.findByText('사진 근거가 충분한 조합을 찾지 못했어요.');
    assert.deepEqual(payloads[0].dislikes,[c.outfits[0].itemIds]);
    cleanup();
    wardrobeRepository.save({
      ...state, dislikedOutfits: [],
      garments: c.items.map((g, i) => ({ ...g, excluded: i === 2 })),
    });
    render(<Harness start={'/outfits?anchor=' + c.items[0].id} />);
    await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));
    await screen.findByText('사진 근거가 충분한 조합을 찾지 못했어요.');
    assert.ok(!payloads[1].items.some(g=>g.id===c.items[2].id));
    assert.equal(document.querySelectorAll('.outfit-grid > .outfit-card').length,0);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of [
      ['NEXT_PUBLIC_SUPABASE_URL', oldUrl],
      ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
  }
});

test('actual recommendation entry omits unsupported specifics even in a mocked cached-shaped output, keeping colour reasons and order', async () => {
  const { presentationCase } = await import('./fixtures/comparison-presentation');
  const { AiOutfitEvaluator } = await import('../components/ai-outfits');
  const c = presentationCase('navy');
  c.items = withRasterPhotos(c.items);
  const oldFetch = globalThis.fetch,
    oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
    oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let calls = 0;
  globalThis.fetch = mockComposeFetch(async (input, init) => {
    assert.equal(String(input), '/api/looks/compose');
    calls++;
    const body = JSON.parse(String(init?.body));
    return composeFixture(body,[c.outfits[1]],{
          protocol: 'outfit-v4-compare',
          decision: 'recommend',
          selectionRank: 1,
          visual: 'ordinary',
          context: 'suitable',
          observations: [
            { id: 'base', itemId: c.items[0].id, aspect: 'color', fact: '상의에 흰 면이 보인다.' },
            {
              id: 'shoe',
              itemId: c.outfits[1].itemIds[2],
              aspect: 'color',
              fact: '신발에 밝은 부분이 보인다.',
            },
            {
              id: 'detail',
              itemId: c.outfits[1].itemIds[2],
              aspect: 'shape',
              fact: '설포에 연두색 스웨이드 포인트가 있다.',
            },
          ],
          reasons: [
            {
              aspect: 'color',
              observation: '상의와 신발의 밝은 부분을 연결해요.',
              itemIds: [c.items[0].id, c.outfits[1].itemIds[2]],
              evidenceIds: ['base', 'shoe'],
            },
            {
              aspect: 'overall',
              observation: '가죽 뒤꿈치 포인트가 상의를 이어 줘요.',
              itemIds: [c.items[0].id, c.outfits[1].itemIds[2]],
              evidenceIds: ['base', 'detail'],
            },
          ],
          contextReason: '나이키 상품의 세부 특징',
          limitations: ['합성 응답', '천연가죽이라고 가정'],
    });
  });
  try {
    render(<AiOutfitEvaluator items={c.items} anchor={c.items[0].id} occasion="일상·산책" />);
    const user = userEvent.setup({ document });
    assert.equal(calls, 0);
    await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
    const card = await screen.findByTestId('ai-outfit-card');
    assert.ok(card.textContent?.includes(c.items[3].name));
    assert.ok(card.textContent?.includes('상의와 신발의 밝은 부분을 연결해요.'));
    for (const word of ['가죽', '설포', '스웨이드', '뒤꿈치', '나이키'])
      assert.ok(!card.textContent?.includes(word));
    assert.equal(calls, 1);
    assert.equal(screen.queryByText('사진 근거와 출처'), null);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = oldFetch;
    for (const [name, value] of [
      ['NEXT_PUBLIC_SUPABASE_URL', oldUrl],
      ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', oldKey],
    ]) {
      if (value === undefined) delete process.env[name!];
      else process.env[name!] = value;
    }
  }
});

test('school BOTH POSSIBLE preserves evidence while exact saved activity reaches Claude before ranking, not a shoe verdict', async () => {
  const { presentationCase } = await import('./fixtures/comparison-presentation');
  const { AiOutfitEvaluator } = await import('../components/ai-outfits');
  const c = presentationCase('school'), [black, white] = c.outfits;
  c.items = withRasterPhotos(c.items);
  const oldFetch = globalThis.fetch;
  const envNames = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] as const;
  const savedEnv = envNames.map((name) => process.env[name]);
  envNames.forEach((name) => delete process.env[name]);
  const recorded = ['2026-12-11', '2026-12-12'].map((date) => ({
    id: `synthetic-saved-${date}`, date, itemIds: white.itemIds, status: 'recorded' as const, note: '',
  }));
  // All histories below are isolated fixtures, never persisted as the owner's activity.
  const cases = [
    { name: 'fresh', likes: [], records: [], first: black },
    { name: 'planned', likes: [], records: [{ ...recorded[0], status: 'planned' as const }], first: black },
    { name: 'like', likes: [white.id], records: [], first: white },
    { name: 'actual', likes: [black.id], records: recorded, first: white },
  ];
  try {
    for (const fixture of cases) {
      cleanup();
      let evaluations = 0, comparisons = 0;
      let occasion = '출근·등교';
      globalThis.fetch = mockComposeFetch(async (input, init) => {
        const body = JSON.parse(String(init?.body));
        assert.ok(!JSON.stringify(body).includes(c.referenceContext));

        assert.equal(String(input), '/api/looks/compose');
        evaluations++;
        const whiteSignal = body.activity.find((r:{ids:string[]})=>r.ids.includes(c.items[3].id));
        assert.equal(whiteSignal?.liked ?? false, fixture.name==='like');
        assert.equal(whiteSignal?.wornDays ?? 0, fixture.name==='actual'?2:0);
        assert.ok(!JSON.stringify(body.activity).includes('2026-12'));
        assert.ok(!JSON.stringify(body.activity).includes('synthetic-saved'));
        return composeFixture(body, whiteSignal?[white,black]:[black,white]);
      });
      const props = () => ({ items: c.items, anchor: c.items[0].id, occasion,
        likes: fixture.likes, records: fixture.records });
      const view = render(<AiOutfitEvaluator {...props()} />);
      const user = userEvent.setup({ document });
      assert.equal(evaluations + comparisons, 0);
      await user.click(screen.getByRole('button', { name: 'AI로 코디 추천받기' }));
      const [card] = await screen.findAllByTestId('ai-outfit-card');
      const shoe = fixture.first === white ? c.items[3] : c.items[2];
      assert.ok(card.textContent?.includes(shoe.name), fixture.name);
      assert.equal(screen.queryByRole('button',{name:'비교할 코디 선택'}),null);
      assert.equal(screen.queryByTestId('comparison-summary'),null);
      assert.equal(evaluations, 1);
      assert.equal(comparisons, 0);
      // An occasion change invalidates the old comparison and makes no automatic request.
      occasion = '약속·데이트';
      view.rerender(<AiOutfitEvaluator {...props()} />);
      await waitFor(() => assert.equal(screen.queryByTestId('comparison-summary'), null));
      assert.equal(evaluations, 1);
      assert.equal(comparisons, 0);
      view.unmount();
      render(<AiOutfitEvaluator {...props()} />);
      assert.equal(screen.queryByTestId('comparison-summary'), null);
      assert.equal(evaluations + comparisons, 1);
    }
  } finally {
    globalThis.fetch = oldFetch;
    envNames.forEach((name, i) => {
      if (savedEnv[i] === undefined) delete process.env[name];
      else process.env[name] = savedEnv[i];
    });
  }
});

test('actual recommendation UI keeps optional layer grouping with comparison removed and no extra request', async () => {
  const {layerCloset}=await import('./fixtures/layer-closet');
  const {AiOutfitEvaluator}=await import('../components/ai-outfits');
  const items=withRasterPhotos(layerCloset()),previous=globalThis.fetch;let requests=0;
  globalThis.fetch = mockComposeFetch(async (input, init) => {
    assert.equal(String(input),'/api/looks/compose');requests++;
    const body = JSON.parse(String(init?.body));
    const core = ['layer-top-0','layer-bottom','layer-shoe-0'];
    const outfit = (ids:string[]): Outfit=>({id:'outfit:'+ids.join(':'),itemIds:ids,occasion:body.occasion,title:'합성 조합'});
    return composeFixture(body,[outfit(core),outfit([...core,'layer-outer-0'])]);
  });
  try{
    render(<AiOutfitEvaluator items={items} occasion="일상·산책"/>);
    const user=userEvent.setup({document});assert.equal(requests,0);
    await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));
    await screen.findAllByTestId('ai-outfit-card');
    const [base, layered] = screen.getAllByTestId('ai-outfit-card');
    assert.equal(base.querySelectorAll('.piece-3').length,0);
    assert.equal(layered.querySelectorAll('.piece-3').length,1);
    assert.equal(screen.queryByRole('button',{name:'비교할 코디 선택'}),null);
    assert.equal(screen.queryByRole('dialog'),null);
    assert.equal(requests,1);
    assert.equal(screen.getAllByTestId('ai-outfit-card').length,2);
  }finally{globalThis.fetch=previous;}
});


test('mood chooser sends multi-select and free text once; detail is default; next cycles cached outfits and changes invalidate without auto request',async()=>{
 const state={...initialState(),loggedIn:true,onboarded:true};wardrobeRepository.save(state);
 const native=globalThis.fetch;let calls=0;
 globalThis.fetch=mockComposeFetch(async(url,init)=>{
  assert.equal(String(url),'/api/looks/compose');calls++;
  const body=JSON.parse(String(init?.body));assert.deepEqual([...body.moods].sort(),['가벼움','깔끔함'].sort());assert.equal(body.moodNote,'정장은 싫고 깔끔한데 포인트는 조금');
  return composeFixture(body,generateOutfits(stored().garments,body.occasion).slice(0,3));
 });
 try{
  const user=userEvent.setup({document});render(<Harness start="/outfits"/>);
  await screen.findByRole('heading',{name:'어떤 느낌으로 입고 싶으세요?'});
  assert.equal(screen.queryByRole('button',{name:'출근·등교'}),null);
  await user.click(screen.getByRole('button',{name:'깔끔함'}));await user.click(screen.getByRole('button',{name:'가벼움'}));
  await user.click(screen.getByText('원하는 분위기 직접 작성하기'));await user.type(screen.getByLabelText('원하는 분위기 직접 작성'),'정장은 싫고 깔끔한데 포인트는 조금');assert.equal(calls,0);
  await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));await screen.findByTestId('ai-outfit-card');
  assert.equal(screen.getAllByTestId('ai-outfit-card').length,1);assert.equal(screen.queryByRole('link',{name:'코디 자세히 보기'}),null);
  assert.ok(screen.getByRole('button',{name:'컬렉션에 저장'}));assert.ok(screen.getByRole('button',{name:'오늘 입을래요'}));
  const first=screen.getByTestId('ai-outfit-card').getAttribute('data-item-ids');
  await user.click(screen.getByRole('button',{name:'다음 코디'}));assert.notEqual(screen.getByTestId('ai-outfit-card').getAttribute('data-item-ids'),first);
  assert.equal(document.activeElement?.textContent,'다음 코디');
  await user.click(screen.getByRole('button',{name:'다음 코디'}));await user.click(screen.getByRole('button',{name:'다음 코디'}));assert.equal(screen.getByTestId('ai-outfit-card').getAttribute('data-item-ids'),first);assert.equal(calls,1);
  await user.click(screen.getByRole('button',{name:'시크함'}));await waitFor(()=>assert.equal(screen.queryByTestId('ai-outfit-card'),null));assert.equal(calls,1);
 }finally{globalThis.fetch=native;}
});


test('15-minute weather refresh retains current outfit/index and no automatic AI request; manual request uses fresh weather',async()=>{
 const state={...initialState(),loggedIn:true,onboarded:true};wardrobeRepository.save(state);
 const originalFetch=globalThis.fetch,interval=window.setInterval,hidden=Object.getOwnPropertyDescriptor(document,'hidden');let refresh:(()=>void)|undefined,calls=0,weatherCalls=0,temperature=3,unavailable=false;
 Object.defineProperty(document,'hidden',{value:false,configurable:true});
 window.setInterval=((fn:TimerHandler,ms?:number,...args:unknown[])=>{if(ms===15*60_000){refresh=fn as ()=>void;return 98765;}return Reflect.apply(interval,window,[fn,ms,...args]);}) as typeof window.setInterval;
 globalThis.fetch=mockComposeFetch(async(url,init)=>{
  if(String(url).startsWith('/api/weather')){weatherCalls++;return unavailable?new Response(null,{status:503}):Response.json({temperature,condition:'흐림'});}
  assert.equal(String(url),'/api/looks/compose');calls++;const body=JSON.parse(String(init?.body));assert.equal(body.weather.temperature,temperature);
  return composeFixture(body,generateOutfits(stored().garments,body.occasion).slice(0,3));
 });
 try{
  const user=userEvent.setup({document});render(<Harness start="/outfits"/>);
  await waitFor(()=>assert.ok(weatherCalls));await screen.findAllByText('3°');
  await user.click(screen.getByRole('button',{name:'AI로 코디 추천받기'}));await screen.findByTestId('ai-outfit-card');
  await user.click(screen.getByRole('button',{name:'다음 코디'}));const selected=screen.getByTestId('ai-outfit-card').getAttribute('data-item-ids');
  temperature=5;await act(async()=>refresh!());await screen.findAllByText('5°');
  assert.equal(screen.getByTestId('ai-outfit-card').getAttribute('data-item-ids'),selected);assert.equal(calls,1);
  unavailable=true;await act(async()=>refresh!());assert.equal(screen.getByTestId('ai-outfit-card').getAttribute('data-item-ids'),selected);assert.equal(calls,1);
  unavailable=false;await act(async()=>refresh!());await screen.findAllByText('5°');
  await user.click(screen.getByRole('button',{name:'다시 추천받기'}));await waitFor(()=>assert.equal(calls,2));await screen.findByTestId('ai-outfit-card');
 }finally{cleanup();window.setInterval=interval;globalThis.fetch=originalFetch;if(hidden)Object.defineProperty(document,'hidden',hidden);else Reflect.deleteProperty(document,'hidden');}
});

test('refreshed signed photo URLs retain completed analysis without a request, but changed photo content clears it',async()=>{
 const {AiOutfitEvaluator}=await import('../components/ai-outfits');const {outfitInputKey}=await import('../lib/outfit-recovery');
 let garments=sampleGarments().filter(g=>['t004','b001','s001'].includes(g.id)).map(g=>({...g,cloudImage:{id:'img-'+g.id,path:'owner/'+g.id+'.jpg',mime:'image/jpeg',size:1000},image:'https://example.supabase.co/storage/v1/object/sign/stylai-garments/owner/'+g.id+'.jpg?token=first'}));
 const raw=await composeFixture({occasion:'일상·산책',items:garments},generateOutfits(garments,'일상·산책')).json();
 const session={outfit:{snapshot:{key:outfitInputKey(garments,'일상·산책',undefined,2,[]),outfits:raw.outfits},occasion:'일상·산책',offset:2,coverage:'',seconds:1}};
 const old=globalThis.fetch;let requests=0;globalThis.fetch=async()=>{requests++;throw Error('UNEXPECTED_REQUEST');};
 try{
  const view=render(<AiOutfitEvaluator items={garments} occasion="일상·산책" analysisSession={session}/>);await screen.findByTestId('ai-outfit-card');
  garments=garments.map(g=>({...g,image:g.image.replace('token=first','token=second')}));view.rerender(<AiOutfitEvaluator items={garments} occasion="일상·산책" analysisSession={session}/>);
  assert.ok(screen.getByTestId('ai-outfit-card'));assert.equal(requests,0);
  garments=garments.map((g,i)=>i?g:{...g,image:'data:image/jpeg;base64,NEW_PHOTO'});view.rerender(<AiOutfitEvaluator items={garments} occasion="일상·산책" analysisSession={session}/>);
  await waitFor(()=>assert.equal(screen.queryByTestId('ai-outfit-card'),null));assert.equal(requests,0);
 }finally{globalThis.fetch=old;}
});
