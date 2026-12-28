import { CASES } from './cases.ts';
import { validateFixture, suiteHash } from './fixture.ts';
import { DockerRunner } from '../src/sandbox.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
const runner=new DockerRunner(DEFAULT_CONFIG);
await runner.ready();
let failures=0;for(const c of CASES){const result=await validateFixture(c,runner);console.log(result);if(!result.valid)failures++;}
console.log(JSON.stringify({cases:CASES.length,valid:CASES.length-failures,suiteHash:suiteHash(CASES)}));if(failures)process.exitCode=1;
