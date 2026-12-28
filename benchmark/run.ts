import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { CASES } from './cases.ts';
import { createFixture, scoreHidden, suiteHash } from './fixture.ts';
import { type Prices, type Trial } from './metrics.ts';
import { DEFAULT_CONFIG, validateConfig } from '../src/config.ts';
import { DockerRunner } from '../src/sandbox.ts';
import { modelFromEnv } from '../src/model.ts';
import { atomic, createRun, runAgent } from '../src/agent.ts';
import type { Mode, Model } from '../src/types.ts';
import { saveReport, selectCases } from './report.ts';
import { retryProvider,requestPacer,RETRY_POLICY } from './retry.ts';
import { validateCheckpointMetadata,type SourceRevision } from './checkpoint.ts';
import { ModelHttpError } from '../src/model.ts';
const HELP=`Paired benchmark: 50 synthetic bugs (40 micro + 10 multi-file workflows), ungated vs mandatory verification.
Usage: npm run bench -- --out /absolute/result/dir --yes [--suite all|micro|workflow] [--limit 5] [--offset 0] [--steps 20] [--max-requests N] [--min-request-interval-ms 2500] [--model NAME] [--input-price USD_PER_M_INPUT] [--output-price USD_PER_M_OUTPUT]
Requires Docker and configured model API. Reuse --out and experiment settings to resume; --max-requests may be increased to continue. Price flags optional. Full default: 100 trials, at most 2,000 model requests. Pilot with --limit 5 for one defect per category. Both arms use declarative reproduction.
`;
function opts(){const args=process.argv.slice(2);if(args.includes('--help')||args.includes('-h')){console.log(HELP);process.exit(0);}const r:Record<string,string|boolean>={};for(let i=0;i<args.length;i++){const k=args[i];if(k in r)throw Error(`Duplicate flag ${k}`);if(k==='--yes')r[k]=true;else{if(!['--out','--limit','--offset','--suite','--steps','--max-requests','--min-request-interval-ms','--model','--input-price','--output-price'].includes(k)||!args[i+1]||args[i+1].startsWith('--'))throw Error(`Invalid flag ${k}`);r[k]=args[++i];}}return r;}
type Entry={caseId:string;mode:Mode;runDir:string;createdAt:number;trial?:Trial};
async function main(){
  const args=opts();if(args['--yes']!==true)throw Error('Benchmark requires --yes to authorize requests and sandbox operations');
  const str=(k:string)=>typeof args[k]==='string'?args[k] as string:undefined;
  const suite=(str('--suite')??'all') as 'all'|'micro'|'workflow';if(!['all','micro','workflow'].includes(suite))throw Error('Invalid suite');
  const limit=Number(str('--limit')??(suite==='micro'?40:suite==='workflow'?10:50));const offset=Number(str('--offset')??0);const selected=selectCases(CASES,limit,suite,offset);
  let config=validateConfig({...DEFAULT_CONFIG,maxSteps:Number(str('--steps')??20),reproductionMode:'declarative'});
  const model=modelFromEnv(str('--model')),runner=new DockerRunner(config);const imageId=await runner.ready();config={...config,dockerImage:imageId};
  const interval=Number(str('--min-request-interval-ms')??2500),pace=requestPacer(interval);
  const requestLimit=Number(str('--max-requests')??(limit*2*config.maxSteps));if(!Number.isSafeInteger(requestLimit)||requestLimit<1)throw Error('max-requests must be positive integer');
  const inPrice=str('--input-price'),outPrice=str('--output-price');let prices:Prices|undefined;
  if(inPrice!==undefined||outPrice!==undefined){const i=Number(inPrice),o=Number(outPrice);if(!inPrice?.trim()||!outPrice?.trim()||!Number.isFinite(i)||!Number.isFinite(o)||i<0||o<0)throw Error('Supply both nonnegative USD-per-million token prices');prices={inputPerMillion:i,outputPerMillion:o};}
  const out=path.resolve(str('--out')??path.join(os.homedir(),'.proofrun','benchmark-results',new Date().toISOString().replace(/[:.]/g,'-')));fs.mkdirSync(out,{recursive:true,mode:0o700});
  const lock=path.join(out,'benchmark.lock');fs.writeFileSync(lock,JSON.stringify({pid:process.pid,host:os.hostname()}),{flag:'wx',mode:0o600});
  try{
    const metadata={version:3,sourceCommit:process.env.PROOFRUN_SOURCE_COMMIT??process.env.GITHUB_SHA??null,...(process.env.PROOFRUN_BACKEND_ID?{backend:process.env.PROOFRUN_BACKEND_ID}:{}),...(offset?{offset}:{}),imageId,suiteHash:suiteHash(selected),suite,limit,caseIds:selected.map(c=>c.id),config,modelId:model.id,prices:prices??null,intervalMs:interval,retryPolicy:RETRY_POLICY};
    const file=path.join(out,'ledger.json');let ledger:{metadata:typeof metadata;requestsStarted:number;providerRetries:Array<{caseId:string;mode:Mode;status?:number;kind?:string;delayMs:number;attempt:number}>;sourceRevisions?:SourceRevision[];entries:Entry[]};
    if(fs.existsSync(file)){ledger=JSON.parse(fs.readFileSync(file,'utf8'));const migration=validateCheckpointMetadata(ledger.metadata,metadata,process.env.PROOFRUN_RESUME_FROM_COMMIT);if(migration){ledger.sourceRevisions=[...(ledger.sourceRevisions??[]),migration];ledger.metadata=metadata;atomic(file,ledger);console.error(`Audited checkpoint migration: ${migration.from} -> ${migration.to}; unchanged experiment settings`);}}
    else{ledger={metadata,requestsStarted:0,providerRetries:[],entries:[]};atomic(file,ledger);}
    const report=()=>saveReport(out,{...metadata,requestsStarted:ledger.requestsStarted,requestLimit,providerRetries:ledger.providerRetries,sourceRevisions:ledger.sourceRevisions??[]},ledger.entries.flatMap(e=>e.trial?[e.trial]:[]),selected,prices);
    // Count requests durably before dispatch, globally across all pairs. On a pause, rerun with a
    // larger total request ceiling. Transient errors are retried transparently and charged to both budgets.
    const boundedModel:Model={id:model.id,canRequest(){if(ledger.requestsStarted>=requestLimit)throw Error('Global request ceiling reached; resume with a larger --max-requests');},async complete(messages){this.canRequest?.();ledger.requestsStarted++;atomic(file,ledger);await pace();return model.complete(messages);}};
    console.error(`Output: ${out}; ${limit*2} trials; total provider-request ceiling ${requestLimit}; already used ${ledger.requestsStarted}.`);
    for(const [i,c] of selected.entries()){
      const order:Mode[]=i%2===0?['ungated','gate']:['gate','ungated'];
      for(const mode of order){
        let entry=ledger.entries.find(e=>e.caseId===c.id&&e.mode===mode);if(entry?.trial)continue;
        if(!entry&&ledger.requestsStarted>=requestLimit){report();throw Error('Global request ceiling reached; increase --max-requests to resume');}
        if(!entry){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-case-'));try{createFixture(dir,c);const runDir=createRun({repo:dir,task:c.task,mode,config,modelId:model.id},path.join(out,'runs'));entry={caseId:c.id,mode,runDir:path.relative(out,runDir).split(path.sep).join('/'),createdAt:Date.now()};ledger.entries.push(entry);atomic(file,ledger);}finally{fs.rmSync(dir,{recursive:true,force:true});}}
        console.error(`[${i+1}/${limit}] ${c.id} ${mode}`);
        if(!/^runs\/[0-9a-f-]{36}$/.test(entry.runDir))throw Error('Invalid checkpoint run path');
        const runDir=path.join(out,entry.runDir);
        let summary;try{summary=await retryProvider(()=>runAgent(runDir,boundedModel,runner,async()=>true,line=>console.error(`  ${line}`)),(e,delayMs,attempt)=>{const detail=e instanceof ModelHttpError?{status:e.status}:{kind:e.kind};ledger.providerRetries.push({caseId:c.id,mode,...detail,delayMs,attempt});atomic(file,ledger);console.error(`  transient ${e instanceof ModelHttpError?'HTTP '+e.status:e.kind}; retry ${attempt}/${RETRY_POLICY.maxRetries} after ${delayMs}ms (requests remain counted)`);});}catch(e){report();throw e;}
        const hidden=await scoreHidden(path.join(runDir,'worktree'),c.hidden,runner);if(hidden.infrastructureError){report();throw Error(`Hidden scorer infrastructure error on ${c.id}; no trial committed. Fix and resume.`);}
        entry.trial={caseId:c.id,mode,runDir:entry.runDir,summary:{...summary,worktree:path.posix.join(entry.runDir,'worktree')},hidden,wallMs:Date.now()-entry.createdAt};atomic(file,ledger);report();console.error(`  ${summary.verdict}; hidden ${hidden.passed?'PASS':'FAIL'}`);
      }
    }
    console.log(JSON.stringify(report(),null,2));
  }finally{fs.unlinkSync(lock);}
}
main().catch(e=>{console.error(`Benchmark: ${e instanceof Error?e.message:String(e)}`);process.exitCode=1;});
