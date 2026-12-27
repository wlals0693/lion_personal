import path from 'node:path';
import {expect} from '@playwright/test';
import {initialState} from '../lib/seed.ts';
import {recoverComposition, validateComposition, composeByteLimit} from '../lib/compose-looks.ts';
import {sparseCloset} from '../tests/fixtures/sparse-closet.ts';
import {purchaseCaptureFixtures} from '../tests/fixtures/purchase-captures.ts';

export async function runCompose({browser,base,results}) {
 const originals=await sparseCloset(), photo=(await purchaseCaptureFixtures())['single-option-capture'];
 const comparisonKnits=[{...originals[0],id:'knit-a',name:'보유 니트 A',type:'hoodie',sleeve:'long'},{...originals[0],id:'knit-b',name:'보유 니트 B',type:'knit_sweater',sleeve:'long'}];
 const garments=[...originals,...comparisonKnits,...Array.from({length:21},(_,i)=>({...originals[1],id:'pants-'+i}))];
 for(const width of [390,1440]) for(const purchase of [false,true]) for(const retry of [false,true]){
  const context=await browser.newContext({viewport:{width,height:900}});
  try {
   const page=await context.newPage();
   await page.clock.install();
   let temperature=3;
   let calls=0, drafts=0, external=0;
   await page.addInitScript(s=>{if(!localStorage.getItem('ai-wardrobe-prototype:v1'))localStorage.setItem('ai-wardrobe-prototype:v1',JSON.stringify(s));},{...initialState(),loggedIn:true,onboarded:true,garments,records:[],likes:[]});
   await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url());
    if(u.protocol==='data:')return route.continue();
    if(u.origin!==base){external++;return route.abort();}
    if(u.pathname==='/api/weather')return route.fulfill({json:{temperature,condition:'눈'}});
    if(u.pathname==='/api/garments/analyze'){
     drafts++;return route.fulfill({json:{type:'knit_sweater',sleeve:'long',name:'합성 니트',color:'베이지',style:'캐주얼',pattern:'무지',neckline:'라운드',materialGuess:'확인 필요',uncertainFields:[],inferenceMs:0}});
    }
    if(u.pathname==='/api/looks/compose'){
     calls++;
     if(retry && calls===1)return route.fulfill({status:503,json:{error:'합성 중단'}});
     const input=req.postDataJSON();
     if(!purchase){expect(input.weather).toEqual({region:'서울',temperature:3,condition:'눈'});expect([...input.moods].sort()).toEqual(['가벼움','깔끔함'].sort());expect(input.moodNote).toBe('꾸민 느낌은 적게, 깔끔하고 포인트 조금');}
     expect(req.postDataBuffer().length).toBeLessThan(composeByteLimit);
     expect(input.items).toHaveLength(20);
     expect(input.items.every(g=>g.image.startsWith('data:image/jpeg;base64,'))).toBe(true);
     expect(input.candidates).toBeUndefined();
     expect(input.outfits).toBeUndefined();
     const top=input.productId||originals[0].id, shoe=originals[2].id;
     const bottoms=input.items.filter(g=>g.category==='하의').slice(-4).reverse();
     const value={summary:'보낸 옷의 색 배치를 비교했어요.',overlaps:[],looks:bottoms.map(g=>({ids:[top,g.id,shoe],reason:'상의와 하의의 색 대비를 골랐어요.',benefit:'상의 쪽에 시선이 모여요.',principle:'fit-emphasis',facts:[{id:top,aspect:'color',text:'상의에 밝은 색 면이 보여요.'},{id:g.id,aspect:'color',text:'하의에 어두운 색 면이 보여요.'}]}))};
     const overlapFacts=input.productId ? comparisonKnits.filter(g=>input.items.some(row=>row.id===g.id)).map(g=>({id:g.id,similarity:'두 옷 모두 앞면에 밝은 면이 보여요.',difference:'구매 예정 옷은 후드가 있고 내 옷은 둥근 목선이에요.'})) : [];
     value.overlaps=overlapFacts;
     // Emulate Claude returning one nearby piece even though a second exact photo is in the admitted inputs.
     const duplicate=input.items.find(g=>g.id==='knit-b');
     if(input.productId && duplicate){
      expect(overlapFacts).toHaveLength(2);
      duplicate.image=input.items.find(g=>g.id===input.productId).image;
      value.overlaps=overlapFacts.filter(fact=>fact.id!=='knit-b');
     }
     const {result}=recoverComposition(value,input);
     expect(result.outfits[0].itemIds).toContain(bottoms[0].id);
     expect(()=>validateComposition({...value,looks:[{...value.looks[0],ids:[top,'unowned',shoe]}]},input)).toThrow();
     expect(()=>validateComposition({...value,looks:[{...value.looks[0],principle:'invented'}]},input)).toThrow();
     expect(()=>validateComposition({...value,looks:[value.looks[0],value.looks[0]]},input)).toThrow();
     return route.fulfill({json:result});
    }

    if(u.pathname.startsWith('/api/'))return route.fulfill({status:503});
    return route.continue();
   });
   if(purchase&&!retry){
    await page.setViewportSize({width:width,height:900});
    await page.goto(base+'/');
    const prompt=page.locator('.home-outfit-prompt');
    await expect(prompt.getByRole('heading',{name:'어떤 옷을 입을지 고민중이신가요?'})).toBeVisible();
    await expect(prompt.getByRole('link',{name:'오늘의 코디 보기'})).toHaveAttribute('href','/outfits');
    await expect(prompt.locator('img')).toHaveCount(0);
    await expect(page.locator('.account-weather:visible')).toContainText('Open-Meteo');
    await expect(page.locator('.account-weather:visible')).toContainText('3°');
    await expect(page.getByRole('main')).not.toContainText('날씨 예시');
    for(const removed of ['YOUR WARDROBE STYLIST','내 옷을 위한, 새로운 시선.','서버 저장 완료','브라우저 옷 가져오기','A GOOD DAY STARTS','오늘도 나답게','있는 옷으로 발견하는 새로운 하루','A FRESH LOOK','내 옷에서 시작하는 오늘의 스타일','MY WARDROBE STORY','TODAY’S EDIT']){
     await expect(page.locator('body')).not.toContainText(removed);
    }
    await expect(page.getByRole('heading',{name:'최근 옷장에 들어온 옷'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'최근 착용 기록'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:path.join(results,'home-clean-'+(width)+'.png')});
    await page.getByRole('link',{name:'오늘의 코디 보기'}).click();
    await expect(page).toHaveURL(base+'/outfits');
    await expect(page.locator('.topbar')).toHaveCount(0);
    await page.goto(base+'/');
    await expect(page.getByRole('link',{name:'＋ 옷 등록하기',exact:true})).toHaveCount(0);
    await page.goto(base+'/');
    await page.getByRole('link',{name:'마이페이지'}).click();
    await expect(page).toHaveURL(base+'/profile');
    await page.setViewportSize({width,height:900});
    await page.goto(base+'/wardrobe/new');
    await expect(page.getByLabel('의류 사진 선택')).toBeAttached();
    await expect(page.locator('.sample-picker')).toHaveCount(0);
    await expect(page.getByText('사진이 없다면 예시로 체험해보세요')).toHaveCount(0);
    await page.goto(base+'/wardrobe');
    const garment=page.locator('.garment-card .garment-image').first();
    await expect(garment).toBeVisible();
    await expect(page.getByText('MY WARDROBE',{exact:true})).toHaveCount(0);
    await expect(page.locator('.page-footer')).toHaveCount(0);
    await page.locator('.garment-card').first().click();
    const add=page.getByRole('link',{name:'다른 옷 등록하기'});
    const all=page.getByRole('link',{name:'전체 옷장 보기'});
    await expect(add).toHaveAttribute('href','/wardrobe/new');
    await expect(all).toHaveAttribute('href','/wardrobe');
    expect((await add.boundingBox()).height).toBe((await all.boundingBox()).height);
    expect((await add.boundingBox()).width).toBe((await all.boundingBox()).width);
    const detailPhoto=await page.locator('.garment-detail > .garment-image').boundingBox();
    const actions=await page.locator('.garment-detail-actions').boundingBox();
    expect(detailPhoto.y - (actions.y + actions.height)).toBeGreaterThanOrEqual(14);
    await page.screenshot({path:path.join(results,'annotation-garment-'+width+'.png')});
    await expect(all).toHaveCSS('border-top-width',await add.evaluate(el=>getComputedStyle(el).borderTopWidth));
    await page.goto(base+'/collections');
    await expect(page.getByRole('heading',{name:'오늘 컬렉션에서 고르기'})).toBeHidden();
    await expect(page.getByRole('heading',{name:/저장한 컬렉션/})).toBeVisible();
    await page.getByRole('button',{name:'코디 만들기',exact:true}).click();
    const builder=page.getByLabel('코디 만들기',{exact:true});
    for(const category of ['상의','하의','신발']){
     const section=builder.locator('details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+category+'$')})});
     if(!await section.evaluate(el=>el.open)) await section.locator('summary').click();
     await section.getByRole('button').first().click();
    }
    const save=page.getByRole('button',{name:'선택한 코디 저장',exact:true});
    await page.evaluate(()=>{
     const original=Storage.prototype.setItem;
     Storage.prototype.setItem=function(key,value){
      if(key.startsWith('stylai-collections:v1:')){Storage.prototype.setItem=original;throw Error('synthetic storage failure');}
      return original.call(this,key,value);
     };
    });
    await save.click();
    await expect(builder.getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('saved-collection')).toHaveCount(0);
    await save.evaluate(el=>{el.click();el.click();});
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await expect(builder).toBeHidden();
    await page.screenshot({path:path.join(results,'annotation-collection-'+width+'.png')});
    await page.reload();
    await expect(page.getByTestId('saved-collection')).toHaveCount(1);
    await page.getByTestId('saved-collection').getByRole('button',{name:/이름 편집/}).click();
    await page.getByLabel('컬렉션 이름',{exact:true}).fill('내 주말 코디');
    await page.getByTestId('saved-collection').getByRole('button',{name:'저장',exact:true}).click();
    await expect(page.getByTestId('saved-collection').getByRole('heading',{name:'내 주말 코디'})).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('saved-collection').getByRole('heading',{name:'내 주말 코디'})).toBeVisible();
    await expect(page.getByTestId('saved-collection')).not.toContainText('미평가');
    const view=page.getByTestId('saved-collection').getByRole('link',{name:'코디 구성 보기'});
    const remove=page.getByTestId('saved-collection').getByRole('button',{name:'컬렉션 해제'});
    expect((await view.boundingBox()).height).toBe((await remove.boundingBox()).height);
    expect(await page.evaluate(()=>{
      const state=JSON.parse(localStorage.getItem('ai-wardrobe-prototype:v1'));
      return [state.likes.length,state.records.length];
    })).toEqual([0,0]);
    expect(calls+drafts).toBe(0);

    await page.goto(base+'/wardrobe');
    await expect(garment).toBeVisible();
    await expect(garment).toHaveCSS('background-color','rgb(243, 243, 243)');
    await expect(page.locator('body')).toHaveCSS('background-color','rgb(255, 255, 255)');
    await expect(page.locator('.garment-card').first()).toBeVisible();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(()=>document.activeElement?.matches(':focus-visible'))).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:path.join(results,'annotation-wardrobe-'+width+'.png')});
   }
   await page.goto(base+(purchase?'/purchase':'/outfits'));
   if(!purchase)await expect(page.getByRole('button',{name:'다른 코디 보기',exact:true})).toHaveCount(0);
   if(purchase){await expect(page.getByRole('button',{name:'직접 확인하며 분석'})).toBeVisible();await expect(page.locator('.sample-picker')).toHaveCount(0);}
   if(purchase)await page.getByLabel('의류 사진 선택').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:photo});
   const analyze=page.getByRole('button',{name:purchase?'분석하기':'AI로 코디 추천받기',exact:true});
   await expect(analyze).toHaveCSS('background-color','rgb(36, 36, 36)');
   if(purchase&&!retry){
    await expect(analyze).toBeInViewport();
    await page.screenshot({path:path.join(results,'annotation-purchase-'+width+'.png')});
   }
   if(!purchase){await expect(page.getByRole('button',{name:'출근·등교',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'깔끔함',exact:true}).click();await page.getByRole('button',{name:'가벼움',exact:true}).click();await page.getByText('원하는 분위기 직접 작성하기',{exact:true}).click();await page.getByLabel('원하는 분위기 직접 작성',{exact:true}).fill('꾸민 느낌은 적게, 깔끔하고 포인트 조금');}
   expect(calls).toBe(0);expect(drafts).toBe(0);
   await page.getByRole('button',{name:purchase?'분석하기':'AI로 코디 추천받기',exact:true}).click();
   if(retry){
    await expect(page.getByText(/지금은 코디 분석을 이용하기 어려워요/)).toBeVisible();
    await expect(page.getByTestId(purchase?'purchase-candidate':'ai-outfit-card')).toHaveCount(0);
    if(!purchase)await expect(page.getByText(/평가 전 코디 후보 ·/)).toHaveCount(0);
    expect(calls).toBe(1);
    await page.getByRole('button',{name:purchase?'분석 다시 시도':'다시 시도',exact:true}).click();
   }
   const cards=page.getByTestId(purchase?'purchase-candidate':'ai-outfit-card');
   await expect(cards).toHaveCount(1);
   await expect(cards.first()).toContainText(purchase?'코디 1':'1순위');
   if(!purchase){await expect(page.getByRole('button',{name:'비교할 코디 선택',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'다음 코디',exact:true}).locator('svg.lucide-arrow-right')).toHaveCount(1);}
   await expect(cards.first()).toContainText('선정 이유');
   await expect(cards.first()).toContainText('이 코디의 장점');
   await expect(page.getByText('사진 근거와 출처',{exact:true})).toHaveCount(0);
   expect(await cards.first().locator('.outfit-explanation p').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
   if(!purchase&&!retry){
    const originalIds=[];
    for(let i=0;i<4;i++){originalIds.push(await cards.first().getAttribute('data-item-ids'));await expect(cards.first()).toContainText((i+1)+'순위');await page.getByRole('button',{name:'다음 코디',exact:true}).click();}
    expect(new Set(originalIds).size).toBe(4);expect(calls).toBe(1);
    await page.getByRole('button',{name:'다음 코디',exact:true}).click();
    await cards.first().getByRole('button',{name:'이 조합은 별로예요'}).click();
    const prompt=page.getByTestId('outfit-feedback');
    await expect(prompt).toBeVisible();
    await expect(prompt).toBeFocused();
    await expect(cards).toHaveCount(0);
    await expect(page.locator('.outfit-browser > [data-testid=outfit-feedback]')).toBeVisible();
    if(width===390){
     await prompt.getByRole('button',{name:/바꿀 옷: .*팬츠/}).click();
     await prompt.getByRole('button',{name:/대체 선택:/}).first().click();
     await expect(page.getByText('저장한 코디 취향 1개')).toBeHidden();
     await page.locator('summary').filter({hasText:/^분석 정보$/}).click();
     await expect(page.getByText(/저장한 코디 취향 1개/)).toBeVisible();
     await page.locator('summary').filter({hasText:/^분석 정보$/}).click();
    }else{
     await prompt.getByRole('button',{name:'건너뛰기'}).click();
     await expect(page.getByText(/저장한 코디 취향 1개/)).toHaveCount(0);
    }
    await expect(prompt).toHaveCount(0);
    await expect(cards.first()).toHaveAttribute('data-item-ids',originalIds[2]);
    const preserved=await cards.first().getAttribute('data-item-ids');
    temperature=5;await page.clock.fastForward(16*60_000);
    await expect(page.locator('.account-weather:visible')).toContainText('5°');
    await expect(cards).toHaveCount(1);await expect(cards.first()).toHaveAttribute('data-item-ids',preserved);
    expect(calls).toBe(1);
    await expect.poll(()=>page.evaluate(()=>!!sessionStorage.getItem('stylai:last-outfit:v1:local'))).toBe(true);
    await page.reload();
    await expect(cards).toHaveCount(1);await expect(cards.first()).toHaveAttribute('data-item-ids',preserved);
    await expect(page.getByRole('button',{name:'깔끔함',exact:true})).toHaveAttribute('aria-pressed','true');
    expect(calls).toBe(1);
   }
   if(purchase&&!retry){
    const previousLook=page.getByRole('button',{name:'이전 조합',exact:true}),nextLook=page.getByRole('button',{name:'다음 조합',exact:true});
    await expect(previousLook).toBeDisabled();
    for(let index=1;index<=4;index++){
      await expect(cards).toHaveCount(1);await expect(cards.first().getByRole('heading')).toHaveText('코디 '+index);
      await expect(page.getByLabel('조합 순서',{exact:true})).toHaveText(index+' / 4');
      if(index<4)await nextLook.click();
    }
    await expect(nextLook).toBeDisabled();expect(calls).toBe(1);
    for(let i=0;i<3;i++)await previousLook.click();
    const compare=page.getByLabel('구매 예정 옷과 내 옷 사진 비교');
    const first=compare.getByRole('figure').first();
    const second=compare.getByRole('figure').nth(1);
    const previous=compare.getByRole('button',{name:'이전 비교 옷'});
    const next=compare.getByRole('button',{name:'다음 비교 옷'});
    await expect(first.getByRole('img',{name:'합성 니트'})).toBeVisible();
    await expect(second.getByRole('img',{name:'보유 니트 B'})).toBeVisible();
    const paragraph=compare.getByTestId('purchase-pair-description');
    await expect(paragraph).toHaveCount(1);
    await expect(paragraph.locator('strong,b')).toHaveCount(0);
    await expect(paragraph).toContainText('같은 사진이라');
    await expect(paragraph).toContainText('뚜렷한 차이는 확인되지 않아요');
    await expect(page.getByRole('button',{name:'다른 옷 분석'})).toBeVisible();
    await expect(page.getByText(/비교 범위|사진 근거를 확인한 결과만|속성·규칙 검토 자세히/)).toHaveCount(0);
    expect((await first.boundingBox()).x).toBeLessThan((await second.boundingBox()).x);
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(second.getByRole('img',{name:'보유 니트 A'})).toBeVisible();
    await expect(next).toBeDisabled();
    await expect(paragraph).not.toContainText('같은 사진이라');
    await expect(paragraph).toContainText('두 옷 모두 앞면에 밝은 면');
    await expect(paragraph).toContainText('내 옷은 둥근 목선');
    await expect(paragraph).not.toContainText('뚜렷한 차이는 확인되지 않아요');
    await previous.click();
    await expect(paragraph).toContainText('같은 사진이라');
    await expect(second.getByRole('img',{name:'보유 니트 B'})).toBeVisible();
    await next.click();
    const firstLook=cards.first();
    await expect(firstLook.getByRole('img').first()).toHaveAttribute('alt','합성 니트');
    expect((await firstLook.getByText(/선정 이유/).boundingBox()).y).toBeGreaterThan((await firstLook.getByRole('img').first().boundingBox()).y);
   }
   if(!retry){
    const pathBefore=purchase?'/purchase':'/outfits';
    await page.getByRole('link',{name:purchase?'코디':'구매분석',exact:true}).filter({visible:true}).first().click();
    await expect(page).toHaveURL(base+(purchase?'/outfits':'/purchase'));
    await page.getByRole('link',{name:purchase?'구매분석':'코디',exact:true}).filter({visible:true}).first().click();
    await expect(page).toHaveURL(base+pathBefore);
    await expect(cards).toHaveCount(1);
    if(purchase)await expect(page.getByRole('img',{name:'보유 니트 A'})).toBeVisible();
   }
   if(!retry){const toast=page.getByRole('button',{name:'알림 닫기'});if(await toast.isVisible())await toast.click();await page.screenshot({path:path.join(results,'annotation-'+(purchase?'purchase-results':'outfits')+'-'+width+'.png'),fullPage:true});}
   expect(calls).toBe(retry?2:1);expect(drafts).toBe(purchase?1:0);expect(external).toBe(0);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  } finally {await context.close();}
 }
 console.log('PASS: purchase and outfits direct composition, 390px/1440px, 20 compressed photos, 4 cached results / one visible card, validated IDs and sources, explicit retry, no external calls');
}
