import fs from 'node:fs';
import path from 'node:path';
import {CASES} from '../benchmark/cases.ts';
import {validateFixture,suiteHash} from '../benchmark/fixture.ts';
import {localFixtureRunner} from '../test/local-runner.ts';
// No untrusted/model-authored code is executed here; this is restricted to bundled fixtures.
const results=[];for(let i=0;i<CASES.length;i+=8)results.push(...await Promise.all(CASES.slice(i,i+8).map(c=>validateFixture(c,localFixtureRunner))));
const audit={kind:'authored-fixture-validation-not-model-benchmark',node:process.version,suiteHash:suiteHash(CASES),cases:CASES.length,hiddenChecks:CASES.reduce((n,c)=>n+c.hidden.length,0),valid:results.filter(r=>r.valid).length,results};
const target=path.resolve(process.argv[2]??'validation/fixture-audit.json');fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(audit,null,2)+'\n');console.log(`${audit.valid}/${audit.cases} valid; ${audit.hiddenChecks} hidden checks; ${target}`);if(audit.valid!==audit.cases)process.exitCode=1;
