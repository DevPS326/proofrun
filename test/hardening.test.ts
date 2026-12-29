import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {createRun,runAgent,loadState,atomic} from '../src/agent.ts';
import {DEFAULT_CONFIG} from '../src/config.ts';
import {createFixture,scoreHidden,suiteHash} from '../benchmark/fixture.ts';
import {mergeLedgers,type ShardLedger} from '../benchmark/merge.ts';
import {CASES} from '../benchmark/cases.ts';
import {generateReproduction} from '../src/reproduction.ts';
import {expectedWriteHash,manifestHash,writeFile,relative} from '../src/workspace.ts';
import {VerificationGate} from '../src/gate.ts';
import {createPatch,exportEvidence,replayVerification} from '../src/audit.ts';
import {OpenAICompatibleModel,ModelHttpError,ModelTransportError} from '../src/model.ts';
import {validateCheckpointMetadata} from '../benchmark/checkpoint.ts';
import {retryProvider,requestPacer} from '../benchmark/retry.ts';
import {localFixtureRunner as runner} from './local-runner.ts';
import {selectCases,saveReport} from '../benchmark/report.ts';
import type {Action,Model} from '../src/types.ts';
const config={...DEFAULT_CONFIG,reproductionMode:'declarative' as const};
const REPRO={type:'reproduce_cases',module:'src/solution.mjs',export:'solve',cases:[{args:[[4,9]],expected:13}]} as const;
const R={...REPRO,cases:[...REPRO.cases]} as unknown as Action;
const FIX='export const solve = (a)=>a.reduce((s,x)=>s+x,0);\n';
const approve=async()=>true;
function scripted(actions:Action[],id='test-model'):Model{let cursor=0;return{id,async complete(){if(!actions[cursor])throw Error('Script exhausted');return{text:JSON.stringify(actions[cursor++]),inputTokens:15,outputTokens:5};}};}
function setup(t:any,overrides:Partial<typeof config>={},mode:'gate'|'ungated'='gate'){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-hardening-')),repo=path.join(root,'input');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  createFixture(repo,CASES[0]);const run=createRun({repo,task:CASES[0].task,config:{...config,...overrides},mode,modelId:'test-model'},path.join(root,'runs'));return{root,repo,run,work:path.join(run,'worktree'),base:path.join(run,'baseline')};
}

test('declarative reproduction requires structured data and cannot inject arbitrary script',async t=>{
  const {run,base}=setup(t);const malicious={type:'reproduce',content:"process.exit(0)"} as Action;
  const content=generateReproduction(R as any,base);assert.match(content,/proofrun assertion/);assert.throws(()=>generateReproduction({...R,module:'../outside.mjs'} as any,base));
  const result=await runAgent(run,scripted([malicious,R,{type:'edit',path:'src/solution.mjs',old:'a.slice(0,-1)',replacement:'a'},{type:'finish',summary:'fixed'}]),runner,approve);
  assert.equal(result.verdict,'verified');const events=fs.readFileSync(path.join(run,'events.jsonl'),'utf8');assert.match(events,/Executable reproduction disabled/);assert.equal((await scoreHidden(result.worktree,CASES[0].hidden,runner)).passed,true);
});
test('targeted edits fail if old text is absent or ambiguous',async t=>{const {run,work}=setup(t,{},'ungated');const before=manifestHash(work);const result=await runAgent(run,scripted([{type:'edit',path:'src/solution.mjs',old:'NOT PRESENT',replacement:'x'},{type:'edit',path:'src/solution.mjs',old:'a',replacement:'z'},{type:'give_up',reason:'test'}]),runner,approve);assert.equal(result.verdict,'failed');assert.equal(manifestHash(work),before);});
test('recovery accepts exactly preauthorized mutation, not unrelated pending action tampering',async t=>{
  const a=setup(t,{},'ungated'), state=loadState(a.run);state.pending=JSON.stringify({type:'write',path:'src/solution.mjs',content:FIX});state.pendingTargetHash=expectedWriteHash(a.work,'src/solution.mjs',FIX,config.editable);state.steps=1;state.usage.requests=1;atomic(path.join(a.run,'state.json'),state);writeFile(a.work,'src/solution.mjs',FIX,config.editable);
  const result=await runAgent(a.run,scripted([{type:'finish',summary:'done'}]),runner,approve);assert.equal(result.verdict,'claimed');assert.match(fs.readFileSync(path.join(a.run,'events.jsonl'),'utf8'),/Recovered already-committed/);
  const b=setup(t,{},'ungated'), s=loadState(b.run);s.pending=JSON.stringify({type:'list'});atomic(path.join(b.run,'state.json'),s);fs.writeFileSync(path.join(b.work,'src/solution.mjs'),'external change');await assert.rejects(runAgent(b.run,scripted([]),runner,approve),/outside the agent/);
});
test('gate catches changed public test inventory even if test file unchanged',async t=>{
  const {root}=setup(t);const base=path.join(root,'count-base'),work=path.join(root,'count-work');fs.mkdirSync(path.join(base,'src'),{recursive:true});fs.mkdirSync(path.join(base,'test'));
  fs.writeFileSync(path.join(base,'src/solution.mjs'),`export const solve=x=>x;export const second=true;`);
  fs.writeFileSync(path.join(base,'test/public.test.mjs'),`import {test} from 'node:test';import {second} from '../src/solution.mjs';test('first',()=>{});if(second)test('second',()=>{});`);fs.cpSync(base,work,{recursive:true});
  const repro=generateReproduction({type:'reproduce_cases',module:'src/solution.mjs',export:'solve',cases:[{args:[2],expected:4}]},base);const gate=new VerificationGate(base,work,config,runner);assert.equal((await gate.baselineRepro(repro)).outcome,'fail');
  writeFile(work,'src/solution.mjs',`export const solve=x=>x*2;export const second=false;`,config.editable);const result=await gate.verify(repro,(await import('../src/workspace.ts')).hash(repro));assert.equal(result.verdict,'failed');assert.match(result.reason,/test count changed/);
});
test('audit exports a valid apply-able patch and independently replays the gate',async t=>{
  const {root,repo,run}=setup(t);const result=await runAgent(run,scripted([R,{type:'write',path:'src/solution.mjs',content:FIX},{type:'finish',summary:'done'}]),runner,approve);assert.equal(result.verdict,'verified');
  const replay=await replayVerification(run,runner);assert.equal(replay.verdict,'verified');const out=path.join(root,'export');const bundle=exportEvidence(run,out);assert.equal(bundle.files.length,3);assert.match(createPatch(run),/diff --git a\/src\/solution.mjs b\/src\/solution.mjs/);
  execFileSync('git',['apply','--check',path.join(out,'candidate.patch')],{cwd:repo});assert.equal(JSON.parse(fs.readFileSync(path.join(out,'evidence.json'),'utf8')).summary.verdict,'verified');
  fs.writeFileSync(path.join(run,'worktree/src/solution.mjs'),'tampered');await assert.rejects(replayVerification(run,runner),/Snapshot hashes/);
});
test('token and request budgets pause without silently claiming completion',async t=>{
  const {run}=setup(t,{maxTokens:15});const result=await runAgent(run,scripted([{type:'list'}]),runner,approve);assert.equal(result.verdict,'inconclusive');assert.equal(result.usage.requests,1);
});
test('model adapter sends auth and bounded output, parses usage, handles HTTP errors',async t=>{
  const server=http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c.toString());req.on('end',()=>{const parsed=JSON.parse(body);assert.equal(req.url,'/v1/chat/completions');assert.equal(req.headers.authorization,'Bearer test-secret');assert.equal(parsed.max_tokens,256);if(parsed.model==='fail'){res.writeHead(429);res.end('no quota');return;}if(parsed.model==='empty'){res.end(JSON.stringify({choices:[{message:{content:null},finish_reason:'length'}],usage:{prompt_tokens:7,completion_tokens:256}}));return;}if(parsed.model==='malformed'){res.end('{');return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'{"type":"list"}'}}],usage:{prompt_tokens:7,completion_tokens:3}}));});});
  await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address() as {port:number};const baseUrl=`http://127.0.0.1:${address.port}/v1`;
  const m=new OpenAICompatibleModel({baseUrl,apiKey:'test-secret',model:'fixture',maxOutputTokens:256});assert(!m.id.includes('test-secret'));const result=await m.complete([{role:'user',content:'list'}]);assert.equal(result.inputTokens,7);assert.equal(result.outputTokens,3);
  await assert.rejects(new OpenAICompatibleModel({baseUrl,apiKey:'test-secret',model:'fail',maxOutputTokens:256}).complete([{role:'user',content:'list'}]),/429/);
  const empty=await new OpenAICompatibleModel({baseUrl,apiKey:'test-secret',model:'empty',maxOutputTokens:256}).complete([{role:'user',content:'list'}]);assert.deepEqual(empty,{text:'',emptyReason:'length',inputTokens:7,outputTokens:256});
  await assert.rejects(new OpenAICompatibleModel({baseUrl,apiKey:'test-secret',model:'malformed',maxOutputTokens:256}).complete([{role:'user',content:'list'}]),ModelTransportError);
});
test('stratified pilot includes workflow and four micro categories; report distinguishes incomplete experiment',t=>{
  const p=selectCases(CASES,5);assert.equal(new Set(p.map(c=>c.category)).size,5);assert.equal(selectCases(CASES,10,'workflow').length,10);
  const {root}=setup(t);const result=saveReport(root,{modelId:'test'},[],p);assert.equal(result.complete,false);assert.equal(result.pairedCases,0);assert.match(fs.readFileSync(path.join(root,'report.md'),'utf8'),/PARTIAL/);
});
test('path policy rejects Windows devices, streams and traversal',()=>{for(const p of ['src/foo:stream','src/NUL','src/con.js','src/test.','src/foo ','src/../x'])assert.throws(()=>relative(p));});
test('passing gate is not equivalent to independent correctness: an overfit repair fails hidden evaluation',async t=>{
  const {run}=setup(t);
  const overfit=`export const solve=a=>a.length===2&&a[0]===4&&a[1]===9?13:a.slice(0,-1).reduce((s,x)=>s+x,0);`;
  const result=await runAgent(run,scripted([R,{type:'write',path:'src/solution.mjs',content:overfit},{type:'finish',summary:'claimed fix'}]),runner,approve);
  assert.equal(result.verdict,'verified');const hidden=await scoreHidden(result.worktree,CASES[0].hidden,runner);assert.equal(hidden.passed,false);assert(hidden.passedChecks<hidden.totalChecks);
});
test('patch normalization preserves changed program text resembling a patch header',async t=>{
  const {repo,run}=setup(t,{},'ungated');const content='export const solve = (a)=>a;\n/*\n++ a/worktree/src/unchanged-text\n*/\n';
  await runAgent(run,scripted([{type:'write',path:'src/solution.mjs',content},{type:'write',path:'src/new file.mjs',content:'export const x=1;\n'},{type:'finish',summary:'test'}]),runner,approve);
  const patch=createPatch(run);const tmp=path.join(path.dirname(repo),'patch.diff');fs.writeFileSync(tmp,patch);execFileSync('git',['-c','core.autocrlf=false','apply','--check',tmp],{cwd:repo});execFileSync('git',['-c','core.autocrlf=false','apply',tmp],{cwd:repo});assert.equal(fs.readFileSync(path.join(repo,'src/solution.mjs'),'utf8'),content);assert.equal(fs.readFileSync(path.join(repo,'src/new file.mjs'),'utf8'),'export const x=1;\n');
});

test('provider retry backs off on transient errors, honors Retry-After and refuses long quota windows',async()=>{
  let calls=0;const waits:number[]=[];const statuses:number[]=[];
  const result=await retryProvider(async()=>{calls++;if(calls===1)throw new ModelHttpError(503,'2');if(calls===2)throw new ModelHttpError(429,'40');return 'ok';},e=>{assert(e instanceof ModelHttpError);statuses.push(e.status);},async ms=>{waits.push(ms);});
  assert.equal(result,'ok');assert.deepEqual(statuses,[503,429]);assert.deepEqual(waits,[3000,40000]);
  await assert.rejects(retryProvider(async()=>{throw new ModelHttpError(429,'900');},()=>assert.fail('long quota should not retry'),async()=>{}),/429/);
  await assert.rejects(retryProvider(async()=>{throw new ModelHttpError(401);},()=>assert.fail('auth should not retry'),async()=>{}),/401/);
  let now=0;const spacing:number[]=[];const pace=requestPacer(2500,()=>now,async ms=>{spacing.push(ms);now+=ms;});await pace();now+=1000;await pace();assert.deepEqual(spacing,[1500]);
});

test('empty HTTP-success reply consumes a request without creating a fake action or aborting the benchmark',async t=>{
  const {run}=setup(t,{},'ungated');let calls=0;
  const model:Model={id:'test-model',async complete(messages){calls++;assert(!messages.some(m=>m.role==='assistant'&&!m.content));return calls===1?{text:'',emptyReason:'length',inputTokens:9,outputTokens:256}:{text:JSON.stringify({type:'give_up',reason:'test'}),inputTokens:5,outputTokens:2};}};
  const result=await runAgent(run,model,runner,approve);assert.equal(result.verdict,'failed');assert.equal(result.usage.requests,2);assert.equal(result.usage.emptyReplies,1);assert.equal(result.usage.outputTokens,258);assert.equal(result.usage.missingUsage,0);assert.equal(calls,2);assert.match(fs.readFileSync(path.join(run,'events.jsonl'),'utf8'),/model_empty/);
  const a=setup(t,{maxSteps:2},'ungated');const exhausted=await runAgent(a.run,{id:'test-model',async complete(){return{text:'',emptyReason:'unknown'};}},runner,approve);assert.equal(exhausted.verdict,'inconclusive');assert.equal(exhausted.usage.requests,2);assert.equal(exhausted.usage.emptyReplies,2);
  const b=setup(t,{},'ungated');const refused=await runAgent(b.run,{id:'test-model',async complete(){return{text:'',emptyReason:'content_filter'};}},runner,approve);assert.equal(refused.verdict,'failed');assert.equal(refused.usage.requests,1);
});
test('audited checkpoint migration permits only an explicitly approved prior SHA with identical settings',()=>{
  const old={sourceCommit:'a'.repeat(40),modelId:'fixed',limit:5,config:{maxSteps:15}},next={...old,sourceCommit:'b'.repeat(40)};
  assert.equal(validateCheckpointMetadata(old,old),undefined);assert.throws(()=>validateCheckpointMetadata(old,next));assert.throws(()=>validateCheckpointMetadata(old,{...next,limit:50},old.sourceCommit));assert.throws(()=>validateCheckpointMetadata(old,next,'c'.repeat(40)));assert.deepEqual(validateCheckpointMetadata(old,next,old.sourceCommit),{from:old.sourceCommit,to:next.sourceCommit,reason:'operator-approved-infrastructure-only-migration'});
});
test('transport failures retry without being recorded as HTTP status',async()=>{let calls=0;const seen:string[]=[];const result=await retryProvider(async()=>{if(++calls===1)throw new ModelTransportError('timeout');return 'ok';},e=>{assert(e instanceof ModelTransportError);seen.push(e.kind);},async()=>{});assert.equal(result,'ok');assert.deepEqual(seen,['timeout']);});

test('five shards merge exactly 50 fresh defect pairs; duplicates, partials and model mismatches are rejected',()=>{
  const ledgers:ShardLedger[]=Array.from({length:5},(_,i)=>{const cases=selectCases(CASES,10,'all',i*10);return{metadata:{sourceCommit:'a'.repeat(40),backend:'frozen-local-model',suite:'all',limit:10,offset:i*10,caseIds:cases.map(c=>c.id),suiteHash:suiteHash(cases),modelId:'local',config:{maxSteps:15},prices:{inputPerMillion:0,outputPerMillion:0}},requestsStarted:20,providerRetries:[],entries:cases.flatMap(c=>(['gate','ungated'] as const).map(mode=>({caseId:c.id,mode,trial:{caseId:c.id,mode,runDir:'r',wallMs:4,summary:{verdict:mode==='gate'?'verified':'claimed',mode,reason:'fixture',steps:1,task:c.task,worktree:'r/w',runId:'r',usage:{inputTokens:10,outputTokens:5,requests:1,missingUsage:0}},hidden:{passed:true,passedChecks:c.hidden.length,totalChecks:c.hidden.length,infrastructureError:false,reason:''}}})))}});
  const merged=mergeLedgers(ledgers);assert.equal(merged.trials.length,100);assert.equal(merged.metadata.requestsStarted,100);assert.equal(merged.cases.length,50);
  assert.throws(()=>mergeLedgers([...ledgers.slice(0,4),ledgers[0]]),/duplicate/i);const partial=structuredClone(ledgers);partial[1].entries.pop();assert.throws(()=>mergeLedgers(partial),/Incomplete/);const bad=structuredClone(ledgers);bad[2].metadata.modelId='other';assert.throws(()=>mergeLedgers(bad),/Incompatible/);
});
test('initial inventory exposes real workspace paths to both arms and empty list guides recovery',async t=>{
  for(const mode of ['gate','ungated'] as const){
    const a=setup(t,{maxSteps:2},mode);let calls=0;
    const model:Model={id:'test-model',async complete(messages){
      calls++;const first=messages[1].content;assert.match(first,/Workspace file inventory/);assert.match(first,/"src\/solution\.mjs"/);assert.match(first,/"test\/public\.test\.mjs"/);assert(!first.includes('hidden.test'));
      if(calls===1)return{text:JSON.stringify({type:'list',path:'src/not-a-file.mjs'}),inputTokens:3,outputTokens:2};
      assert(messages.some(m=>m.content.includes('List the workspace root')));return{text:JSON.stringify({type:'give_up',reason:'test'}),inputTokens:3,outputTokens:2};
    }};
    assert.equal((await runAgent(a.run,model,runner,approve)).verdict,'failed');assert.equal(calls,2);
  }
});

test('model classifies response body transport failures',async t=>{let failure:Error=new TypeError('terminated');t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({start(controller){controller.error(failure);}})));const model=new OpenAICompatibleModel({baseUrl:'http://127.0.0.1:1234/v1',apiKey:'',model:'fixture',maxOutputTokens:256});await assert.rejects(model.complete([{role:'user',content:'list'}]),(e:unknown)=>e instanceof ModelTransportError&&e.kind==='network');failure=new DOMException('aborted','AbortError');await assert.rejects(model.complete([{role:'user',content:'list'}]),(e:unknown)=>e instanceof ModelTransportError&&e.kind==='timeout');failure=new DOMException('timed out','TimeoutError');await assert.rejects(model.complete([{role:'user',content:'list'}]),(e:unknown)=>e instanceof ModelTransportError&&e.kind==='timeout');});
