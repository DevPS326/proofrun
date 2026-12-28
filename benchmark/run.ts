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
const HELP=`Paired benchmark: 50 synthetic bugs (40 micro + 10 multi-file workflows), ungated vs mandatory verification.
Usage: npm run bench -- --out /absolute/result/dir --yes [--suite all|micro|workflow] [--limit 5] [--steps 20] [--max-requests N] [--model NAME] [--input-price USD_PER_M_INPUT] [--output-price USD_PER_M_OUTPUT]
Requires Docker and configured model API. Reuse --out and experiment settings to resume; --max-requests may be increased to continue. Price flags optional. Full default: 100 trials, at most 2,000 model requests. Pilot with --limit 5 for one defect per category. Both arms use declarative reproduction.
`;
function opts(){const args=process.argv.slice(2);if(args.includes('--help')||args.includes('-h')){console.log(HELP);process.exit(0);}const r:Record<string,string|boolean>={};for(let i=0;i<args.length;i++){const k=args[i];if(k in r)throw Error(`Duplicate flag ${k}`);if(k==='--yes')r[k]=true;else{if(!['--out','--limit','--suite','--steps','--max-requests','--model','--input-price','--output-price'].includes(k)||!args[i+1]||args[i+1].startsWith('--'))throw Error(`Invalid flag ${k}`);r[k]=args[++i];}}return r;}
type Entry={caseId:string;mode:Mode;runDir:string;createdAt:number;trial?:Trial};
async function main(){
  const args=opts();if(args['--yes']!==true)throw Error('Benchmark requires --yes to authorize requests and sandbox operations');
  const str=(k:string)=>typeof args[k]==='string'?args[k] as string:undefined;
  const suite=(str('--suite')??'all') as 'all'|'micro'|'workflow';if(!['all','micro','workflow'].includes(suite))throw Error('Invalid suite');
  const limit=Number(str('--limit')??(suite==='micro'?40:suite==='workflow'?10:50));const selected=selectCases(CASES,limit,suite);
  let config=validateConfig({...DEFAULT_CONFIG,maxSteps:Number(str('--steps')??20),reproductionMode:'declarative'});
  const model=modelFromEnv(str('--model')),runner=new DockerRunner(config);const imageId=await runner.ready();config={...config,dockerImage:imageId};
  const requestLimit=Number(str('--max-requests')??(limit*2*config.maxSteps));if(!Number.isSafeInteger(requestLimit)||requestLimit<1)throw Error('max-requests must be positive integer');
  const inPrice=str('--input-price'),outPrice=str('--output-price');let prices:Prices|undefined;
  if(inPrice!==undefined||outPrice!==undefined){const i=Number(inPrice),o=Number(outPrice);if(!Number.isFinite(i)||!Number.isFinite(o)||i<0||o<0)throw Error('Supply both nonnegative USD-per-million token prices');prices={inputPerMillion:i,outputPerMillion:o};}
  const out=path.resolve(str('--out')??path.join(os.homedir(),'.proofrun','benchmark-results',new Date().toISOString().replace(/[:.]/g,'-')));fs.mkdirSync(out,{recursive:true,mode:0o700});
  const lock=path.join(out,'benchmark.lock');fs.writeFileSync(lock,JSON.stringify({pid:process.pid,host:os.hostname()}),{flag:'wx',mode:0o600});
  try{
    const metadata={version:2,imageId,suiteHash:suiteHash(selected),suite,limit,caseIds:selected.map(c=>c.id),config,modelId:model.id,prices:prices??null};
    const file=path.join(out,'ledger.json');let ledger:{metadata:typeof metadata;requestsStarted:number;entries:Entry[]};
    if(fs.existsSync(file)){ledger=JSON.parse(fs.readFileSync(file,'utf8'));if(JSON.stringify(ledger.metadata)!==JSON.stringify(metadata))throw Error('Benchmark settings differ; use original settings or new output directory');}
    else{ledger={metadata,requestsStarted:0,entries:[]};atomic(file,ledger);}
    const report=()=>saveReport(out,{...metadata,requestsStarted:ledger.requestsStarted,requestLimit},ledger.entries.flatMap(e=>e.trial?[e.trial]:[]),selected,prices);
    // Count requests durably before dispatch, globally across all pairs. On a pause, rerun with a
    // larger total request ceiling. Provider errors are not silently retried or counted as solves.
    const boundedModel:Model={id:model.id,canRequest(){if(ledger.requestsStarted>=requestLimit)throw Error('Global request ceiling reached; resume with a larger --max-requests');},async complete(messages){this.canRequest?.();ledger.requestsStarted++;atomic(file,ledger);return model.complete(messages);}};
    console.error(`Output: ${out}; ${limit*2} trials; total provider-request ceiling ${requestLimit}; already used ${ledger.requestsStarted}.`);
    for(const [i,c] of selected.entries()){
      const order:Mode[]=i%2===0?['ungated','gate']:['gate','ungated'];
      for(const mode of order){
        let entry=ledger.entries.find(e=>e.caseId===c.id&&e.mode===mode);if(entry?.trial)continue;
        if(!entry&&ledger.requestsStarted>=requestLimit){report();throw Error('Global request ceiling reached; increase --max-requests to resume');}
        if(!entry){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-case-'));try{createFixture(dir,c);const runDir=createRun({repo:dir,task:c.task,mode,config,modelId:model.id},path.join(out,'runs'));entry={caseId:c.id,mode,runDir,createdAt:Date.now()};ledger.entries.push(entry);atomic(file,ledger);}finally{fs.rmSync(dir,{recursive:true,force:true});}}
        console.error(`[${i+1}/${limit}] ${c.id} ${mode}`);
        let summary;try{summary=await runAgent(entry.runDir,boundedModel,runner,async()=>true,line=>console.error(`  ${line}`));}catch(e){report();throw e;}
        const hidden=await scoreHidden(summary.worktree,c.hidden,runner);if(hidden.infrastructureError){report();throw Error(`Hidden scorer infrastructure error on ${c.id}; no trial committed. Fix and resume.`);}
        entry.trial={caseId:c.id,mode,runDir:entry.runDir,summary,hidden,wallMs:Date.now()-entry.createdAt};atomic(file,ledger);report();console.error(`  ${summary.verdict}; hidden ${hidden.passed?'PASS':'FAIL'}`);
      }
    }
    console.log(JSON.stringify(report(),null,2));
  }finally{fs.unlinkSync(lock);}
}
main().catch(e=>{console.error(`Benchmark: ${e instanceof Error?e.message:String(e)}`);process.exitCode=1;});
