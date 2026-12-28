import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyTree, hash, manifest, manifestHash, protectedChanges, REPRO_FILE } from './workspace.ts';
import type { Config, Evidence, GateResult, Runner, RunResult } from './types.ts';

// Node's TAP summary is required rather than relying on exit code alone.
export function classify(result:RunResult, command:string[]):Evidence {
  const e:Evidence={outcome:'unknown',command,result};
  if(!/^TAP version 13\s*$/m.test(result.output)||result.timedOut||result.error||result.truncated||result.exitCode===null||![0,1].includes(result.exitCode))return e;
  const read=(key:string)=>{const hits=[...result.output.matchAll(new RegExp(`^# ${key} (\\d+)\\s*$`,'gm'))];return hits.length===1?Number(hits[0][1]):NaN;};
  const counts={tests:read('tests'),passed:read('pass'),failed:read('fail'),cancelled:read('cancelled'),skipped:read('skipped'),todo:read('todo')};e.counts=counts;
  if(Object.values(counts).some(n=>!Number.isFinite(n))||counts.tests<1||counts.tests!==counts.passed+counts.failed+counts.cancelled+counts.skipped+counts.todo||counts.cancelled||counts.skipped||counts.todo)return e;
  if(result.exitCode===0&&counts.failed===0&&counts.passed===counts.tests)e.outcome='pass';
  // Require an assertion failure, not syntax/import errors or runner startup failures.
  if(result.exitCode===1&&counts.failed>0&&[...result.output.matchAll(/^\s+code: ['"]ERR_ASSERTION['"]\s*$/gm)].length===counts.failed)e.outcome='fail';
  return e;
}
export class VerificationGate {
  baseline:string; worktree:string; config:Config; runner:Runner; baselineDigest:string;
  constructor(baseline:string,worktree:string,config:Config,runner:Runner,baselineDigest=manifestHash(baseline)){this.baseline=baseline;this.worktree=worktree;this.config=config;this.runner=runner;this.baselineDigest=baselineDigest;}
  integrity():string|null{
    if(manifestHash(this.baseline)!==this.baselineDigest)return 'Immutable baseline changed';
    const changed=protectedChanges(manifest(this.baseline),manifest(this.worktree),this.config.editable);return changed.length?`Protected files changed: ${changed.join(', ')}`:null;
  }
  async reproTest(root:string,content:string):Promise<Evidence>{
    if(typeof content!=='string'||!content.trim()||Buffer.byteLength(content)>50000)throw Error('Reproduction must be nonempty and <=50 KB');
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-repro-'));
    try{copyTree(root,path.join(tmp,'repo'));const stage=path.join(tmp,'repo');fs.writeFileSync(path.join(stage,REPRO_FILE),content,{mode:0o644});const cmd=this.config.repro.map(a=>a==='{repro}'?REPRO_FILE:a);return classify(await this.runner.run(stage,cmd),cmd);}finally{fs.rmSync(tmp,{recursive:true,force:true});}
  }
  async baselineRepro(content:string):Promise<Evidence>{const violation=this.integrity();if(violation)throw Error(violation);return this.reproTest(this.baseline,content);}
  async publicTests():Promise<Evidence>{const violation=this.integrity();if(violation)throw Error(violation);return classify(await this.runner.run(this.worktree,this.config.test),this.config.test);}
  async verify(content?:string,frozenHash?:string):Promise<GateResult>{
    try{
      const issue=this.integrity();if(issue)return{verdict:'failed',reason:issue};
      if(!content||!frozenHash)return{verdict:'inconclusive',reason:'No frozen pre-fix failing reproduction'};
      if(hash(content)!==frozenHash)return{verdict:'failed',reason:'Frozen reproduction changed'};
      const workspaceHash=manifestHash(this.worktree), base={reproHash:frozenHash,workspaceHash,baselineHash:this.baselineDigest};
      if(workspaceHash===this.baselineDigest)return{...base,verdict:'failed',reason:'Candidate contains no source changes'};
      const baseline=await this.reproTest(this.baseline,content);
      if(baseline.outcome!=='fail')return{...base,verdict:'inconclusive',reason:'Reproduction did not fail by assertion on the original baseline',baseline};
      const reproduction=await this.reproTest(this.worktree,content);
      if(reproduction.outcome!=='pass')return{...base,verdict:reproduction.outcome==='fail'?'failed':'inconclusive',reason:'Frozen reproduction did not pass on the candidate',baseline,reproduction};
      if(reproduction.counts?.tests!==baseline.counts?.tests)return{...base,verdict:'failed',reason:'Reproduction test count changed',baseline,reproduction};
      const baselineRegression=classify(await this.runner.run(this.baseline,this.config.test),this.config.test);
      if(baselineRegression.outcome==='unknown')return{...base,verdict:'inconclusive',reason:'Original regression test inventory could not be established',baseline,reproduction,baselineRegression};
      const regression=await this.publicTests();
      if(regression.outcome!=='pass')return{...base,verdict:regression.outcome==='fail'?'failed':'inconclusive',reason:'Existing tests did not pass',baseline,reproduction,baselineRegression,regression};
      if(regression.counts?.tests!==baselineRegression.counts?.tests)return{...base,verdict:'failed',reason:'Existing test count changed',baseline,reproduction,baselineRegression,regression};
      const finalIssue=this.integrity();if(finalIssue||manifestHash(this.worktree)!==workspaceHash)return{...base,verdict:'failed',reason:finalIssue??'Candidate changed during verification',baseline,reproduction,baselineRegression,regression};
      return{...base,verdict:'verified',reason:'Same reproduction: assertion fail before, pass after; protected files intact; existing tests pass',baseline,reproduction,baselineRegression,regression};
    }catch(e){return{verdict:'inconclusive',reason:`Verification error: ${String(e)}`};}
  }
}
