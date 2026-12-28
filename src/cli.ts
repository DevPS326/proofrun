#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createRun, readRunSpec, runAgent, loadState } from './agent.ts';
import { loadConfig, validateConfig } from './config.ts';
import { modelFromEnv } from './model.ts';
import { DockerRunner } from './sandbox.ts';
import { createPatch, exportEvidence, replayVerification } from './audit.ts';
import type { Mode } from './types.ts';
const usage=`ProofRun — evidence-gated coding agent (Node 24+)

  proofrun run --repo PATH --task "description" [--config PATH] [--model NAME]
               [--mode gate|ungated] [--steps N] [--out DIR] [--yes]
  proofrun resume RUN_DIR [--model NAME] [--yes]
  proofrun status RUN_DIR
  proofrun diff RUN_DIR
  proofrun verify RUN_DIR
  proofrun export RUN_DIR --out DIRECTORY
  proofrun doctor [--config PATH]

Environment: PROOFRUN_MODEL, PROOFRUN_BASE_URL, PROOFRUN_API_KEY (or OPENAI_API_KEY).
Docker is required; pull the configured image first (default node:24-alpine).
The original repository is never modified. --yes pre-authorizes edits and sandbox tests.
Model API receives selected source and tool outputs. Do not run on confidential repos without approval.
`;
function parse(args:string[]):Record<string,string|boolean>{const out:Record<string,string|boolean>={};for(let i=0;i<args.length;i++){const key=args[i];if(!key.startsWith('--')||key in out)throw Error(`Unexpected or duplicate argument ${key}`);if(key==='--yes'){out[key]=true;continue;}if(!['--repo','--task','--config','--model','--mode','--steps','--out'].includes(key)||!args[i+1]||args[i+1].startsWith('--'))throw Error(`Unknown option or missing value: ${key}`);out[key]=args[++i];}return out;}
async function main(){
  const [command,...args]=process.argv.slice(2);if(!command||['help','--help','-h'].includes(command)){console.log(usage);return;}
  if(command==='status'){if(args.length!==1)throw Error('status requires one run directory');const dir=path.resolve(args[0]);const state=JSON.parse(fs.readFileSync(path.join(dir,'state.json'),'utf8'));console.log(JSON.stringify(state.summary??{task:state.spec.task,mode:state.spec.mode,steps:state.steps,usage:state.usage,pending:!!state.pending,worktree:path.join(dir,'worktree'),verdict:'in progress'},null,2));return;}
  if(command==='doctor'){const options=parse(args);if(Object.keys(options).some(k=>k!=='--config'))throw Error('doctor accepts only --config');const config=loadConfig(options['--config'] as string|undefined);const runner=new DockerRunner(config);const imageId=await runner.ready();console.log(JSON.stringify({node:process.version,dockerImage:config.dockerImage,imageId,modelConfigured:!!process.env.PROOFRUN_MODEL,apiKeyConfigured:!!(process.env.PROOFRUN_API_KEY||process.env.OPENAI_API_KEY)},null,2));return;}
  if(command==='diff'){if(args.length!==1)throw Error('diff requires one run directory');process.stdout.write(createPatch(args[0]));return;}
  if(command==='export'){if(args.length!==3||args[1]!=='--out')throw Error('export requires RUN_DIR --out DIRECTORY');console.log(JSON.stringify(exportEvidence(args[0],args[2]),null,2));return;}
  if(command==='verify'){if(args.length!==1)throw Error('verify requires one run directory');const dir=path.resolve(args[0]),state=loadState(dir),runner=new DockerRunner(state.spec.config);await runner.ready();const result=await replayVerification(dir,runner);console.log(JSON.stringify(result,null,2));if(result.verdict!=='verified')process.exitCode=2;return;}
  if(!['run','resume'].includes(command))throw Error('Unknown command; use --help');
  const options=parse(command==='resume'?args.slice(1):args);const str=(k:string)=>typeof options[k]==='string'?options[k] as string:undefined;
  if(command==='resume'&&Object.keys(options).some(k=>!['--model','--yes'].includes(k)))throw Error('resume accepts only --model and --yes');
  if(!options['--yes']&&(!stdin.isTTY||!stdout.isTTY))throw Error('Interactive permissions require a terminal; use --yes to pre-authorize');
  const rl=options['--yes']?null:readline.createInterface({input:stdin,output:stdout});
  try{const approve=async(s:string)=>options['--yes']===true||/^y(?:es)?$/i.test((await rl!.question(`${s}? [y/N] `)).trim());
    const model=modelFromEnv(str('--model'));let dir:string;let config;
    if(command==='resume'){if(!args[0]||args[0].startsWith('--'))throw Error('resume requires run directory');dir=path.resolve(args[0]);config=readRunSpec(dir).config;if(!await approve('Resume sending selected source and test output to the configured model API'))throw Error('Resume not approved');}
    else{const repo=str('--repo'),task=str('--task');if(!repo||!task)throw Error('run requires --repo and --task');config=loadConfig(str('--config'));if(str('--steps'))config=validateConfig({...config,maxSteps:Number(str('--steps'))});const mode=(str('--mode')??'gate') as Mode;
      if(!await approve('Send selected repository source and test output to the configured model API; create isolated run'))throw Error('Run not approved');
      const runner=new DockerRunner(config);config={...config,dockerImage:await runner.ready()};dir=createRun({repo,task,mode,config,modelId:model.id},str('--out')??path.join(os.homedir(),'.proofrun','runs'));}
    const runner=new DockerRunner(config);await runner.ready();console.error(`Run: ${dir}`);
    const result=await runAgent(dir,model,runner,approve,line=>console.error(line));console.log(JSON.stringify(result,null,2));if(!['verified','claimed'].includes(result.verdict))process.exitCode=2;
  }finally{rl?.close();}
}
main().catch(e=>{console.error(`ProofRun: ${e instanceof Error?e.message:String(e)}`);process.exitCode=1;});
