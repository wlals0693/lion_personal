import test from 'node:test';import assert from 'node:assert/strict';import {reviewPurchase} from '../lib/purchase-review';import type {Garment} from '../lib/types';
const g=(id:string,category:Garment['category'],color='베이지'):Garment=>({id,name:id,category,color,type:category==='상의'?'knit_sweater':category==='하의'?'trousers':category==='신발'?'sneakers':'jacket',style:'캐주얼',pattern:'무지',reviewed:true,image:'data:image/png;base64,AA==',source:'upload',excluded:false,createdAt:'2026-12-15'});
test('purchase preselection scans middle/tail before cap, registration order independent strong choice, exact displayed AI order and same base',()=>{
 const product=g('product','상의','블랙'),owned=[g('owned-knit','상의','블랙'),...Array.from({length:31},(_,i)=>g('pants-'+String(i).padStart(2,'0'),'하의',i===7?'화이트':'베이지')),g('shoe','신발','레드')];
 const r=reviewPurchase(owned,product),reverse=reviewPurchase([...owned].reverse(),product);assert.ok(r.outfits[0].outfit.itemIds.includes('pants-07'));assert.deepEqual(r.outfits[0].outfit.itemIds,reverse.outfits[0].outfit.itemIds);assert.ok(r.outfits[0].selectionReasons.some(v=>v.source?.id==='fit-emphasis'));
 const noSource=reviewPurchase(owned,product,[],[],{principles:[]});assert.ok(noSource.outfits.every(o=>!o.selectionReasons.some(r=>r.source)));
});
test('purchase unknown attributes neutral; soft diversity and all small alternatives remain; large outer closet bounded',()=>{
 const product=g('p','상의','블랙'),owned=[g('b1','하의','화이트'),g('b2','하의','화이트'),g('b3','하의','블랙'),g('s1','신발','레드'),g('s2','신발','레드')];const r=reviewPurchase(owned,product);assert.equal(r.outfits.length,6);assert.equal(new Set(r.outfits.map(o=>o.outfit.id)).size,6);assert.ok(r.outfits.slice(0,3).some(o=>o.outfit.itemIds.includes('b3')));
 const unknown=reviewPurchase(owned.map(g=>({...g,reviewed:false})),{...product,reviewed:false});assert.ok(unknown.outfits.every(o=>o.selectionReasons.length===0));assert.ok(unknown.outfits.every(o=>o.outfit.occasion==='구매 검토 (상황 미지정)'));
 const large=['상의','하의','신발','원피스'].flatMap(c=>Array.from({length:50},(_,i)=>g(c+i,c as Garment['category'],i%2?'화이트':'블랙')));large.push({...g('excluded','하의','블랙'),excluded:true});const outer=g('outer','아우터','화이트'),big=reviewPurchase(large,outer);assert.ok(big.generated<=1872);assert.equal(big.outfits.length,6);assert.ok(big.outfits.every(o=>o.outfit.itemIds.includes(outer.id)&&!o.outfit.itemIds.includes('excluded')));
});


test('purchase long-knit default excludes confirmed shorts before shortlist/payload without refilling; short sleeve and uncertain counterexamples',()=>{
 const p={...g('long-knit','상의'),sleeve:'long' as const},short={...g('short','하의'),type:'shorts' as const},long=g('long','하의'),shoe=g('shoe','신발');
 const r=reviewPurchase([short,long,shoe],p);assert.equal(r.outfits.length,1);assert.ok(r.outfits[0].outfit.itemIds.includes(long.id));assert.equal(r.defaultExcludedShorts,1);
 const empty=reviewPurchase([short,shoe],p);assert.equal(empty.outfits.length,0);
 for(const item of [{...p,sleeve:'short' as const},{...p,type:'t_shirt' as const},{...p,uncertainFields:['sleeve']},{...p,uncertainFields:['type']},{...p,reviewed:false}])assert.equal(reviewPurchase([short,shoe],item).outfits.length,1);
 for(const bottom of [{...short,type:'unknown' as const},{...short,uncertainFields:['type']},{...short,reviewed:false}])assert.equal(reviewPurchase([bottom,shoe],p).outfits.length,1);
 const unknownBottom={...g('unknown-bottom','하의','화이트'),type:'unknown' as const};assert.ok(reviewPurchase([unknownBottom,long,shoe],p).outfits[0].outfit.itemIds.includes(long.id));
 const many=[...Array.from({length:30},(_,i)=>({...short,id:'short'+i})),long,shoe];assert.equal(reviewPurchase(many,p).outfits.length,1);
});
