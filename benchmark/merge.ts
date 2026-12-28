import fs from 'node:fs';
import path from 'node:path';
import { CASES } from './cases.ts';
import { suiteHash } from './fixture.ts';
import { selectCases,saveReport } from './report.ts';
import type { Trial,Prices } from './metrics.ts';
export type ShardLedger={metadata:Record<string,any>;requestsStarted:number;providerRetries:unknown[];sourceRevisions?:unknown[];entries:Array<{caseId:string;mode:string;trial?:Trial}>};
const canonical=(m:Record<string,any>)=>{const {offset,limit,caseIds,suiteHash,...common}=m;return JSON.stringify(common);};
export function mergeLedgers(ledgers:ShardLedger[]){
  const cases=selectCases(CASES,50),byId=new Map(cases.map(c=>[c.id,c]));
  if(ledgers.length!==5)throw Error('Expected exactly five shard ledgers');
  const common=canonical(ledgers[0].metadata),seen=new Set<string>(),trials:Trial[]=[];let requestsStarted=0;
  const base=ledgers[0].metadata;if(!base.sourceCommit||!base.backend||base.suite!=='all')throw Error('Missing frozen source/backend identity');
  for(const l of ledgers){
    const m=l.metadata,ids=m.caseIds as string[];if(canonical(m)!==common||m.limit!==10||!Array.isArray(ids)||ids.length!==10||l.sourceRevisions?.length)throw Error('Incompatible or migrated shard metadata');
    const selected=selectCases(CASES,10,'all',m.offset??0);if(JSON.stringify(ids)!==JSON.stringify(selected.map(c=>c.id))||m.suiteHash!==suiteHash(selected))throw Error('Shard fixture hash or case order mismatch');
    if(l.entries.length!==20||!Number.isSafeInteger(l.requestsStarted)||l.requestsStarted<0)throw Error('Incomplete shard');
    const local=new Set<string>();let counted=0;
    for(const e of l.entries){const t=e.trial,k=`${e.caseId}:${e.mode}`;if(!ids.includes(e.caseId)||!byId.has(e.caseId)||!['gate','ungated'].includes(e.mode)||local.has(k)||seen.has(k)||!t||t.caseId!==e.caseId||t.mode!==e.mode||t.summary.mode!==e.mode||t.hidden.infrastructureError||t.hidden.totalChecks!==byId.get(e.caseId)!.hidden.length||t.hidden.passed!==(t.hidden.passedChecks===t.hidden.totalChecks))throw Error('Missing, duplicate or invalid trial in shard');local.add(k);seen.add(k);counted+=t.summary.usage.requests;trials.push(t);}
    if(counted!==l.requestsStarted)throw Error('Shard provider request accounting mismatch');requestsStarted+=l.requestsStarted;
  }
  if(seen.size!==100||!cases.every(c=>seen.has(`${c.id}:gate`)&&seen.has(`${c.id}:ungated`)))throw Error('Incomplete 50-pair coverage');
  const {offset,limit,caseIds,suiteHash:oldHash,...settings}=base;
  const metadata:Record<string,unknown>={...settings,limit:50,caseIds:cases.map(c=>c.id),suiteHash:suiteHash(cases),requestsStarted,requestLimit:50*2*base.config.maxSteps,providerRetries:ledgers.flatMap(l=>l.providerRetries),shards:ledgers.map(l=>({offset:l.metadata.offset??0,caseIds:l.metadata.caseIds,suiteHash:l.metadata.suiteHash,requestsStarted:l.requestsStarted}))};
  return{metadata,trials,cases,prices:base.prices as Prices|undefined};
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
  const root=path.resolve(process.argv[2]??''),out=path.resolve(process.argv[3]??'');if(root===out||!process.argv[3])throw Error('Usage: node benchmark/merge.ts SHARDS_DIRECTORY OUTPUT_DIRECTORY');
  const dirs=fs.readdirSync(root).filter(n=>/^proofrun-local-shard-[0-4]$/.test(n)).sort();const ledgers=dirs.map(n=>JSON.parse(fs.readFileSync(path.join(root,n,'ledger.json'),'utf8')) as ShardLedger);const merged=mergeLedgers(ledgers);fs.mkdirSync(out,{recursive:true});const report=saveReport(out,merged.metadata,merged.trials,merged.cases,merged.prices);if(!report.complete||report.completedTrials!==100)throw Error('Full comparison is not complete');fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({sourceCommit:merged.metadata.sourceCommit,backend:merged.metadata.backend,shards:merged.metadata.shards,completedTrials:report.completedTrials,sourceRun:process.env.GITHUB_RUN_ID??null},null,2)+'\n');console.log(JSON.stringify(report,null,2));
}
