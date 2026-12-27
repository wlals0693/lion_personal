import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleGarments} from '../lib/seed';
import {outfitCandidates} from '../lib/outfit-evaluation';
import {outfitInputKey} from '../lib/outfit-recovery';
import {saveLastOutfit,readLastOutfit,restoreLastOutfit,saveLastOutfitIndex,clearLastOutfit} from '../lib/last-outfit';
const rows=new Map<string,string>();
Object.defineProperty(globalThis,'sessionStorage',{value:{getItem:(k:string)=>rows.get(k)||null,setItem:(k:string,v:string)=>rows.set(k,v),removeItem:(k:string)=>rows.delete(k)},configurable:true});
const items=sampleGarments().filter(g=>['t004','b001','s001','s002'].includes(g.id));
const evaluation={decision:'recommend' as const,visual:'ordinary' as const,context:'suitable' as const,reasons:[{aspect:'overall' as const,observation:'합성 관찰'}],contextReason:'합성 조건',limitations:['모의 결과']};
const outfits=outfitCandidates(items,'일상·산책','t004',0,36).map(o=>({...o,evaluation}));
const key=outfitInputKey(items,'일상·산책','t004',0,[]);
const entry={snapshot:{key,outfits},occasion:'일상·산책',anchor:'t004',offset:0,coverage:'',seconds:1,activeIndex:0};
test('last successful analysis restores without transport, with index and submitted mood; no image/key persisted',async()=>{
 rows.clear();assert.equal(await saveLastOutfit('A',entry,{moods:['깔끔함'],moodNote:'합성 메모'},()=>true),true);
 saveLastOutfitIndex('A',1);const packet=readLastOutfit('A');assert.ok(packet);
 const restored=await restoreLastOutfit(packet,key,items);assert.equal(restored?.activeIndex,1);assert.deepEqual(restored?.snapshot.outfits,outfits);
 const raw=[...rows.values()][0];assert.ok(!raw.includes(items[0].image));assert.ok(!raw.includes('snapshot'));assert.equal(readLastOutfit('B'),null);
 assert.equal(await restoreLastOutfit(packet,key+'changed',items),null);
 assert.equal(await restoreLastOutfit(packet,key,items.filter(g=>g.id!=='b001')),null);
 assert.equal(await restoreLastOutfit(packet,key,items.map(g=>({...g,excluded:true}))),null);
 assert.equal(await saveLastOutfit('A',entry,{moods:[],moodNote:''},()=>false),false);
 assert.equal(readLastOutfit('A')?.entry.activeIndex,1);
 clearLastOutfit('A');assert.equal(readLastOutfit('A'),null);
});
test('malformed cache and held or unowned outfits fail closed',async()=>{
 rows.clear();rows.set('stylai:last-outfit:v1:A','{');assert.equal(readLastOutfit('A'),null);
 await saveLastOutfit('A',entry,{moods:[],moodNote:''},()=>true);const p=readLastOutfit('A')!;
 p.entry.outfits[0].evaluation!.decision='hold';assert.equal(await restoreLastOutfit(p,key,items),null);
});
test('wardrobe identity survives serialized property/order and date formatting but not changed photo or attributes',()=>{
 const equivalent=[...items].reverse().map(g=>Object.fromEntries(Object.entries({...g,createdAt:'different'}).reverse())) as unknown as typeof items;
 assert.equal(outfitInputKey(equivalent,'일상·산책','t004',0,[]),key);
 assert.notEqual(outfitInputKey(items.map(g=>({...g,color:'화이트'})),'일상·산책','t004',0,[]),key);
});
