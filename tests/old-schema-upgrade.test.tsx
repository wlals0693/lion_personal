import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {setupCloudPlatform} from './fixtures/cloud-sql-platform';
import {collectionKey} from '../lib/collections';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const files=['202612010001_wardrobe.sql','202612010002_save_wardrobe.sql','202612120003_outfit_dislikes.sql','202612120004_ai_request_allowance.sql','202612130005_collections.sql'];
const tables=['wardrobe_profiles','wardrobe_garments','wardrobe_images','wardrobe_analyses','wardrobe_outfits','wardrobe_outfit_items','wardrobe_feedback','wardrobe_wear_records','wardrobe_recommendation_runs'];
async function apply(db:PGlite,file:string){await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));}
// Local rehearsal guard, not a remote/schema-equivalence certification.
async function oldMarkers(db:PGlite){
 const ts=(await db.query<{name:string}>("select tablename name from pg_tables where schemaname='public' order by tablename")).rows.map(r=>r.name);
 assert.deepEqual(ts,[...tables].sort(),'STOP: unexpected base table markers');
 assert.equal((await db.query("select 1 from information_schema.columns where table_schema='public' and column_name in ('sync_revision','client_id','item_ids_snapshot')")).rows.length,0,'STOP: partial/new schema');
 assert.equal((await db.query("select 1 from pg_proc join pg_namespace n on n.oid=pronamespace where n.nspname='public' and proname like 'wardrobe_%' and proname<>'wardrobe_touch_updated_at'")).rows.length,0,'STOP: unexpected RPC');
 for(const name of tables){assert.equal((await db.query('select 1 from pg_class where oid=$1::regclass and relrowsecurity',[name])).rows.length,1);assert.equal((await db.query('select 1 from pg_policies where schemaname=$1 and tablename=$2',['public',name])).rows.length,4);}
}
test('old 001 populated upgrade: exact SQL 002–005 retains A/B baseline, RLS, revision/rollback and allowance',async()=>{
 const db=new PGlite();try{
 await setupCloudPlatform(db,A,B);await apply(db,files[0]);
 for(const u of [A,B]){await db.query("insert into wardrobe_profiles(user_id,nickname) values($1,'synthetic')",[u]);
 for(const [id,cat] of [['top','상의'],['pants','하의'],['shoe','신발']])await db.query('insert into wardrobe_garments(user_id,id,name,category) values($1,$2,$2,$3)',[u,id,cat]);
 await db.query("insert into wardrobe_images(user_id,id,garment_id,storage_path,mime_type,byte_size) values($1,$2,'top',$3,'image/jpeg',10)",[u,u,`${u}/top/synthetic.jpg`]);
 await db.query("insert into wardrobe_analyses(user_id,garment_id,image_id,model,prompt_version,result) values($1,'top',$1,'mock','fixture','{}')",[u]);
 await db.query("insert into wardrobe_outfits(user_id,id,combination_key,occasion) values($1,'old','old','출근·등교')",[u]);
 await db.query("insert into wardrobe_outfit_items values($1,'old','top',1,0)",[u]);
 await db.query("insert into wardrobe_feedback(user_id,outfit_id,rating) values($1,'old','like')",[u]);
 await db.query("insert into wardrobe_wear_records(user_id,id,outfit_id,wear_date,status,note) values($1,'wear','old','2026-12-13','recorded','retain')",[u]);
 await db.query("insert into wardrobe_recommendation_runs(user_id,status) values($1,'completed')",[u]);}
 const snapshot=async()=>{const out:unknown[]=[];for(const t of tables)out.push((await db.query(`select to_jsonb(t)-'sync_revision'-'client_id'-'item_ids_snapshot' row from ${t} t order by to_jsonb(t)::text`)).rows);return out;};
 const baseline=await snapshot();await oldMarkers(db);
 await db.exec('create table unexpected_marker(id int)');await assert.rejects(oldMarkers(db),/STOP/);await db.exec('drop table unexpected_marker');
 for(const f of files.slice(1))await apply(db,f);
 assert.deepEqual(await snapshot(),baseline);
 const auth=async(u:string)=>db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${u}',false)`);
 await auth(A);for(const t of tables){const rows=(await db.query<{user_id:string}>(`select user_id from ${t}`)).rows;assert.ok(rows.length);assert.ok(rows.every(r=>r.user_id===A));}
 await assert.rejects(db.query("insert into wardrobe_garments(user_id,id,name,category) values($1,'evil','evil','상의')",[B]),/row-level security/);
 const row={key:collectionKey({occasion:'출근·등교',itemIds:['top','pants','shoe']}),title:'synthetic',occasion:'출근·등교',itemIds:['top','pants','shoe'],createdAt:'2026-12-14',unassessed:true};
 const save=(rev:number,rows:unknown)=>db.query<{r:number}>('select wardrobe_save_collections($1,$2,$3::jsonb) r',[A,rev,JSON.stringify(rows)]);
 const load=()=>db.query<{v:{revision:number;rows:unknown[]}}>('select wardrobe_load_collections($1) v',[A]);
 assert.equal((await save(0,[row])).rows[0].r,1);await auth(A);assert.equal((await load()).rows[0].v.rows.length,1);assert.equal((await save(0,[row])).rows[0].r,1);
 await assert.rejects(save(0,[]),/COLLECTION_CONFLICT/);
 await assert.rejects(save(1,[{...row,title:'would change'}, {...row,key:'invalid'}]),/COLLECTION_INVALID|invalid input/);
 assert.deepEqual((await load()).rows[0].v,{revision:1,rows:[row]});
 await assert.rejects(db.exec('delete from wardrobe_collections'),/permission denied/);
 const bad={profile:{nickname:'must rollback',styles:[],colors:[]},garments:[{id:'top',name:'bad',category:'invalid'}],outfits:[],records:[],likedOutfitIds:[],dislikedOutfits:[]};
 await assert.rejects(db.query('select wardrobe_save_feedback(0,$1::jsonb)',[JSON.stringify(bad)]));
 assert.equal((await db.query<{sync_revision:number}>('select sync_revision from wardrobe_profiles')).rows[0].sync_revision,0);
 await db.exec('reset role');assert.deepEqual(await snapshot(),baseline);
 await auth(B);assert.equal((await db.query('select * from wardrobe_collections')).rows.length,0);await assert.rejects(load(),/COLLECTION_OWNER/);
 await db.exec('reset role;set role anon');await assert.rejects(load(),/permission denied/);await assert.rejects(db.exec('select * from wardrobe_garments'),/permission denied/);
 await db.exec('reset role;set role service_role');const reserve=()=>db.query<{v:{allowed:boolean;reason:string}}>('select wardrobe_reserve_ai_request($1) v',[A]);assert.equal((await reserve()).rows[0].v.reason,'unavailable');
 await db.exec('reset role;update wardrobe_ai_policy set enabled=true,per_user_daily_cap=1,total_daily_cap=1;set role service_role');assert.equal((await reserve()).rows[0].v.allowed,true);assert.equal((await reserve()).rows[0].v.allowed,false);
 await db.exec('reset role');assert.deepEqual(await snapshot(),baseline);
 }finally{await db.close();}
});
