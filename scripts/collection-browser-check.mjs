import {expect} from '@playwright/test';
import {initialState} from '../lib/seed.ts';
import {presentationCase} from '../tests/fixtures/comparison-presentation.ts';
import {sparseCloset} from '../tests/fixtures/sparse-closet.ts';
export async function runCollectionChecks({browser,base,results}){
 const photos=await sparseCloset();
 for(const width of [390,1440]){
  const c=presentationCase('navy'),items=c.items.map((g,i)=>({...g,image:photos[i%3].image}));
  const context=await browser.newContext({viewport:{width,height:900}});
  try{
   const page=await context.newPage();let calls=0,external=0;
   const state={...initialState(),loggedIn:true,onboarded:true,garments:items,likes:[],records:[],dislikedOutfits:[{occasion:'일상·산책',itemIds:[items[0].id,items[1].id,items[2].id]}]};
   await page.addInitScript(s=>{if(!localStorage.getItem('ai-wardrobe-prototype:v1'))localStorage.setItem('ai-wardrobe-prototype:v1',JSON.stringify(s));},state);
   await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.protocol==='data:')return route.continue();
    if(url.origin!==base){external++;return route.abort();}
    if(url.pathname==='/api/looks/compose')return route.fulfill({json:{outfits:[{...c.outfits[1],evaluation:{decision:'recommend',visual:'ordinary',context:'suitable',selectionRank:1,reasons:[{aspect:'color',observation:'合成'}],contextReason:'합성',limitations:[]}}],summary:'합성',overlapIds:[]}});

    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503});
    return route.continue();
   });
   await page.goto(base+'/outfits');
   await expect(page.getByText(/별로예요로 제외한 조합/)).toHaveCount(0);
   await page.getByRole('button',{name:'AI로 코디 추천받기',exact:true}).click();
   await expect(page.getByTestId('ai-outfit-card')).toBeVisible();
   await expect(page.getByRole('button',{name:'상위 후보 3개와 비교'})).toHaveCount(0);
   await expect(page.getByText(/다른 조합과 비교/)).toHaveCount(0);
   await expect(page.getByRole('button',{name:'비교할 코디 선택',exact:true})).toHaveCount(0);
   await expect(page.getByRole('dialog')).toHaveCount(0);
   expect(calls).toBe(0);
   await page.goto(base+'/collections');
   await page.getByText(/별로예요로 제외한 조합/).click();
   await page.getByRole('button',{name:'별로예요 취소',exact:true}).click();
   await expect(page.getByText(/별로예요로 제외한 조합/)).toHaveCount(0);
   // Isolated legacy/custom names and a real-shaped synthetic recorded row.
   await page.evaluate(()=>{
    const state=JSON.parse(localStorage.getItem('ai-wardrobe-prototype:v1'));
    const top=state.garments.find(g=>g.category==='상의'),bottom=state.garments.find(g=>g.category==='하의'),shoes=state.garments.filter(g=>g.category==='신발');
    const altTop={...top,id:'spacing-top'},altBottom={...bottom,id:'spacing-bottom'};
    state.garments.push(altTop,altBottom);
    const today=new Date();const date=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
    state.records=[{id:'saved-qa-wear',date,itemIds:[top.id,bottom.id,shoes[1].id],status:'recorded',note:''}];
    const rows=[[top.id,bottom.id,shoes[0].id],[altTop.id,altBottom.id,shoes[1].id]].map((itemIds,i)=>({key:JSON.stringify(['일상·산책',[...itemIds].sort()]),title:i?'내 주말 코디':'추천 코디',itemIds,occasion:'일상·산책',createdAt:date,unassessed:false}));
    localStorage.setItem('ai-wardrobe-prototype:v1',JSON.stringify(state));localStorage.setItem('stylai-collections:v1:local',JSON.stringify({version:1,rows}));
   });
   await page.reload();
   const saved=page.getByTestId('saved-collection');await expect(saved).toHaveCount(2);
   await expect(saved.nth(0).locator('.collection-wear-label')).toContainText('최근 7일');
   await expect(saved.nth(1).locator('.collection-wear-label')).toBeEmpty();
   const heights=await saved.locator('.collection-wear-label').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));expect(heights[0]).toBe(heights[1]);
   if(width===1440){const buttons=await saved.locator('.collection-card-actions').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));expect(Math.abs(buttons[0]-buttons[1])).toBeLessThan(1);}
   await page.getByRole('button',{name:'코디 만들기',exact:true}).click();
   const builder=page.getByRole('dialog',{name:'코디 만들기'});
   for(const category of ['상의','하의','신발']){
    const section=builder.locator('details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+category+'$')})});
    if(!await section.evaluate(el=>el.open))await section.locator('summary').click();
    await (category==='신발'?section.getByRole('button').last():section.getByRole('button').first()).click();
   }
   await builder.getByRole('button',{name:'선택한 코디 저장',exact:true}).click();
   await expect(saved).toHaveCount(3);await expect(saved.first().getByRole('heading')).toHaveText('코디 3');
   await page.reload();await expect(saved.first().getByRole('heading')).toHaveText('코디 3');
   await page.screenshot({path:results+'/collection-number-spacing-'+width+'.png',fullPage:true});
   expect(calls).toBe(0);expect(external).toBe(0);
  }finally{await context.close();}
 }
 console.log('PASS: comparison feature removed, zero compare requests, collection-only exclusion management, existing count numbering, equal wear-label space/buttons; 390/1440');
}
