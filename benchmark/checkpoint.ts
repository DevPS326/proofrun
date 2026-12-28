export type SourceRevision={from:string;to:string;reason:'operator-approved-infrastructure-only-migration'};
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v);
/** Strict matching by default. An intentional, audited infrastructure-only migration
 * may change the code SHA, but not the fixture, model, config, rates, or budgets. */
export function validateCheckpointMetadata<T extends {sourceCommit:string|null}>(saved:T,current:T,approvedFrom?:string):SourceRevision|undefined{
  if(JSON.stringify(saved)===JSON.stringify(current))return;
  if(!sha(approvedFrom)||!sha(current.sourceCommit)||saved.sourceCommit!==approvedFrom||JSON.stringify({...saved,sourceCommit:current.sourceCommit})!==JSON.stringify(current))throw Error('Benchmark settings differ; use original settings or new output directory');
  return{from:approvedFrom,to:current.sourceCommit,reason:'operator-approved-infrastructure-only-migration'};
}
