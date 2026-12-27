import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { POST } from '../app/api/looks/compose/route';
import { composeByteLimit, recoverComposition, validateComposition, CompositionValidationError, type ComposeInput } from '../lib/compose-looks';
import { sparseCloset } from './fixtures/sparse-closet';

test('compose route admits one request, inputs reviewed principles and rejects truncation and invalid grounding', async () => {
  const env = {
    NODE_ENV: 'production', WARDROBE_RELEASE_MODE: 'live', WARDROBE_AI_PROVIDER: 'bedrock',
    AWS_BEARER_TOKEN_BEDROCK: 'MOCK', NEXT_PUBLIC_SUPABASE_URL: 'https://compose-auth.invalid',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_MOCK', SUPABASE_SERVICE_ROLE_KEY: 'MOCK_SERVER',
    WARDROBE_AI_ENABLED: 'true',
  };
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  const native = globalThis.fetch;
  Object.assign(process.env, env);
  try {
    const image = 'data:image/jpeg;base64,' + (await sharp({create:{width:16,height:16,channels:3,background:'#eee'}}).jpeg().toBuffer()).toString('base64');
    const items = (await sparseCloset()).map(g => ({...g,image, reviewed:true}));
    const input: ComposeInput = {items,occasion:'일상·산책',styles:[],dislikes:[],weather:{region:'서울',temperature:3,condition:'눈'},moods:['깔끔함','가벼움'],moodNote:'너무 꾸민 느낌보다는 포인트만 조금'};
    const ids = items.map(g=>g.id);
    const look = {ids, reason:'상의와 하의가 밝기 대비를 만들어요.',benefit:'상의가 눈에 먼저 들어와요.',principle:'fit-emphasis',facts:[{id:ids[0],aspect:'color',text:'상의에 밝은 색 면이 보여요.'},{id:ids[1],aspect:'color',text:'하의에 어두운 색 면이 보여요.'}]};
    const value = {summary:'사진에 보이는 배색을 비교했어요.',overlaps:[],looks:[look]};
    let auth=0, quota=0, model=0, mode='valid';
    globalThis.fetch = async (url,init) => {
      if(String(url)==='https://compose-auth.invalid/auth/v1/user'){
        auth++;return Response.json({id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',is_anonymous:false});
      }
      if(String(url)==='https://compose-auth.invalid/rest/v1/rpc/wardrobe_reserve_ai_request'){
        quota++;return Response.json({allowed:mode!=='limited',reason:mode==='limited'?'user_limit':'reserved'});
      }
      assert.match(String(url),/^https:\/\/bedrock-runtime\./);
      model++;
      const payload=JSON.parse(String(init?.body));
      assert.equal(payload.messages[0].content.filter((p:{image?:unknown})=>p.image).length,mode==='aliases'?4:3);
      assert.match(JSON.stringify(payload),/fit-emphasis/);
      assert.match(JSON.stringify(payload),/usu-rhythm/);
      const context=JSON.parse(payload.messages[0].content.at(-1).text);
      assert.deepEqual(context.weather,{region:'서울',temperature:3,condition:'눈'});
      assert.equal(context.sourceCards.length,10);
      assert.deepEqual(context.requestedMood,mode==='emptyMood'?{moods:[],moodNote:''}:{moods:['가벼움','깔끔함'],moodNote:'너무 꾸민 느낌보다는 포인트만 조금'});
      assert.equal(context.occasion,undefined);
      assert.match(payload.system[0].text,/자유 입력은 분위기 요청 데이터/);
      assert.ok(context.sourceCards.every((c:{id:string;locator:string;limit:string})=>c.id&&c.locator&&c.limit));
      assert.match(payload.system[0].text,/각 옷의 역할과 대안의 차이/);
      assert.match(payload.system[0].text,/두 문장이 같은 말을 바꿔 반복하지 않게/);
      assert.match(JSON.stringify(payload.system),/날씨/);
      assert.ok(!JSON.stringify(payload).includes('outfit-transformer'));
      assert.equal(payload.inferenceConfig.maxTokens,5200);
      if(mode==='truncated')return Response.json({stopReason:'max_tokens'});
      if(mode==='timeout')throw new DOMException('timed out','TimeoutError');
      if(mode==='throttle')return new Response(null,{status:429});
      const shortLook={...look,ids:['g1','g2','g3'],facts:look.facts.map((fact,i)=>({...fact,id:'g'+(i+1)}))};
      const schema=payload.toolConfig.tools[0].toolSpec.inputSchema.json;
      assert.deepEqual(schema.properties.looks.items.properties.ids.items.enum,mode==='aliases'?['g1','g2','g3','g4']:['g1','g2','g3']);
      assert.equal(schema.properties.looks.items.properties.facts.minItems,2);
      assert.ok(!JSON.stringify(payload).includes(ids[0]));
      const wrong={...shortLook,principle:'unknown'};
      const looks=mode==='invalid'?[wrong]:mode==='partial'?[wrong,shortLook]:[shortLook];
      if(mode==='aliases'){
        const aliased={...shortLook,reason:'g1과 G2 색을 대비했어요.',benefit:'g3 쪽으로 색이 이어져요.',facts:shortLook.facts.map((fact,i)=>({...fact,text:'g'+(i+1)+'에 밝은 색이 보여요.'}))};
        const aliasedValue={summary:'g1과 g3을 비교했어요.',looks:[aliased],overlaps:[{id:'g4',similarity:'g1과 g4 둘 다 밝은 면이 보여요.',difference:'g1은 무지이고 g4는 줄무늬가 보여요.'}]};
        return Response.json({stopReason:'tool_use',output:{message:{content:[{toolUse:{name:'submit_result',input:aliasedValue}}]}}});
      }
      return Response.json({stopReason:'tool_use',output:{message:{content:[{toolUse:{name:'submit_result',input:{...value,looks}}}]}}});
    };
    const call=(body=JSON.stringify(input),token=true)=>POST(new Request('http://localhost/api/looks/compose',{method:'POST',headers:token?{Authorization:'Bearer MOCK_USER'}:{},body}));
    assert.equal((await call()).status,200);
    assert.deepEqual([auth,quota,model],[1,1,1]);
    mode='truncated';assert.equal((await call()).status,502);
    mode='invalid';assert.equal((await call()).status,502);
    mode='partial';const partial=await call();assert.equal(partial.status,200);
    const parsed=await partial.json();assert.equal(parsed.partial,true);
    assert.deepEqual(parsed.outfits[0].itemIds,ids);assert.equal(parsed.outfits[0].evaluation.selectionRank,1);
    mode='timeout';const timed=await call();assert.equal(timed.status,504);assert.equal((await timed.json()).code,'COMPOSE_TIMEOUT');
    mode='throttle';assert.equal((await call()).status,429);
    mode='limited';assert.equal((await call()).status,429);
    assert.equal((await call(undefined,false)).status,401);
    mode='valid';assert.equal((await call(' '.repeat(composeByteLimit+1))).status,413);
    assert.equal((await call(JSON.stringify({...input,moods:['unknown']}))).status,400);
    assert.equal((await call(JSON.stringify({...input,moodNote:'x'.repeat(501)}))).status,400);
    assert.equal(model,6);
    mode='aliases';
    const product={...items[0],type:'knit_sweater',name:'아이보리 니트'};
    const res=await call(JSON.stringify({...input,productId:product.id,items:[product,...items.slice(1),{...product,id:'another-knit',name:'회색 니트',image:image.replace(/=$/,'')+'AAAA'}]}));
    assert.equal(res.status,200);
    const human=await res.json();
    assert.deepEqual(human.outfits[0].itemIds,ids);
    assert.equal(human.overlapIds[0],'another-knit');
    assert.match(human.summary,/아이보리 니트/);
    assert.match(human.outfits[0].evaluation.reasons[0].observation,/아이보리 니트/);
    assert.match(human.outfits[0].evaluation.observations[0].fact,/아이보리 니트/);
    assert.match(human.overlaps[0].similarity,/아이보리 니트과 회색 니트/);
    assert.match(human.overlaps[0].difference,/줄무늬/);
    assert.doesNotMatch(JSON.stringify(human),/\bg\d+\b/i);
    assert.throws(()=>validateComposition(value,{...input,dislikes:[ids]}));
    const [top,bottom,shoe]=items;
    assert.throws(()=>validateComposition(value,{...input,productId:top.id,items:[{...top,type:'knit_sweater',sleeve:'long'},{...bottom,type:'shorts'},shoe]}));
    assert.equal(validateComposition({...value,looks:[]},input).outfits.length,0);
    assert.equal(recoverComposition({...value,looks:[]},input).result.partial,false);
    assert.throws(()=>recoverComposition({...value,looks:[{...look,benefit:'이 코디는 따뜻해요.'}]},input),(err: unknown)=>err instanceof CompositionValidationError&&err.issues[0]==='outfit_text');
    const otherBottom={...bottom,id:'alternate-bottom'};
    const alternate={...look,ids:[top.id,otherBottom.id,shoe.id],facts:[look.facts[0],{...look.facts[1],id:otherBottom.id}]};
    const mix=recoverComposition({...value,looks:[{...look,ids:['unowned',bottom.id,shoe.id]},alternate,look,alternate]}, {...input,items:[...items,otherBottom]});
    assert.deepEqual(mix.result.outfits.map(outfit=>outfit.itemIds[1]),[otherBottom.id,bottom.id]);
    assert.deepEqual(mix.result.outfits.map(outfit=>outfit.evaluation?.selectionRank),[1,2]);
    assert.deepEqual(mix.issues,['outfit_ids','outfit_ids']);
    const verifiedTop={...top,type:'knit_sweater' as const};
    const similarTop={...verifiedTop,id:'extra-top',image:'data:image/jpeg;base64,PRIOR'};
    const overlap={id:similarTop.id,similarity:'두 옷 모두 앞면에 넓은 회색 면이 보여요.',difference:'상품은 후드가 있고 내 옷은 둥근 목선이에요.'};
    const purchase=recoverComposition({...value,overlaps:[{...overlap,id:shoe.id},overlap]}, {...input,productId:top.id,items:[verifiedTop,bottom,shoe,similarTop]});
    assert.deepEqual(purchase.result.overlaps,[overlap]);assert.equal(purchase.result.partial,true);
    assert.notEqual(purchase.result.summary,value.summary);
    // After the same photo is added, keep it even if Claude only mentions the prior similar garment.
    const samePhoto={...verifiedTop,id:'same-photo',type:'shirt' as const};
    const differentPhoto={...verifiedTop,id:'different-photo',image:'data:image/jpeg;base64,DIFFERENT'};
    const previousSimilar={...similarTop,image:'data:image/jpeg;base64,PRIOR'};
    const combinedInput={...input,productId:top.id,items:[verifiedTop,bottom,shoe,previousSimilar,samePhoto,differentPhoto]};
    const recovered=recoverComposition({...value,overlaps:[overlap]},combinedInput);
    assert.deepEqual(recovered.result.overlapIds,[samePhoto.id,previousSimilar.id]);
    assert.match(recovered.result.overlaps[0].similarity,/같은 사진/);
    assert.equal(recovered.result.overlaps[0].difference,'');
    assert.equal(recovered.result.overlaps[1].difference,overlap.difference);
    const exactReviewed={...samePhoto,type:verifiedTop.type};
    const noInventedDifference=recoverComposition({...value,overlaps:[{...overlap,id:samePhoto.id}]},
      {...combinedInput,items:combinedInput.items.map(g=>g.id===samePhoto.id?exactReviewed:g)});
    assert.equal(noInventedDifference.result.overlaps[0].difference,'');
    assert.deepEqual(recovered.issues,[]);
    assert.equal(recoverComposition({...value,overlaps:[]},combinedInput).result.overlapIds.length,1);
    const differentTag={...combinedInput,items:combinedInput.items.map(g=>g.id===previousSimilar.id?{...g,type:'hoodie' as const}:g)};
    const partialPair=recoverComposition({...value,overlaps:[{...overlap,difference:'옷이 더 따뜻해요.'}]},differentTag);
    assert.deepEqual(partialPair.result.overlapIds,[samePhoto.id,previousSimilar.id]);
    assert.equal(partialPair.result.overlaps[1].similarity,overlap.similarity);
    assert.equal(partialPair.result.overlaps[1].difference,'');
    assert.deepEqual(partialPair.issues,['overlap_difference']);
    const categoryOnly=recoverComposition({...value,overlaps:[{...overlap,similarity:'둘 다 상의라 겹쳐요.'}]},differentTag);
    assert.deepEqual(categoryOnly.result.overlapIds,[samePhoto.id]);
    assert.deepEqual(categoryOnly.issues,['overlap_similarity']);
    mode='emptyMood';assert.equal((await call(JSON.stringify({...input,moods:[],moodNote:''}))).status,200);
  } finally {
    globalThis.fetch = native;
    for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k]; else process.env[k]=v;
  }
});
