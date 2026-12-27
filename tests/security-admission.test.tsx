import test from 'node:test';
import assert from 'node:assert/strict';
import {POST as compose} from '../app/api/looks/compose/route';
import {POST as analyze} from '../app/api/garments/analyze/route';
import {verifyAiIdentity} from '../lib/ai-auth';
const settings={NODE_ENV:'production',WARDROBE_RELEASE_MODE:'live',WARDROBE_DEV_AUTH_MODE:'offline',WARDROBE_AI_ENABLED:'true',WARDROBE_AI_PROVIDER:'bedrock',NEXT_PUBLIC_SUPABASE_URL:'https://security-fixture.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_FIXTURE',SUPABASE_SERVICE_ROLE_KEY:'SERVER_FIXTURE',AWS_BEARER_TOKEN_BEDROCK:'PROVIDER_FIXTURE'};
test('current AI entrypoints verify identity and shared allowance before reading body; no provider on denied requests',async()=>{
 const before=Object.fromEntries(Object.keys(settings).map(k=>[k,process.env[k]])),native=globalThis.fetch;Object.assign(process.env,settings);
 let auth=0,reservations=0,provider=0,mode='valid';
 globalThis.fetch=async(url)=>{if(String(url).endsWith('/auth/v1/user')){auth++;return mode==='expired'?Response.json({message:'fixture'},{status:401}):Response.json({id:'11111111-1111-4111-8111-111111111111',is_anonymous:mode==='anonymous'});}if(String(url).endsWith('/rpc/wardrobe_reserve_ai_request')){reservations++;return mode==='db-error'?Response.json({},{status:503}):Response.json({allowed:false,reason:'user_limit'});}provider++;throw Error('PROVIDER_MUST_NOT_RUN');};
 try{
  for(const route of [compose,analyze]){
   for(const token of [false,true]){
    mode=token?'expired':'valid';const request=new Request('http://localhost/api/fixture',{method:'POST',headers:token?{Authorization:'Bearer FIXTURE'}:{},body:'{}'});request.text=async()=>{throw Error('BODY_MUST_NOT_READ');};request.formData=async()=>{throw Error('BODY_MUST_NOT_READ');};assert.equal((await route(request)).status,401);
   }
   mode='anonymous';assert.equal((await route(new Request('http://localhost/api/fixture',{method:'POST',headers:{Authorization:'Bearer FIXTURE'},body:'{}'}))).status,401);
   for(const [next,status] of [['valid',429],['db-error',503]] as const){mode=next;const request=new Request('http://localhost/api/fixture',{method:'POST',headers:{Authorization:'Bearer FIXTURE'},body:'{}'});request.text=async()=>{throw Error('BODY_MUST_NOT_READ');};request.formData=async()=>{throw Error('BODY_MUST_NOT_READ');};assert.equal((await route(request)).status,status);}
  }
  assert.equal(provider,0);assert.equal(reservations,4);assert.ok(auth>0);
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;assert.ok(await verifyAiIdentity(new Request('http://localhost',{headers:{Authorization:'Bearer FIXTURE'}})) instanceof Response);
 }finally{globalThis.fetch=native;for(const[k,v]of Object.entries(before))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
test('default reviewer gate still blocks current model entrypoints without reading input or making calls',async()=>{
 const previous=process.env.WARDROBE_RELEASE_MODE;process.env.WARDROBE_RELEASE_MODE='reviewer-demo';const native=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error('BLOCKED');};try{for(const route of [compose,analyze])assert.equal((await route(new Request('http://localhost/api/fixture',{method:'POST',body:'not-json'}))).status,403);assert.equal(calls,0);}finally{globalThis.fetch=native;if(previous===undefined)delete process.env.WARDROBE_RELEASE_MODE;else process.env.WARDROBE_RELEASE_MODE=previous;}
});


test('photo origin accepts nginx HTTPS without leaking internal port and rejects foreign origins',async()=>{
 const before=Object.fromEntries(Object.keys(settings).map(k=>[k,process.env[k]])),native=globalThis.fetch;Object.assign(process.env,settings);
 let provider=0;
 globalThis.fetch=async(url)=>{if(String(url).endsWith('/auth/v1/user'))return Response.json({id:'11111111-1111-4111-8111-111111111111',is_anonymous:false});if(String(url).endsWith('/rpc/wardrobe_reserve_ai_request'))return Response.json({allowed:true,reason:'reserved'});provider++;throw Error('PROVIDER_MUST_NOT_RUN');};
 try{
  for(const [url,host,proto,origin,status] of [
   ['http://localhost:3000/api/garments/analyze','styleai.jimin.store','https','https://styleai.jimin.store',400],
   ['http://localhost:3000/api/garments/analyze','styleai.jimin.store','https','https://foreign.invalid',403],
   ['http://localhost:3000/api/garments/analyze','127.0.0.1:3000',null,'http://127.0.0.1:3000',400],
  ] as const){
   const headers:Record<string,string>={Authorization:'Bearer FIXTURE',host,origin};if(proto)headers['x-forwarded-proto']=proto;
   const response=await analyze(new Request(url,{method:'POST',headers,body:new FormData()}));
   assert.equal(response.status,status);
  }
  assert.equal(provider,0);
 }finally{globalThis.fetch=native;for(const[k,v]of Object.entries(before))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
