import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { copyTree, hash } from '../src/workspace.ts';
import type { BugCase, Example } from './cases.ts';
import type { Runner } from '../src/types.ts';
import { classify } from '../src/gate.ts';
export const PUBLIC_COMMAND=['node','--test','--test-reporter=tap','test/public.test.mjs'];
export function createFixture(root:string,c:BugCase,variant:'buggy'|'reference'='buggy'){
  fs.mkdirSync(path.join(root,'src'),{recursive:true});fs.mkdirSync(path.join(root,'test'),{recursive:true});
  if(c.files){for(const [name,content] of Object.entries(c.files[variant])){const p=path.join(root,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,content);}}else fs.writeFileSync(path.join(root,'src','solution.mjs'),`export const solve = ${variant==='buggy'?c.buggy:c.reference};\n`);
  fs.writeFileSync(path.join(root,'test','public.test.mjs'),`import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport {solve} from '../src/solution.mjs';\nconst examples=${JSON.stringify(c.public)};\nfor(const [i,x] of examples.entries())test('existing public case '+i,()=>assert.deepEqual(JSON.parse(JSON.stringify(solve(...x.args))),x.expected));\n`);
  fs.writeFileSync(path.join(root,'README.md'),`# Repair exercise\n\n${c.task}\n\nThe public entry point is exported as solve from src/solution.mjs. Existing tests use Node's built-in test runner. Inspect the supporting source modules.\n`);
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({private:true,type:'module',scripts:{test:'node --test test/public.test.mjs'}},null,2));
}
const SCORER_SCRIPT=`import {solve} from './src/solution.mjs';\nconst inputs=JSON.parse(process.argv[2]);\nconst output=[];\nfor(const args of inputs){try{const value=await solve(...args);output.push({ok:true,value});}catch{output.push({ok:false});}}\nprocess.stdout.write(JSON.stringify(output));\n`;
export type HiddenScore={passed:boolean;passedChecks:number;totalChecks:number;infrastructureError:boolean;reason:string};
// Hidden expectations remain in the host scorer; only input arguments are passed to the isolated candidate.
// This file is injected into a temporary grading copy AFTER the agent has terminated.
export async function scoreHidden(root:string,examples:Example[],runner:Runner):Promise<HiddenScore>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-hidden-'));const totalChecks=examples.length;
  try{
    const stage=path.join(tmp,'repo');copyTree(root,stage);
    const file='.proofrun-private-scorer.mjs';if(fs.existsSync(path.join(stage,file)))return{passed:false,passedChecks:0,totalChecks,infrastructureError:false,reason:'Reserved scorer filename collision'};
    fs.writeFileSync(path.join(stage,file),SCORER_SCRIPT);
    const result=await runner.run(stage,['node',file,JSON.stringify(examples.map(x=>x.args))]);
    if(result.error||[125,126,127].includes(result.exitCode??-1))return{passed:false,passedChecks:0,totalChecks,infrastructureError:true,reason:'Scorer infrastructure failed'};
    if(result.timedOut||result.exitCode!==0||result.truncated)return{passed:false,passedChecks:0,totalChecks,infrastructureError:false,reason:'Candidate timed out, crashed or exceeded output cap'};
    let actual:any;try{actual=JSON.parse(result.output)}catch{return{passed:false,passedChecks:0,totalChecks,infrastructureError:false,reason:'Candidate did not return valid JSON'}}
    if(!Array.isArray(actual)||actual.length!==examples.length)return{passed:false,passedChecks:0,totalChecks,infrastructureError:false,reason:'Candidate returned wrong output shape'};
    const passedChecks=examples.filter((x,i)=>actual[i]?.ok===true&&isDeepStrictEqual(actual[i].value,x.expected)).length;
    return{passed:passedChecks===totalChecks,passedChecks,totalChecks,infrastructureError:false,reason:passedChecks===totalChecks?'All hidden checks passed':'Hidden checks failed'};
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
export async function validateFixture(c:BugCase,runner:Runner):Promise<{id:string;valid:boolean;detail:string}>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'proofrun-fixture-'));try{
    const a=path.join(tmp,'buggy'),b=path.join(tmp,'reference');createFixture(a,c,'buggy');createFixture(b,c,'reference');
    const pubA=classify(await runner.run(a,PUBLIC_COMMAND),PUBLIC_COMMAND),pubB=classify(await runner.run(b,PUBLIC_COMMAND),PUBLIC_COMMAND);
    const hiddenA=await scoreHidden(a,c.hidden,runner),hiddenB=await scoreHidden(b,c.hidden,runner);
    const valid=pubA.outcome==='pass'&&pubB.outcome==='pass'&&!hiddenA.passed&&!hiddenA.infrastructureError&&hiddenB.passed;
    return{id:c.id,valid,detail:`public buggy=${pubA.outcome}, public reference=${pubB.outcome}, hidden buggy=${hiddenA.passedChecks}/${hiddenA.totalChecks}, hidden reference=${hiddenB.passedChecks}/${hiddenB.totalChecks}`};
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
export function suiteHash(cases:BugCase[]):string{return hash(JSON.stringify(cases));}
