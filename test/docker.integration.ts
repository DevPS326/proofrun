// Runs only on an installed Docker daemon. This suite executes trusted, self-authored fixtures.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DockerRunner} from '../src/sandbox.ts';
import {DEFAULT_CONFIG} from '../src/config.ts';
import {createFixture,scoreHidden} from '../benchmark/fixture.ts';
import {CASES} from '../benchmark/cases.ts';
import {createRun,runAgent} from '../src/agent.ts';
import {replayVerification} from '../src/audit.ts';
import type {Action,Model} from '../src/types.ts';
const runner=new DockerRunner(DEFAULT_CONFIG);const image=await runner.ready();
function fixture(t:any){const root=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-docker-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const repo=path.join(root,'repo');createFixture(repo,CASES[0]);return{root,repo};}
test('Docker mount is read-only; UID is unprivileged; no host token; network only loopback',async t=>{
  const {repo}=fixture(t);const result=await runner.run(repo,['node','-e',`const fs=require('node:fs'),os=require('node:os');let writable=true;try{fs.writeFileSync('/workspace/should-not-exist','x')}catch{writable=false}const external=Object.entries(os.networkInterfaces()).some(([n,addrs])=>n!=='lo'&&addrs.some(a=>!a.internal));console.log(JSON.stringify({writable,uid:process.getuid(),external,apiKey:!!process.env.PROOFRUN_API_KEY}));`]);
  assert.equal(result.exitCode,0,result.output);assert.deepEqual(JSON.parse(result.output),{writable:false,uid:65532,external:false,apiKey:false});assert(!fs.existsSync(path.join(repo,'should-not-exist')));
});
test('Docker timeout terminates a runaway test',async t=>{const {repo}=fixture(t);const quick=new DockerRunner({...DEFAULT_CONFIG,dockerImage:image,timeoutMs:1000});await quick.ready();const result=await quick.run(repo,['node','-e','setTimeout(()=>{},30000)']);assert.equal(result.timedOut,true);});
test('real Docker end-to-end repair, hidden scoring and verification replay',async t=>{
  const {root,repo}=fixture(t);const acts:Action[]=[{type:'reproduce_cases',module:'src/solution.mjs',export:'solve',cases:[{args:[[1,3]],expected:4}]},{type:'edit',path:'src/solution.mjs',old:'a.slice(0,-1)',replacement:'a'},{type:'finish',summary:'fixed sum'}];let i=0;
  const model:Model={id:'scripted-docker-test',async complete(){return{text:JSON.stringify(acts[i++]),inputTokens:0,outputTokens:0};}};
  const run=createRun({repo,task:CASES[0].task,mode:'gate',config:{...DEFAULT_CONFIG,dockerImage:image,reproductionMode:'declarative'},modelId:model.id},path.join(root,'runs'));
  const result=await runAgent(run,model,runner,async()=>true);assert.equal(result.verdict,'verified',JSON.stringify(result));assert.equal((await scoreHidden(result.worktree,CASES[0].hidden,runner)).passed,true);assert.equal((await replayVerification(run,runner)).verdict,'verified');
});
