import test from 'node:test';
import assert from 'node:assert/strict';
import {renewCloudPhotoUrls} from '../lib/cloud-wardrobe';
import type {Garment} from '../lib/types';
import type {SupabaseClient} from '@supabase/supabase-js';

test('photo renewal signs only current-owner paths, deduplicates and ignores unexpected results',async()=>{
  let calls=0;
  const client={storage:{from:(bucket:string)=>{assert.equal(bucket,'stylai-garments');return {createSignedUrls:async(paths:string[],ttl:number)=>{
    calls++;assert.deepEqual(paths,['owner/a']);assert.equal(ttl,3600);
    return {error:null,data:[{path:'owner/a',signedUrl:'https://synthetic.invalid/fresh'},{path:'other/a',signedUrl:'https://synthetic.invalid/wrong'}]};
  }}}}} as unknown as SupabaseClient;
  const garments=[{cloudImage:{path:'owner/a'}},{cloudImage:{path:'owner/a'}},{cloudImage:{path:'other/a'}},{}] as Garment[];
  const urls=await renewCloudPhotoUrls('owner',garments,client);
  assert.deepEqual([...urls],[['owner/a','https://synthetic.invalid/fresh']]);
  assert.equal((await renewCloudPhotoUrls('empty',garments,client)).size,0);
  assert.equal(calls,1);
});
