import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Command, Config, RunResult, Runner } from './types.ts';

export function dockerArgs(root:string, command:Command, config:Config, name:string):string[]{
  if(!path.isAbsolute(root)||root.includes(','))throw Error('Sandbox root must be an absolute path without commas');
  if(!command.length)throw Error('Empty command');
  return ['run','--rm','--name',name,'--pull=never','--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--pids-limit=128','--memory=512m','--memory-swap=512m','--cpus=1','--user=65532:65532','--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=64m','--env','HOME=/tmp','--env','CI=1','--mount',`type=bind,source=${root},target=/workspace,readonly`,'--workdir','/workspace','--entrypoint',command[0],config.dockerImage,...command.slice(1)];
}
export async function runProcess(executable:string,args:string[],opts:{cwd?:string;timeoutMs:number;maxOutputChars:number;onTimeout?:()=>void;env?:NodeJS.ProcessEnv}):Promise<RunResult>{
  const started=Date.now();
  return await new Promise(resolve=>{
    let head='',tail='',total=0, timedOut=false, error:string|undefined;
    const cap=opts.maxOutputChars, half=Math.floor(cap/2);
    let child;try{child=spawn(executable,args,{cwd:opts.cwd,env:opts.env,stdio:['ignore','pipe','pipe'],shell:false});}catch(e){resolve({exitCode:null,timedOut:false,output:'',error:String(e),durationMs:Date.now()-started});return;}
    function add(chunk:Buffer){const s=chunk.toString();total+=s.length;const missing=Math.max(0,half-head.length);head+=s.slice(0,missing);tail=(tail+s.slice(missing)).slice(-half);}
    child.stdout.on('data',add);child.stderr.on('data',add);
    child.on('error',e=>{error=e.message;});
    const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');try{opts.onTimeout?.();}catch{}},opts.timeoutMs);
    child.on('close',code=>{clearTimeout(timer);resolve({exitCode:code,timedOut,output:head+(total>cap?'\n[output truncated]\n':'')+tail,error,truncated:total>cap,durationMs:Date.now()-started});});
  });
}
export class DockerRunner implements Runner {
  config:Config; imageId?:string;
  constructor(config:Config){this.config=config;}
  async ready():Promise<string>{
    const result=await runProcess('docker',['image','inspect','--format','{{.Id}}',this.config.dockerImage],{timeoutMs:10000,maxOutputChars:4000});
    if(result.exitCode!==0||result.error)throw Error(`Docker unavailable or image missing. Start Docker and run docker pull ${this.config.dockerImage}. ${result.error??result.output.slice(-500)}`);
    const id=result.output.trim();if(!/^sha256:[a-f0-9]{64}$/.test(id))throw Error('Docker returned an unexpected image identifier');this.imageId=id;return id;
  }
  async run(root:string,command:Command):Promise<RunResult>{
    const name=`proofrun-${randomUUID()}`;
    const cleanup=()=>{spawnSync('docker',['rm','-f',name],{stdio:'ignore',timeout:5000});};
    const result=await runProcess('docker',dockerArgs(root,command,{...this.config,dockerImage:this.imageId??this.config.dockerImage},name),{timeoutMs:this.config.timeoutMs,maxOutputChars:this.config.maxOutputChars,onTimeout:cleanup});
    if(result.timedOut || result.error || result.exitCode===125 || result.exitCode===126 || result.exitCode===127) cleanup();
    return result;
  }
}
