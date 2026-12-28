// Deterministic smoke test: a scripted model repairs an authored example in real Docker.
// This is not a model benchmark or a result for the resume.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRun, runAgent } from '../src/agent.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { DockerRunner } from '../src/sandbox.ts';
import type { Action, Model } from '../src/types.ts';
const repo=fileURLToPath(new URL('./example-repo/',import.meta.url));
const fix=`export function clamp(n,low,high){return Math.max(low,Math.min(n,high));}\n`;
const repro=`import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport {clamp} from './src/solution.mjs';\ntest('clamps lower limit',()=>assert.equal(clamp(-5,0,10),0));\n`;
const actions:Action[]=[{type:'list'},{type:'read',path:'src/solution.mjs'},{type:'reproduce_cases',module:'src/solution.mjs',export:'clamp',cases:[{args:[-5,0,10],expected:0}]},{type:'write',path:'src/solution.mjs',content:fix},{type:'test'},{type:'finish',summary:'Clamp both upper and lower bounds'}];
let index=0;const model:Model={id:'scripted-demo',async complete(){if(!actions[index])throw Error('Demo script exhausted');return{text:JSON.stringify(actions[index++]),inputTokens:0,outputTokens:0};}};
const runner=new DockerRunner(DEFAULT_CONFIG);const imageId=await runner.ready();const config={...DEFAULT_CONFIG,dockerImage:imageId,reproductionMode:'declarative' as const};
const dir=createRun({repo,task:'Fix clamp below lower bound',config,mode:'gate',modelId:model.id},path.join(os.homedir(),'.proofrun','demo-runs'));
console.error(`Demo run: ${dir}`);const summary=await runAgent(dir,model,runner,async()=>true,line=>console.error(line));console.log(JSON.stringify(summary,null,2));if(summary.verdict!=='verified')process.exitCode=1;
