import {contextChoiceKey} from '../lib/context-choice.ts';
// Invoked by the existing isolated production harness --accounts. All accounts/images synthetic.
import { expect } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { sparseCloset } from '../tests/fixtures/sparse-closet.ts';
import { emptyCloudState } from '../lib/cloud-wardrobe.ts';
import { cloudSnapshot } from '../lib/cloud-mapping.ts';
const A = '11111111-1111-4111-8111-111111111111',
  B = '22222222-2222-4222-8222-222222222222';
const host = 'https://reviewer-canary.invalid',
  sessionKey = 'sb-reviewer-canary-auth-token';
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
function user(id) {
  return {
    id,
    aud: 'authenticated',
    role: 'authenticated',
    email: id === A ? 'a@fixture.test' : 'b@fixture.test',
    created_at: '2026-12-12T00:00:00Z',
    app_metadata: {},
    user_metadata: {},
  };
}
function session(id) {
  return {
    access_token: id === A ? 'ACCOUNT_A_SYNTHETIC' : 'ACCOUNT_B_SYNTHETIC',
    refresh_token: 'SYNTHETIC_UNUSED_REFRESH',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: user(id),
  };
}
export async function runCloudAccounts({ browser, base, canary, stage, results, manualOnly=false, width=390 }) {
  const diagrams = await sparseCloset(),
    pictures = new Map(),
    accounts = new Map();
  for (const [owner, label] of [
    [A, 'A'],
    [B, 'B'],
  ]) {
    const garments = [];
    for (let i = 0; i < 4; i++) {
      const source = diagrams[Math.min(i, 2)],
        id = `${label}_garment_${i}`,
        cloudPath = `${owner}/${id}/synthetic.png`;
      const fill = (
        label === 'A'
          ? ['#ada0c5', '#c6b89d', '#773e47', '#eee9dd']
          : ['#84bcac', '#5b7394', '#273f62', '#c79b64']
      )[i];
      let png = await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="180"><rect width="160" height="180" fill="#efede7"/><rect x="25" y="35" width="110" height="115" fill="${fill}"/><text x="80" y="170" text-anchor="middle" font-size="12">SYNTHETIC ${label}-${i}</text></svg>`,
        ),
      )
        .png()
        .toBuffer();
      if(owner===A&&i===0){
        const raw=Buffer.alloc(1200*1200*3);let n=12345;
        for(let j=0;j<raw.length;j++){n=(Math.imul(n,1664525)+1013904223)>>>0;raw[j]=n>>>24;}
        png=await sharp(raw,{raw:{width:1200,height:1200,channels:3}}).png().toBuffer();
        expect(png.length).toBeGreaterThan(3*1024*1024);
      }
      pictures.set(cloudPath, png);
      garments.push({
        ...source,
        id,
        name: `${label} 전용 ${['셔츠', '팬츠', '로퍼', '대안 신발'][i]}`,
        image: 'data:image/png;base64,' + png.toString('base64'),
        cloudImage: {
          id: `${label}_image_${i}`,
          path: cloudPath,
          mime: 'image/png',
          size: png.length,
        },
      });
    }
    const combo = (shoe) => [garments[0].id, garments[1].id, garments[shoe].id];
    const liked = 'outfit:' + combo(3).join(':');
    const state = {
      ...emptyCloudState(),
      onboarded: true,
      garments,
      profile: { nickname: `${label}계정`, styles: ['클래식'], colors: [], region: `${label}지역` },
      likes: [liked],
      records: [0, 1].map((n) => ({
        id: `${label}_saved_wear_${n}`,
        itemIds: combo(label === 'A' ? 2 : 3),
        date: new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', {
          timeZone: 'Asia/Seoul',
        }),
        status: 'recorded',
        note: `${label} 전용 착용 기록`,
      })),
    };
    accounts.set(owner, { state, snapshot: cloudSnapshot(state), revision: 1, saves: 0 });
  }
  const offline = {
    ...emptyCloudState(),
    loggedIn: false,
    onboarded: true,
    garments: [
      {
        ...accounts.get(A).state.garments[0],
        id: 'OFFLINE_ONLY',
        name: '오프라인 합성 셔츠',
        image: diagrams[0].image,
        cloudImage: undefined,
      },
    ],
    records: [],
    likes: [],
  };
  let truncateHydration = true;
  const context = await browser.newContext({
      viewport: { width, height: 844 },
      timezoneId: 'Asia/Seoul',
    }),
    page = await context.newPage();
  const stats = {
    authMocks: 0,
    dbReads: 0,
    dbSaves: 0,
    signedMocks: 0,
    uploads: 0,
    aiFixtures: 0,
    externalBlocked: 0,
    crossOwnerRequests: 0,
    pageErrors: 0,
  };
  let rejectEvaluationOnce = true;
  let holdSaveA = null,
    holdLoadA = null,
    holdLoadB = null;
  let monitoring = null; // browser mutation observer catches foreign account names/images in visible DOM.
  page.on('pageerror', () => stats.pageErrors++);
  await page.addInitScript((offline) => {
    if (!localStorage.getItem('ai-wardrobe-prototype:v1'))
      localStorage.setItem('ai-wardrobe-prototype:v1', JSON.stringify(offline));
  }, offline);
  let failCollection=false,holdCollectionLoadA=null,holdCollectionSaveA=null;
  await context.addInitScript(({key})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([{occasion:'일상·산책',fixedIds:['A_garment_0','A_garment_1'],fromId:'A_garment_3',toId:'A_garment_2',category:'신발'}]));},{key:contextChoiceKey(A)});
  const routeHandler=async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname;
    if (url.origin === host) {
      const token = req.headers().authorization;
      const owner =
        token === 'Bearer ACCOUNT_A_SYNTHETIC'
          ? A
          : token === 'Bearer ACCOUNT_B_SYNTHETIC'
            ? B
            : null;
      const json = (data, status = 200) => route.fulfill({ json: data, status, headers: Array.isArray(data) ? {'content-range': `0-${Math.max(0,data.length-1)}/${data.length}`,'access-control-expose-headers':'content-range'} : {} });
      if (p === '/auth/v1/token') {
        stats.authMocks++;
        const id = req.postDataJSON().email === 'a@fixture.test' ? A : B;
        return json(session(id));
      }
      if (p === '/auth/v1/user')
        return owner ? json(user(owner)) : json({ message: 'synthetic invalid' }, 401);
      if (p === '/auth/v1/logout') return json({});
      if (p.startsWith('/rest/v1/')) {
        if (!owner) return json({}, 401);
        const account = accounts.get(owner),
          table = p.split('/').pop();
        if(table==='wardrobe_load_collections'||table==='wardrobe_save_collections'){
          const body=req.postDataJSON();
          expect(body.p_user_id).toBe(owner);
          account.collections ||= {rows:[],revision:0};
          if(table==='wardrobe_load_collections'){
            const snapshot=structuredClone(account.collections);
            if(owner===A&&holdCollectionLoadA){holdCollectionLoadA.started.resolve();await holdCollectionLoadA.release.promise;}
            return json(snapshot);
          }
          stats.collectionSaves=(stats.collectionSaves||0)+1;
          if(failCollection){failCollection=false;return json({message:'mock unavailable'},503);}
          if(JSON.stringify(body.p_rows)!==JSON.stringify(account.collections.rows)){
            if(body.p_expected_revision!==account.collections.revision)return json({message:'COLLECTION_CONFLICT'},409);
            expect(body.p_rows.every(r=>r.itemIds.every(id=>id.startsWith(owner===A?'A_':'B_')))).toBe(true);
            account.collections={rows:body.p_rows,revision:account.collections.revision+1};
          }
          const revision=account.collections.revision;
          if(owner===A&&holdCollectionSaveA){holdCollectionSaveA.started.resolve();await holdCollectionSaveA.release.promise;}
          return json(revision);
        }
        if (table === 'wardrobe_save_feedback') {
          const body = req.postDataJSON();
          if (body.p_data.garments.some((g) => !g.id.startsWith(owner === A ? 'A_' : 'B_'))) {
            stats.crossOwnerRequests++;
            return json({}, 403);
          }
          expect(body.p_expected_revision).toBe(account.revision);
          account.snapshot = body.p_data;
          account.revision++;
          account.saves++;
          stats.dbSaves++;
          if (owner === A && holdSaveA) {
            holdSaveA.started.resolve();
            await holdSaveA.release.promise;
          }
          return json(account.revision);
        }
        stats.dbReads++;
        if (url.searchParams.get('user_id') !== 'eq.' + owner) {
          stats.crossOwnerRequests++;
          return json({}, 403);
        }
        const s = account.snapshot;
        let rows = [];
        if (table === 'wardrobe_profiles')
          rows = { user_id: owner, ...s.profile, onboarded: true, sync_revision: account.revision };
        if (table === 'wardrobe_garments')
          rows = s.garments.map((g) => ({
            ...g,
            user_id: owner,
            created_at: g.createdAt,
            material_guess: g.materialGuess,
            uncertain_fields: g.uncertainFields,
          }));
        if (table === 'wardrobe_images')
          rows = s.garments.map((g) => ({
            user_id: owner,
            id: g.cloudImage.id,
            garment_id: g.id,
            storage_path: g.cloudImage.path,
            mime_type: g.cloudImage.mime,
            byte_size: g.cloudImage.size,
          }));
        if (table === 'wardrobe_outfits')
          rows = s.outfits.map((o) => ({ ...o, client_id: o.clientId, user_id: owner }));
        if (table === 'wardrobe_outfit_items')
          rows = s.outfits.flatMap((o) =>
            o.itemIds.map((id, position) => ({ user_id:owner, outfit_id: o.id, garment_id: id, position })),
          );
        if (table === 'wardrobe_feedback')
          rows = s.likedOutfitIds.map((id) => ({ user_id:owner, outfit_id: id, rating: 'like' }));
        if (table === 'wardrobe_wear_records')
          rows = s.records.map((r) => ({
            user_id:owner,
            id: r.id,
            outfit_id: r.outfitId,
            item_ids_snapshot: r.itemIds,
            wear_date: r.date,
            status: r.status,
            note: r.note,
          }));
        if (owner === B && table === 'wardrobe_garments' && holdLoadB) {
          holdLoadB.started.resolve();
          await holdLoadB.release.promise;
        }
        if (owner === A && table === 'wardrobe_garments' && holdLoadA) {
          holdLoadA.started.resolve();
          await holdLoadA.release.promise;
        }
        if (truncateHydration && table==='wardrobe_garments') return route.fulfill({json:rows.slice(0,1),headers:{'content-range':`0-0/${rows.length}`}});
        return json(rows);
      }
      if (
        (p.startsWith('/storage/v1/object/authenticated/') ||
          p.startsWith('/storage/v1/object/stylai-garments/')) &&
        req.method() === 'GET'
      ) {
        const key = decodeURIComponent(p.split('/stylai-garments/')[1] || '');
        if (!owner || !key.startsWith(owner + '/')) {
          stats.crossOwnerRequests++;
          return json({}, 403);
        }
        return route.fulfill({ body: pictures.get(key), contentType: 'image/png' });
      }
      if (p.startsWith('/storage/v1/object/sign/') && req.method() === 'POST') {
        const paths = req.postDataJSON().paths;
        if (!owner || paths.some((key) => !key.startsWith(owner + '/'))) {
          stats.crossOwnerRequests++;
          return json({}, 403);
        }
        stats.signedMocks++;
        return json(
          paths.map((key) => ({
            path: key,
            signedURL: '/object/sign/stylai-garments/' + key + '?token=SYNTHETIC',
          })),
        );
      }
      if (p.startsWith('/storage/v1/object/sign/') && req.method() === 'GET') {
        const key = decodeURIComponent(p.split('/stylai-garments/')[1] || '');
        const png = pictures.get(key);
        return png ? route.fulfill({ body: png, contentType: 'image/png' }) : json({}, 404);
      }
      stats.uploads++;
      return json({}, 403);
    }
    if (url.origin !== base) {
      stats.externalBlocked++;
      return route.abort();
    }
    if (p === '/api/looks/compose') {
      stats.aiFixtures++;
      const body=req.postDataJSON();
      if(rejectEvaluationOnce){rejectEvaluationOnce=false;return route.fulfill({status:502,json:{code:'COMPOSE_INVALID',error:'모의 검증 거절'}});}
      expect(Buffer.byteLength(req.postData())).toBeLessThan(4_400_000);
      for(const item of body.items){expect(item.image).toMatch(/^data:image\/jpeg;base64,/);const bytes=Buffer.from(item.image.split(',')[1],'base64'),m=await sharp(bytes).metadata();expect(m.format).toBe('jpeg');expect(Math.max(m.width,m.height)).toBeLessThanOrEqual(448);}
      expect(body.activity.some(row=>row.wornDays>0)).toBe(true);
      const worn=body.activity.filter(row=>row.wornDays>0).sort((a,b)=>b.wornDays-a.wornDays)[0];
      const top=body.items.find(g=>g.category==='상의'),bottom=body.items.find(g=>g.category==='하의'),shoe=body.items.find(g=>g.category==='신발'&&worn.ids.includes(g.id))||body.items.find(g=>g.category==='신발');
      const itemIds=[top.id,bottom.id,shoe.id];
      return route.fulfill({json:{outfits:[{id:'outfit:'+itemIds.join(':'),title:'코디 1',itemIds,occasion:body.occasion,evaluation:{decision:'recommend',selectionRank:1,visual:'ordinary',context:'suitable',reasons:[{aspect:'overall',observation:'계정 격리 검증용 고정 모의 응답'}],contextReason:'모의 분위기',limitations:['실제 모델 결과 아님']}}],summary:'모의 결과',overlapIds:[]}});
    }
    if (p.startsWith('/api/'))
      return route.fulfill({
        status: 503,
        json: { error: 'AI blocked in account-isolation test' },
      });
    if (p.startsWith('/clothes/'))
      return route.fulfill({ contentType: 'image/png', body: pictures.values().next().value });
    return route.continue();
  };
  await context.route('**/*',routeHandler);
  async function assertOwner(label) {
    await expect(page.getByRole('status').filter({ hasText: '서버 저장 완료' })).toBeVisible();
    await expect(page.getByText(`${label}계정님의 옷장`, { exact: true })).toBeVisible();
    await expect(
      page.getByText(`${label === 'A' ? 'B' : 'A'}계정님의 옷장`, { exact: true }),
    ).toHaveCount(0);
  }
  async function switchTo(id) {
    await page.evaluate(
      ({ session, key }) => {
        localStorage.setItem(key, JSON.stringify(session));
        const c = new BroadcastChannel(key);
        c.postMessage({ event: 'SIGNED_IN', session });
        setTimeout(() => c.close(), 50);
      },
      { session: session(id), key: sessionKey },
    );
  }
  async function startWatch(forbidden) {
    await page.evaluate(
      ({ forbidden }) => {
        window.__foreignLeaks = [];
        window.__ownerObserver?.disconnect();
        const check = () => {
          const text = document.body.innerText,
            images = [...document.images].map((i) => i.getAttribute('src') || '').join(' ');
          if (
            text.includes(forbidden + ' 전용') ||
            text.includes(forbidden + '계정님의') ||
            images.includes(
              '/' +
                (forbidden === 'A'
                  ? '11111111-1111-4111-8111-111111111111'
                  : '22222222-2222-4222-8222-222222222222') +
                '/',
            )
          )
            window.__foreignLeaks.push('foreign-data');
        };
        window.__ownerObserver = new MutationObserver(check);
        window.__ownerObserver.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
      },
      { forbidden },
    );
  }
  async function stopWatch() {
    expect(
      await page.evaluate(() => {
        window.__ownerObserver?.disconnect();
        return window.__foreignLeaks;
      }),
    ).toEqual([]);
  }
  async function saveProfile(name) {
    await page.getByLabel('닉네임', { exact: true }).fill(name);
    await page.getByRole('button', { name: '설정 저장', exact: true }).click();
  }
  async function evaluateOwned(label, shoe) {
    await page.goto(base + '/outfits');
    if(label==='B')await expect(page.getByText(/이 계정의 이 브라우저에만 맥락 선택/)).toHaveCount(0);
    await page.getByRole('button', { name: 'AI로 코디 추천받기', exact: true }).click();
    await expect(page.getByTestId('ai-outfit-card')).toContainText(`${label} 전용 ${shoe}`);
  }
  async function chooseCollectionItems(){
    await page.getByRole('button',{name:'코디 만들기',exact:true}).click();
    const builder=page.getByLabel('코디 만들기',{exact:true});
    for(const category of ['상의','하의','신발']){
      const section=builder.locator('details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+category+'$')})});
      if(!await section.evaluate(el=>el.open))await section.locator('summary').click();
      await section.getByRole('button').first().click();
    }
    return builder.getByRole('button',{name:'선택한 코디 저장',exact:true});
  }
  try {
    await page.goto(base + '/login');
    await page.getByLabel('이메일', { exact: true }).fill('a@fixture.test');
    await page.getByLabel('비밀번호', { exact: true }).fill('synthetic-only-password');
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await expect(page.getByText('서버 옷장 전체를 확인하지 못했어요. 덮어쓰지 않고 다시 불러와야 해요.',{exact:true})).toBeVisible();
    expect(stats.dbSaves).toBe(0);expect(stats.uploads).toBe(0);
    truncateHydration=false;
    await page.getByRole('button',{name:'서버 다시 불러오기',exact:true}).click();
    await expect(page.getByRole('link', { name: '마이페이지', exact: true })).toBeVisible();
    await page.goto(base + '/profile');
    await assertOwner('A');
    if(manualOnly){
      await page.goto(base+'/collections');
      await expect(page.getByText('컬렉션 서버 확인 완료',{exact:true})).toHaveCount(0);
      const save=await chooseCollectionItems();
      const before=stats.collectionSaves||0;
      failCollection=true;
      await save.evaluate(el=>{el.click();el.click();});
      await expect(page.getByRole('button',{name:'남은 변경 다시 저장'})).toBeVisible();
      await expect(page.getByTestId('saved-collection')).toHaveCount(0);
      expect(stats.collectionSaves).toBe(before+1);
      await page.getByRole('button',{name:'남은 변경 다시 저장'}).click();
      await expect(page.getByTestId('saved-collection')).toHaveCount(1);
      await expect(page.getByRole('dialog',{name:'코디 만들기'})).toBeHidden();
      expect(stats.collectionSaves).toBe(before+2);
      await page.reload();
      await expect(page.getByTestId('saved-collection')).toHaveCount(1);
      expect(stats.collectionSaves).toBe(before+2);
      const saved=page.getByTestId('saved-collection');
      const oldName=await saved.getByRole('heading').innerText();
      await saved.getByRole('button',{name:/이름 편집/}).click();
      await page.getByLabel('컬렉션 이름',{exact:true}).fill('계정 이름 변경 검증');
      failCollection=true;
      await saved.getByRole('button',{name:'저장',exact:true}).click();
      await expect(page.getByRole('button',{name:'남은 변경 다시 저장'})).toBeVisible();
      await expect(saved.getByRole('heading')).toHaveText(oldName);
      expect(stats.collectionSaves).toBe(before+3);
      await page.getByRole('button',{name:'남은 변경 다시 저장'}).click();
      await expect(saved.getByRole('heading')).toHaveText('계정 이름 변경 검증');
      await page.reload();
      await expect(page.getByTestId('saved-collection').getByRole('heading')).toHaveText('계정 이름 변경 검증');
      expect(stats.collectionSaves).toBe(before+4);
      expect(stats.aiFixtures).toBe(0);
      expect(stats.uploads).toBe(0);
      console.log('PASS '+width+'px: mocked account collection save, double click guard, failed write stays unsaved, manual retry and reload');
      return;
    }
    await page.goto(base+'/outfits');
    await page.getByRole('button',{name:'AI로 코디 추천받기',exact:true}).click();
    await expect(page.getByText('모의 검증 거절',{exact:true})).toBeVisible();
    await expect(page.getByTestId('ai-outfit-card')).toHaveCount(0);
    await expect(page.getByText(/평가 전 코디 후보 ·/)).toHaveCount(0);
    const afterFailure=stats.aiFixtures;await page.waitForTimeout(200);expect(stats.aiFixtures).toBe(afterFailure);
    await page.getByRole('button',{name:'다시 시도',exact:true}).click();
    await expect(page.getByTestId('ai-outfit-card')).toContainText('A 전용 로퍼');expect(stats.aiFixtures).toBe(afterFailure+1);
    await expect(page.getByText(/이 계정의 이 브라우저에만 맥락 선택 1개/)).toHaveCount(0);
    await page.screenshot({path:path.join(results,'outfit-cloud-recovered-390.png'),fullPage:true});
    await expect(page.getByText(/실제로 입은 기록.*AI 추천 순서보다/)).toHaveCount(0);
    await page.getByRole('button', { name: '코디 좋아요', exact: true }).click();
    await expect.poll(() => accounts.get(A).snapshot.likedOutfitIds.length).toBe(2);
    await page.goto(base+'/collections');
    await (await chooseCollectionItems()).click();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);

    await page.goto(base + '/profile');
    await assertOwner('A');
    holdSaveA = { started: deferred(), release: deferred() };
    await saveProfile('A계정');
    await holdSaveA.started.promise;
    holdLoadB = { started: deferred(), release: deferred() };
    await switchTo(B);
    await holdLoadB.started.promise;
    await expect(page.getByText('A계정님의 옷장', { exact: true })).toHaveCount(0);
    await expect(page.locator('img[alt^="A 전용"]')).toHaveCount(0);
    await startWatch('A');
    holdLoadB.release.resolve();
    holdLoadB = null;
    await assertOwner('B');
    await saveProfile('B계정');
    holdSaveA.release.resolve();
    holdSaveA = null;
    // Before batch19 this remains stuck: shared running flag prevented B flush, A finally never restarted it.
    await expect
      .poll(() => accounts.get(B).saves, {
        timeout: 3500,
        message: 'B pending save must resume after old A save completes',
      })
      .toBe(1);
    await assertOwner('B');
    await stopWatch();
    await page.goto(base+'/collections');
    await expect(page.getByTestId('saved-collection')).toHaveCount(0);
    await (await chooseCollectionItems()).click();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await evaluateOwned('B', '대안 신발');
    await expect(page.getByText(/AI 추천 순서보다 앞에/)).toHaveCount(0);
    await page.goto(base + '/profile');
    await assertOwner('B');
    await page.screenshot({
      path: path.join(results, 'cloud-accounts-B-mobile.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: '로그아웃', exact: true }).click();
    await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible();
    await page.getByLabel('이메일', { exact: true }).fill('a@fixture.test');
    await page.getByLabel('비밀번호', { exact: true }).fill('synthetic-only-password');
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await expect(page.getByRole('link', { name: '마이페이지', exact: true })).toBeVisible();
    await page.goto(base + '/profile');
    await expect(page.getByText('A계정님의 옷장', { exact: true })).toBeVisible();
    // A's write response was abandoned during the switch: retain recovery, never guess it committed.
    await expect(
      page.getByText('미완료 변경을 복구용으로 보관했어요. 서버 옷장 다시 불러오기를 선택한 뒤 수정해주세요.', {
        exact: true,
      }),
    ).toBeVisible();
    const beforeRecoverySave=stats.dbSaves;
    await saveProfile('차단 확인');
    await expect(page.getByRole('status').filter({hasText:'서버 옷장을 불러온 뒤 수정해주세요.'})).toBeVisible();
    expect(stats.dbSaves).toBe(beforeRecoverySave);
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '서버 버전 불러오기', exact: true }).click();
    await assertOwner('A');
    holdLoadA = { started: deferred(), release: deferred() };
    await page.reload({ waitUntil: 'domcontentloaded' });
    await holdLoadA.started.promise;
    await switchTo(B);
    await assertOwner('B');
    await startWatch('A');
    holdLoadA.release.resolve();
    holdLoadA = null;
    await page.waitForTimeout(300);
    await stopWatch();
    await assertOwner('B');
    expect(stats.crossOwnerRequests).toBe(0);
    await switchTo(A);
    await assertOwner('A');
    await page.reload();
    await assertOwner('A');
    await page.goto(base+'/collections');
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await expect(page.getByTestId('saved-collection').locator('img[alt^="A 전용"]')).toHaveCount(3);
    await expect(page.getByTestId('saved-collection').locator('img[alt^="B 전용"]')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    // BATCH39 server storage, not v1 browser restore; failure stays visibly saved until ACK.
    const countBefore=stats.collectionSaves;
    failCollection=true;
    await page.getByRole('button',{name:'컬렉션 해제',exact:true}).click();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await expect(page.getByRole('button',{name:'남은 변경 다시 저장',exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button',{name:'남은 변경 다시 저장',exact:true})).toBeVisible();
    expect(stats.collectionSaves).toBe(countBefore+1); // No automatic retry on reload.
    await page.getByRole('button',{name:'남은 변경 다시 저장',exact:true}).click();
    await expect(page.getByTestId('saved-collection')).toHaveCount(0);
    expect(stats.collectionSaves).toBe(countBefore+2);
    await (await chooseCollectionItems()).click();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await page.evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('stylai-collection'))localStorage.removeItem(key);});
    await page.reload();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1); // Confirmed remote fixture after all collection browser caches removed.
    await page.screenshot({path:path.join(results,'batch39-cloud-collection-mobile.png'),fullPage:true});
    // Explicit same-account legacy import: no generic-local or other-account migration.
    const legacyIds=['A_garment_0','A_garment_1','A_garment_3'];
    const legacy={key:JSON.stringify(['일상·산책',[...legacyIds].sort()]),title:'A 이전 브라우저 조합',itemIds:legacyIds,occasion:'일상·산책',createdAt:'2026-12-13',unassessed:false};
    const legacyRaw=JSON.stringify({version:1,rows:[legacy]});
    await page.evaluate(({key,raw})=>{localStorage.setItem(key,raw);localStorage.setItem('stylai-collections:v1:local','DO_NOT_IMPORT_SYNTHETIC_LOCAL');window.dispatchEvent(new Event('storage'));},{key:'stylai-collections:v1:'+encodeURIComponent('account:'+A),raw:legacyRaw});
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await page.getByText('이 계정의 이전 브라우저 컬렉션 보기',{exact:true}).click();
    await page.getByRole('button',{name:'이 계정의 브라우저 조합 1개 가져오기',exact:true}).click();
    await expect(page.getByTestId('saved-collection')).toHaveCount(2);
    const imported=page.getByTestId('saved-collection').filter({has:page.getByRole('heading',{name:'A 이전 브라우저 조합',exact:true})});
    await expect(imported).not.toContainText('미평가');
    expect(accounts.get(A).collections.rows.find(row=>row.key===legacy.key).unassessed).toBe(true);
    expect(await page.evaluate(key=>localStorage.getItem(key),'stylai-collections:v1:'+encodeURIComponent('account:'+A))).toBe(legacyRaw);
    expect(await page.evaluate(()=>localStorage.getItem('stylai-collections:v1:local'))).toBe('DO_NOT_IMPORT_SYNTHETIC_LOCAL');
    await imported.getByRole('button',{name:'컬렉션 해제',exact:true}).click();await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    // Collection-specific stale load, independent of the wardrobe load race.
    holdCollectionLoadA={started:deferred(),release:deferred()};
    await page.reload({waitUntil:'domcontentloaded'});await holdCollectionLoadA.started.promise;
    await switchTo(B);
    await expect(page.getByTestId('saved-collection').locator('img[alt^="B 전용"]')).toHaveCount(3);
    await startWatch('A');holdCollectionLoadA.release.resolve();holdCollectionLoadA=null;
    await page.waitForTimeout(150);await stopWatch();
    await switchTo(A);
    await expect(page.getByTestId('saved-collection').locator('img[alt^="A 전용"]')).toHaveCount(3);
    holdCollectionSaveA={started:deferred(),release:deferred()};
    await page.getByRole('button',{name:'컬렉션 해제',exact:true}).click();await holdCollectionSaveA.started.promise;
    await switchTo(B);await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await startWatch('A');holdCollectionSaveA.release.resolve();holdCollectionSaveA=null;
    await page.waitForTimeout(150);await stopWatch();
    await switchTo(A);await expect(page.getByRole('button',{name:'남은 변경 다시 저장',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'남은 변경 다시 저장',exact:true}).click();await expect(page.getByTestId('saved-collection')).toHaveCount(0);
    await (await chooseCollectionItems()).click();await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    // A truly separate browser context (no browser wardrobe/collection cache), mocked same account.
    const fresh=await browser.newContext({viewport:{width:1280,height:900},timezoneId:'Asia/Seoul'});
    try{
      await fresh.route('**/*',routeHandler);
      await fresh.addInitScript(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:sessionKey,value:session(A)});
      const newPage=await fresh.newPage();await newPage.goto(base+'/collections');
      await expect(newPage.getByTestId('saved-collection')).toHaveCount(1);
      await expect(newPage.getByTestId('saved-collection').locator('img[alt^="A 전용"]')).toHaveCount(3);
      await expect(newPage.getByTestId('saved-collection').locator('img[alt^="B 전용"]')).toHaveCount(0);
      await newPage.screenshot({path:path.join(results,'batch39-cloud-collection-desktop.png'),fullPage:true});
    }finally{await fresh.close();}
    await page.goto(base + '/records');
    await expect(page.getByText('A 전용 착용 기록', { exact: true })).toBeVisible();
    await expect(page.getByText('B 전용 착용 기록', { exact: true })).toHaveCount(0);
    const offlineSaved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('ai-wardrobe-prototype:v1')),
    );
    expect(offlineSaved).toEqual(offline);
    const caches = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('stylai-cloud-cache', 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject();
      });
      const rows = await new Promise((resolve) => {
        const r = db.transaction('accounts').objectStore('accounts').getAll();
        r.onsuccess = () => resolve(r.result);
      });
      db.close();
      return rows.map((r) => ({
        names: r.state.garments.map((g) => g.id),
        likes: r.state.likes,
        records: r.state.records.map((r) => r.id),
      }));
    });
    expect(caches.length).toBe(3); // A, B, and the explicit A recovery backup
    for (const cache of caches) {
      const label = cache.names[0][0];
      expect(cache.names.every((n) => n.startsWith(label + '_'))).toBe(true);
      expect(cache.records.every((n) => n.startsWith(label + '_'))).toBe(true);
      expect(cache.likes.every((n) => n.includes(label + '_garment_'))).toBe(true);
    }
    const serverEvents = (await readFile(canary, 'utf8'))
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x));
    expect(serverEvents.filter((e) => e.event === 'external-fetch-blocked')).toHaveLength(0);
    expect(stats.externalBlocked).toBe(0);
    expect(stats.uploads).toBe(0);
    expect(stats.crossOwnerRequests).toBe(0);
    expect(stats.pageErrors).toBe(0);
    await page.screenshot({
      path: path.join(results, 'cloud-accounts-mobile.png'),
      fullPage: true,
    });
    await writeFile(
      path.join(results, 'batch39-cloud-accounts.json'),
      JSON.stringify(
        {
          mode: 'isolated production app; real Supabase browser SDK; Auth/DB/storage/AI fixture responses intercepted; no live service',
          stage: path.relative(process.cwd(), stage),
          productionBuild: 'PASS',
          ...stats,
          oldSaveQueueResumed: true,
          delayedOldLoadIgnored: true,
          accountCacheSeparated: true,
          offlineStateUnchanged: true,
          collectionCloudRestoreInFreshContext:true,
          collectionFailureManualRetryOnly:true,
          collectionLateLoadAndSaveFenced:true,
          actualModelCalls: 0,
          contextualChoiceNamespaceIsolated:true,
          largeCloudPngNormalizedBeforeEvaluate:true,
          invalidModelRemainsUnassessedUntilSingleExplicitRetry:true,
        },
        null,
        2,
      ),
    );
    console.log(
      'PASS: synthetic A/B account switch, pending save, delayed load, signout/relogin/reload, isolated likes/wear/ranking; no live services',
    );
  } finally {
    holdCollectionLoadA?.release.resolve();
    holdCollectionSaveA?.release.resolve();
    holdSaveA?.release.resolve();
    holdLoadA?.release.resolve();
    holdLoadB?.release.resolve();
    await context.close();
  }
}
