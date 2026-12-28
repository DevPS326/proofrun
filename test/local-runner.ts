import { runProcess } from '../src/sandbox.ts';
import type { Runner } from '../src/types.ts';
export const localFixtureRunner:Runner={run(root,command){return runProcess(command[0],command.slice(1),{cwd:root,timeoutMs:5000,maxOutputChars:30000,env:{PATH:process.env.PATH,HOME:root,CI:'1',...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot,ComSpec:process.env.ComSpec,PATHEXT:process.env.PATHEXT}: {})}});}};
