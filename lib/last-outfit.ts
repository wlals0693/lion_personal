import type { AnalysisSession } from './analysis-session';
import type { Garment } from './types';
import { isOutfitEvaluation } from './outfit-evaluation';
import { ownedCollectionEligible } from './collections';
import { normalizedMood } from './outfit-moods';
type Entry = NonNullable<AnalysisSession['outfit']>;
type Packet = {version:1; digest:string; id:string; request:{moods:string[];moodNote:string}; entry:Omit<Entry,'snapshot'> & {outfits:Entry['snapshot']['outfits']}};
const storageKey=(owner:string|null)=>'stylai:last-outfit:v1:'+encodeURIComponent(owner||'local');
export function readLastOutfit(owner:string|null):Packet|null {
 try {
  const raw=sessionStorage.getItem(storageKey(owner));
  if(!raw||raw.length>250_000)return null;
  const p=JSON.parse(raw);
  if(p.version!==1||!/^([a-f0-9]{64})$/.test(p.digest)||typeof p.id!=='string'||!p.entry||!Array.isArray(p.entry.outfits)||p.entry.outfits.length<1||p.entry.outfits.length>4)return null;
  if(!p.request||!Array.isArray(p.request.moods)||typeof p.request.moodNote!=='string')return null;
  normalizedMood(p.request);
  const e=p.entry;
  if(typeof e.occasion!=='string'||(e.anchor!==undefined&&typeof e.anchor!=='string')||!Number.isInteger(e.offset)||e.offset<0||!Number.isInteger(e.activeIndex)||e.activeIndex<0||e.activeIndex>3||typeof e.coverage!=='string'||e.coverage.length>1000||!Number.isFinite(e.seconds)||e.seconds<0)return null;
  if(e.outfits.some((o:Entry['snapshot']['outfits'][number])=>!o||typeof o.id!=='string'||typeof o.title!=='string'||o.occasion!==e.occasion||!Array.isArray(o.itemIds)||!o.evaluation||!isOutfitEvaluation(o.evaluation)))return null;
  return p;
 }catch{return null;}
}
async function digest(key:string){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
export async function saveLastOutfit(owner:string|null,entry:Entry,request:Packet['request'],isCurrent:()=>boolean){
 try{
  const hash=await digest(entry.snapshot.key);
  if(!isCurrent())return false;
  const {snapshot,...rest}=entry;
  const packet:Packet={version:1,id:crypto.randomUUID(),digest:hash,request,entry:{...rest,activeIndex:entry.activeIndex||0,outfits:snapshot.outfits}};
  const raw=JSON.stringify(packet);if(raw.length>250_000)return false;
  sessionStorage.setItem(storageKey(owner),raw);return true;
 }catch{return false;}
}
export async function restoreLastOutfit(packet:Packet,key:string,items:Garment[]):Promise<Entry|null>{
 try{
  if(await digest(key)!==packet.digest)return null;
  if(packet.entry.outfits.some(o=>!ownedCollectionEligible(o,items)||(packet.entry.anchor&&!o.itemIds.includes(packet.entry.anchor))))return null;
  const {outfits,...rest}=packet.entry;return {...rest,snapshot:{key,outfits}};
 }catch{return null;}
}
export function saveLastOutfitIndex(owner:string|null,index:number){try{const p=readLastOutfit(owner);if(p){p.entry.activeIndex=index;sessionStorage.setItem(storageKey(owner),JSON.stringify(p));}}catch{}}
export function clearLastOutfit(owner:string|null){try{sessionStorage.removeItem(storageKey(owner));}catch{}}
