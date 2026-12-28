import {relative, safePath} from './workspace.ts';
import fs from 'node:fs';
import type {Action} from './types.ts';
type ReproAction=Extract<Action,{type:'reproduce_cases'}>;
export function validateCases(action:ReproAction):void {
  relative(action.module);
  if(!/\.(?:[cm]?js|[cm]?ts)$/.test(action.module))throw Error('Reproduction module must be JavaScript or TypeScript');
  if(typeof action.export!=='string'||!/^[a-zA-Z_$][\w$]{0,79}$/.test(action.export))throw Error('Invalid export name');
  if(!Array.isArray(action.cases)||action.cases.length<1||action.cases.length>8)throw Error('Provide 1–8 declarative assertions');
  for(const item of action.cases){if(!item||typeof item!=='object'||!Array.isArray(item.args)||!Object.hasOwn(item,'expected')||Object.keys(item).some(k=>!['args','expected'].includes(k)))throw Error('Each case needs only args and expected');}
  if(Buffer.byteLength(JSON.stringify(action.cases))>20000)throw Error('Reproduction cases too large');
}
// The model cannot author executable test code in declarative mode. It can only supply
// a specific module, exported function, input args and expected JSON outputs.
export function generateReproduction(action:ReproAction,baseline:string):string {
  validateCases(action);const source=safePath(baseline,action.module);
  if(!fs.statSync(source).isFile())throw Error('Module not found in original repository');
  return `import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport * as namespace from ${JSON.stringify('./'+action.module)};\nconst target=namespace[${JSON.stringify(action.export)}];\nif(typeof target!=='function')throw Error('Expected exported function');\nconst cases=JSON.parse(${JSON.stringify(JSON.stringify(action.cases))});\nfor(const [i,c] of cases.entries())test('proofrun assertion '+i,async()=>{const value=await target(...c.args);assert.deepEqual(JSON.parse(JSON.stringify(value)),c.expected);});\n`;
}
