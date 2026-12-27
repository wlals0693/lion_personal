// Isolated production web regression. No .env, user photos, remote DB or live provider calls.
import {spawn} from 'node:child_process';
import {mkdtemp,readdir,mkdir,copyFile,writeFile,symlink,readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';
import {tsImport} from 'tsx/esm/api';
const root=process.cwd(),results=path.join(root,'test-results');await mkdir(results,{recursive:true});
let stage;
if(process.argv.includes('--reuse-verified')){
 const candidates=(await readdir(results,{withFileTypes:true})).filter(e=>e.isDirectory()&&e.name.startsWith('web-production-')).map(e=>path.join(results,e.name));
 async function sourceList(dir,folder){const rows=[];for(const e of await readdir(path.join(dir,folder),{withFileTypes:true})){const rel=path.join(folder,e.name);if(e.isDirectory())rows.push(...await sourceList(dir,rel));else if(/\.(ts|tsx|css)$/.test(e.name))rows.push(rel);}return rows.sort();}
 for(const candidate of candidates.reverse()){try{await readFile(path.join(candidate,'.next/BUILD_ID'));let match=true;for(const folder of ['app','components','lib']){const live=await sourceList(root,folder),old=await sourceList(candidate,folder);if(JSON.stringify(live)!==JSON.stringify(old)){match=false;break;}for(const rel of live){if(rel==='lib/product-shops.ts')continue;if(!(await readFile(path.join(root,rel))).equals(await readFile(path.join(candidate,rel)))){match=false;break;}}}for(const rel of ['package.json','package-lock.json','tsconfig.json','next.config.ts','proxy.ts','scripts/outfit_knowledge.json'])if(!(await readFile(path.join(root,rel))).equals(await readFile(path.join(candidate,rel))))match=false;if(match){stage=candidate;break;}}catch{}}
}
const reused=!!stage;stage ||= await mkdtemp(path.join(results,'web-production-'));
async function copy(folder){for(const e of await readdir(path.join(root,folder),{withFileTypes:true})){const rel=path.join(folder,e.name);if(e.isDirectory())await copy(rel);else if(/\.(ts|tsx|css)$/.test(e.name)){await mkdir(path.dirname(path.join(stage,rel)),{recursive:true});await copyFile(path.join(root,rel),path.join(stage,rel));}}}
if(!reused){
for(const folder of ['app','components','lib'])await copy(folder);
for(const file of ['package.json','package-lock.json','tsconfig.json','next.config.ts','postcss.config.mjs','proxy.ts','scripts/outfit_knowledge.json','public/icon.svg']){await mkdir(path.dirname(path.join(stage,file)),{recursive:true});await copyFile(path.join(root,file),path.join(stage,file));}
// Only the disposable test copy enables the synthetic merchant adapter.
await writeFile(path.join(stage,'lib/product-shops.ts'),`export const PRODUCT_SHOPS=[{id:'offline-fixture',origin:'https://synthetic-shop.invalid',locale:'/',imagePrefix:'/cdn/shop/files/'}] as const;`);
await symlink(path.join(root,'node_modules'),path.join(stage,'node_modules'),process.platform==='win32'?'junction':'dir');
}
const env={};for(const name of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','ComSpec','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA','PATHEXT','SYSTEMDRIVE','NUMBER_OF_PROCESSORS'])if(process.env[name])env[name]=process.env[name];
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',NODE_OPTIONS:'--import '+pathToFileURL(path.join(root,'tests/fixtures/server-no-network.mjs')).href,WARDROBE_CANARY_REPORT:path.join(stage,'network-canary.jsonl'),WARDROBE_RELEASE_MODE:'live',WARDROBE_AI_PROVIDER:'bedrock',WARDROBE_AI_ENABLED:'true',SUPABASE_SERVICE_ROLE_KEY:'SERVER_QUOTA_BROWSER_CANARY',AWS_BEARER_TOKEN_BEDROCK:'FAKE_REVIEWER_CANARY_NOT_A_KEY',AWS_REGION:'ap-northeast-2',NEXT_PUBLIC_SUPABASE_URL:'https://reviewer-canary.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_FAKE_REVIEWER_CANARY'});
const next=path.join(root,'node_modules/next/dist/bin/next');if(!reused){let log='';const build=spawn(process.execPath,[next,'build','--webpack'],{cwd:stage,env,windowsHide:true});build.stdout.on('data',d=>log+=d);build.stderr.on('data',d=>log+=d);const code=await new Promise((resolve,reject)=>{build.on('error',reject);build.on('exit',resolve);});await writeFile(path.join(stage,'build.log'),log);if(code!==0)throw Error('Isolated production build failed: '+path.relative(root,stage));
}
console.log(reused?'PASS: byte-matched isolated production build reused':'PASS: isolated production build; no user environment or photos copied');
const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));const base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,[next,'start','--hostname','127.0.0.1','--port',String(port)],{cwd:stage,env,windowsHide:true});let serverLog='';server.stdout.on('data',d=>serverLog+=d);server.stderr.on('data',d=>serverLog+=d);let browser;
try{
 let ready=false;for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Isolated server exited');try{if((await fetch(base)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,150));}if(!ready)throw Error('Isolated server startup timeout');
 browser=await chromium.launch({channel:'chrome',headless:true});
 const {runCompose}=await tsImport('./compose-browser-check.mjs',import.meta.url);await runCompose({browser,base,results});
 const {runCollectionChecks}=await tsImport('./collection-browser-check.mjs',import.meta.url);await runCollectionChecks({browser,base,results});
 const {runCloudAccounts}=await tsImport('./cloud-account-browser-check.mjs',import.meta.url);await runCloudAccounts({browser,base,results,canary:path.join(stage,'network-canary.jsonl'),stage,manualOnly:false,width:390});
 await runCloudAccounts({browser,base,results,canary:path.join(stage,'network-canary.jsonl'),stage,manualOnly:true,width:1440});
 console.log('PASS: current purchase/outfit/collection/account desktop and mobile regressions; synthetic only');
}finally{await browser?.close();server.kill();await writeFile(path.join(stage,'server.log'),serverLog);console.log('Closed isolated browser and server');}
