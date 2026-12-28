import type { Mode, RunSummary } from '../src/types.ts';
import type { HiddenScore } from './fixture.ts';
export type Trial={caseId:string;mode:Mode;runDir:string;summary:RunSummary;hidden:HiddenScore;wallMs:number};
export type Prices={inputPerMillion:number;outputPerMillion:number};
export function trialCost(t:Trial,prices?:Prices):number|null{const u=t.summary.usage;return prices&&(u.missingUsage===0||(prices.inputPerMillion===0&&prices.outputPerMillion===0))?(u.inputTokens*prices.inputPerMillion+u.outputTokens*prices.outputPerMillion)/1e6:null;}
export function computeMetrics(trials:Trial[],prices?:Prices){
  const ids=trials.map(t=>`${t.caseId}:${t.mode}`);if(new Set(ids).size!==ids.length)throw Error('Duplicate benchmark trial');
  const paired=new Set(trials.filter(t=>trials.some(u=>u.caseId===t.caseId&&u.mode!==t.mode&&!u.hidden.infrastructureError)&&!t.hidden.infrastructureError).map(t=>t.caseId));
  const results=Object.fromEntries((['ungated','gate'] as const).map(mode=>{
    const records=trials.filter(t=>t.mode===mode&&paired.has(t.caseId));const n=records.length;
    const claims=records.filter(t=>['claimed','verified'].includes(t.summary.verdict));const falseDone=claims.filter(t=>!t.hidden.passed).length;
    const solved=records.filter(t=>t.hidden.passed).length;const trueDone=claims.filter(t=>t.hidden.passed).length;
    const costList=records.map(t=>trialCost(t,prices));const cost=n&&costList.every(x=>x!==null)?costList.reduce<number>((a,b)=>a+(b??0),0):null;
    return [mode,{tasks:n,solved,claims:claims.length,falseDone,trueDone,solveRate:n?solved/n:null,falseDoneRate:claims.length?falseDone/claims.length:null,falseDonePerTask:n?falseDone/n:null,correctDoneRate:n?trueDone/n:null,claimRate:n?claims.length/n:null,totalCostUSD:cost,costPerSolvedUSD:cost!==null&&solved?cost/solved:null,totalModelRequests:records.reduce((s,t)=>s+t.summary.usage.requests,0),totalInputTokens:records.reduce((s,t)=>s+t.summary.usage.inputTokens,0),totalOutputTokens:records.reduce((s,t)=>s+t.summary.usage.outputTokens,0),missingUsageRequests:records.reduce((s,t)=>s+t.summary.usage.missingUsage,0),emptyModelReplies:records.reduce((s,t)=>s+(t.summary.usage.emptyReplies??0),0),totalWallMs:records.reduce((s,t)=>s+t.wallMs,0)}];
  }));
  const pairedOutcomes={bothSolved:0,onlyGateSolved:0,onlyUngatedSolved:0,neitherSolved:0};
  for(const id of paired){const g=trials.find(t=>t.caseId===id&&t.mode==='gate')!.hidden.passed,u=trials.find(t=>t.caseId===id&&t.mode==='ungated')!.hidden.passed;if(g&&u)pairedOutcomes.bothSolved++;else if(g)pairedOutcomes.onlyGateSolved++;else if(u)pairedOutcomes.onlyUngatedSolved++;else pairedOutcomes.neitherSolved++;}
  return{pairedCases:paired.size,completedTrials:trials.length,excludedUnpairedOrInfra:trials.length-2*paired.size,prices:prices??null,metrics:results,pairedOutcomes};
}
