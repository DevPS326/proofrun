import fs from 'node:fs';
import path from 'node:path';
import { atomic } from '../src/agent.ts';
import { computeMetrics, trialCost, type Prices, type Trial } from './metrics.ts';
import type { BugCase } from './cases.ts';
const percent=(n:number|null)=>n===null?'n/a':`${(100*n).toFixed(1)}%`;
const money=(n:number|null)=>n===null?'n/a':`$${n.toFixed(5)}`;
const csv=(v:unknown)=>'"'+String(v??'').replace(/"/g,'""')+'"';
export function saveReport(out:string,metadata:Record<string,unknown>,trials:Trial[],selected:BugCase[],prices?:Prices){
  const aggregate=computeMetrics(trials,prices), complete=aggregate.pairedCases===selected.length;
  const categories=Object.fromEntries([...new Set(selected.map(c=>c.category))].map(c=>[c,computeMetrics(trials.filter(t=>selected.find(x=>x.id===t.caseId)?.category===c),prices)]));
  const result={metadata,complete,expectedPairs:selected.length,...aggregate,categories};
  atomic(path.join(out,'report.json'),result);
  const m=result.metrics;
  const md=`# ProofRun paired experiment\n\n${complete?'COMPLETE':'PARTIAL'} — ${result.pairedCases}/${selected.length} completed bug pairs; ${trials.length} trials.\n\n| Metric | Ungated | Gated |\n|---|---:|---:|\n| Tasks | ${m.ungated.tasks} | ${m.gate.tasks} |\n| Solve rate | ${percent(m.ungated.solveRate)} | ${percent(m.gate.solveRate)} |\n| Accepted claims | ${m.ungated.claims} | ${m.gate.claims} |\n| False-done rate (of claims) | ${percent(m.ungated.falseDoneRate)} | ${percent(m.gate.falseDoneRate)} |\n| False-done per task | ${percent(m.ungated.falseDonePerTask)} | ${percent(m.gate.falseDonePerTask)} |\n| Correct-done rate | ${percent(m.ungated.correctDoneRate)} | ${percent(m.gate.correctDoneRate)} |\n| Claim rate | ${percent(m.ungated.claimRate)} | ${percent(m.gate.claimRate)} |\n| Model requests | ${m.ungated.totalModelRequests} | ${m.gate.totalModelRequests} |
| Empty model replies | ${m.ungated.emptyModelReplies} | ${m.gate.emptyModelReplies} |\n| Cost per solved task | ${money(m.ungated.costPerSolvedUSD)} | ${money(m.gate.costPerSolvedUSD)} |\n\nPaired solve outcomes: ${JSON.stringify(result.pairedOutcomes)}.\n\nOnly completed case pairs enter headline metrics. Independent hidden checks score all candidates regardless of accepted claims. This is a synthetic repair benchmark, not proof of production-wide correctness. Null rates mean no denominator or missing data; no reduction is implied.\n`;
  fs.writeFileSync(path.join(out,'report.md'),md,{mode:0o600});
  const fields=['case','category','mode','verdict','hidden_pass','hidden_checks_passed','hidden_checks_total','steps','requests','input_tokens','output_tokens','unknown_usage_requests','empty_model_replies','cost_usd','wall_ms'];
  const rows=trials.map(t=>[t.caseId,selected.find(c=>c.id===t.caseId)?.category,t.mode,t.summary.verdict,t.hidden.passed,t.hidden.passedChecks,t.hidden.totalChecks,t.summary.steps,t.summary.usage.requests,t.summary.usage.inputTokens,t.summary.usage.outputTokens,t.summary.usage.missingUsage,t.summary.usage.emptyReplies??0,trialCost(t,prices),t.wallMs]);
  fs.writeFileSync(path.join(out,'trials.csv'),[fields,...rows].map(r=>r.map(csv).join(',')).join('\n')+'\n',{mode:0o600});
  return result;
}
// Interleave categories for representative small pilots; the complete suite still includes every defect.
export function selectCases(cases:BugCase[],limit:number,suite:'all'|'micro'|'workflow'='all',offset=0):BugCase[]{
  const scoped=cases.filter(c=>suite==='all'||(suite==='workflow'?c.category==='workflow':c.category!=='workflow'));
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||offset+limit>scoped.length)throw Error(`offset and limit must select 1–${scoped.length} cases in ${suite}`);
  const groups=[...new Set(scoped.map(c=>c.category))].map(k=>scoped.filter(c=>c.category===k));const ordered:BugCase[]=[];
  for(let i=0;ordered.length<scoped.length;i++)for(const group of groups)if(group[i])ordered.push(group[i]);
  return ordered.slice(offset,offset+limit);
}
