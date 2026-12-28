import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadState, withLock, atomic } from './agent.ts';
import { changes, hash, manifestHash, protectedChanges, manifest } from './workspace.ts';
import { VerificationGate } from './gate.ts';
import type { Runner, GateResult } from './types.ts';

function inspect(dir:string){
  const state=loadState(dir),baseline=path.join(dir,'baseline'),worktree=path.join(dir,'worktree');
  if(state.pending)throw Error('Run has a pending action; resume it before auditing');
  if(manifestHash(baseline)!==state.baselineHash||manifestHash(worktree)!==state.worktreeHash)throw Error('Snapshot hashes differ from checkpoint');
  if(protectedChanges(manifest(baseline),manifest(worktree),state.spec.config.editable).length)throw Error('Protected files changed');
  return{state,baseline,worktree};
}
// Re-evaluate durable, accepted evidence from the snapshots without contacting a model.
export async function replayVerification(dirInput:string,runner:Runner):Promise<GateResult>{
  const dir=path.resolve(dirInput),release=withLock(dir);
  try{
    const {state,baseline,worktree}=inspect(dir);
    if(state.summary?.verdict!=='verified'||state.spec.mode!=='gate'||!state.reproduction)throw Error('Only completed gated runs with verified evidence can be replayed');
    if(state.summary.gate?.workspaceHash!==state.worktreeHash||state.summary.gate?.baselineHash!==state.baselineHash)throw Error('Recorded gate hashes differ from snapshots');
    if(hash(state.reproduction.content)!==state.reproduction.hash||state.summary.gate.reproHash!==state.reproduction.hash)throw Error('Reproduction hash mismatch');
    const gate=new VerificationGate(baseline,worktree,state.spec.config,runner,state.baselineHash);
    const result=await gate.verify(state.reproduction.content,state.reproduction.hash);
    atomic(path.join(dir,'replay.json'),{at:new Date().toISOString(),...result});return result;
  }finally{release();}
}
function createPatchUnlocked(dir:string):string{
  inspect(dir);
  let diff:string;
  try{diff=execFileSync('git',['-c','core.quotepath=false','-c','core.autocrlf=false','diff','--no-index','--no-ext-diff','--no-color','--no-renames','--binary','--','baseline','worktree'],{cwd:dir,encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});}
  catch(e:any){if(e.status!==1||typeof e.stdout!=='string')throw Error('Git diff failed; Git must be installed');diff=e.stdout;}
  // Normalize prefixes in metadata only; do not modify lines of program content.
  let inHeader=false;
  return diff.split('\n').map(line=>{if(line.startsWith('diff --git '))inHeader=true;else if(line.startsWith('@@')||line==='GIT binary patch')inHeader=false;return inHeader&&/^(diff --git |--- |\+\+\+ |Binary files )/.test(line)?line.replace(/([ab])\/(?:baseline|worktree)\//g,'$1/'):line;}).join('\n');
}
export function createPatch(dirInput:string):string {const dir=path.resolve(dirInput),release=withLock(dir);try{return createPatchUnlocked(dir);}finally{release();}}
export function exportEvidence(dirInput:string,outInput:string):{bundle:string;files:string[]}{
  const dir=path.resolve(dirInput),requested=path.resolve(outInput),release=withLock(dir);
  try{
    let ancestor=requested;while(!fs.existsSync(ancestor)){const next=path.dirname(ancestor);if(next===ancestor)break;ancestor=next;}
    const out=path.resolve(fs.realpathSync(ancestor),path.relative(ancestor,requested));
    const {state,baseline,worktree}=inspect(dir);
    if(!state.summary)throw Error('Run has not completed');
    if(out===dir||out.startsWith(dir+path.sep)||out===state.spec.repo||out.startsWith(state.spec.repo+path.sep))throw Error('Export must be outside run directory and original repository');
    if(fs.existsSync(out))throw Error('Export directory already exists');
    const patch=createPatchUnlocked(dir), files=['candidate.patch','evidence.json','changes.json'];
    fs.mkdirSync(out,{recursive:true,mode:0o700});
    try{
      fs.writeFileSync(path.join(out,'candidate.patch'),patch,{mode:0o600});
      atomic(path.join(out,'changes.json'),changes(baseline,worktree));
      atomic(path.join(out,'evidence.json'),{schema:1,runId:state.runId,modelId:state.spec.modelId,mode:state.spec.mode,config:state.spec.config,summary:state.summary,baselineHash:state.baselineHash,worktreeHash:state.worktreeHash,reproduction:state.reproduction?.content,reproductionHash:state.reproduction?.hash,patchHash:hash(patch),note:'Evidence is scoped to tested behavior, not proof of general functional correctness.'});
      return{bundle:out,files};
    }catch(e){fs.rmSync(out,{recursive:true,force:true});throw e;}
  }finally{release();}
}
