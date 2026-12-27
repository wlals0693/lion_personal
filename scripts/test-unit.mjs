// Run unit/integration regressions with synthetic photos and external fetch blocked.
import {spawnSync} from 'node:child_process';
const env={NODE_ENV:'test'};
for(const n of ['PATH','Path','SystemRoot','WINDIR','TEMP','TMP','PATHEXT'])if(process.env[n])env[n]=process.env[n];
const r=spawnSync(process.execPath,['--import','./tests/fixtures/synthetic-photo-suite.mjs','--import','tsx','--test','--test-concurrency=2','tests/*.test.tsx'],{cwd:process.cwd(),env,stdio:'inherit'});
process.exitCode=r.status??1;
