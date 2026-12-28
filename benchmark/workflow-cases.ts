import type { BugCase, Example } from './cases.ts';
const ex=(args:unknown[],expected:unknown):Example=>({args,expected});
function workflow(id:string,category:string,task:string,entry:string,module:string,buggy:string,reference:string,pub:Example[],hidden:Example[]):BugCase {
  const common={'src/solution.mjs':entry};return{id,category,task,buggy:'',reference:'',public:pub,hidden,files:{buggy:{...common,[`src/${module}.mjs`]:buggy},reference:{...common,[`src/${module}.mjs`]:reference}}};
}
const payment=`export function settle(events){const seen=new Set(),totals={},result=[];for(const e of events){const key=KEY;if(seen.has(key)){result.push('duplicate');continue;}seen.add(key);totals[e.account]=(totals[e.account]??0)+e.amount;result.push('charged');}return{result,totals};}`;
const cache=`export class Cache{items=new Map();set(k,v,t,ttl){this.items.set(k,{v,expires:t+ttl});}get(k,t){const hit=this.items.get(k);if(!hit||hit.expires OP t){this.items.delete(k);return null;}return hit.v;}}`;
const pager=`export function page(rows,cursor,limit){const sorted=[...rows].sort((a,b)=>a.ts-b.ts||a.id.localeCompare(b.id));const matching=cursor?sorted.filter(r=>FILTER):sorted;return matching.slice(0,limit).map(r=>r.id);}`;
const reserveRef=`export function reserve(stock,items){const needed={};for(const item of items)needed[item.sku]=(needed[item.sku]??0)+item.qty;for(const [sku,n] of Object.entries(needed))if((stock[sku]??0)<n)return false;for(const [sku,n] of Object.entries(needed))stock[sku]-=n;return true;}`;
const auth=`export function allowed(user,resource){return RULE;}`;
const webhook=`export function apply(events){const states={};for(const e of events){const old=states[e.id];if(CHECK)continue;states[e.id]={version:e.version,status:e.status};}return states;}`;
const limiter=`export class Limiter{constructor(limit,window){this.limit=limit;this.window=window;this.times=new Map();}accept(user,t){const recent=(this.times.get(user)??[]).filter(x=>x OP t-this.window);const ok=recent.length<this.limit;if(ok)recent.push(t);this.times.set(user,recent);return ok;}}`;
const queue=`export function run(jobs,maxAttempts){return jobs.map(j=>{let attempts=0;for(const outcome of j.outcomes){if(attempts OP maxAttempts)break;attempts++;if(outcome==='ok')return{id:j.id,status:'done',attempts};}return{id:j.id,status:attempts>=maxAttempts?'dead':'pending',attempts};});}`;
const book=`export function transfer(b,from,to,amount){CHANGE}`;
const invoice=`export function calculate(items,coupon,taxRate){const subtotal=items.reduce((n,i)=>n+i.price*i.qty,0);const discount=Math.min(subtotal,coupon);const taxable=subtotal-discount;const tax=Math.round(BASE*taxRate/100);return{subtotal,discount,tax,total:taxable+tax};}`;
export const WORKFLOW_CASES:BugCase[]=[
workflow('W01','workflow','Payment idempotency keys are scoped to account. Charge the first event per (account,key); later events with that pair are duplicates. Return result statuses and account totals.',
`import {settle} from './ledger.mjs';export const solve=(events)=>settle(events);`,'ledger',payment.replace('KEY','e.key'),payment.replace('KEY','JSON.stringify([e.account,e.key])'),
[ex([[{account:'a',key:'x',amount:5},{account:'a',key:'y',amount:4}]],{result:['charged','charged'],totals:{a:9}})],
[ex([[{account:'a',key:'x',amount:5},{account:'b',key:'x',amount:4}]],{result:['charged','charged'],totals:{a:5,b:4}}),ex([[{account:'a',key:'x',amount:5},{account:'a',key:'x',amount:10},{account:'b',key:'x',amount:8}]],{result:['charged','duplicate','charged'],totals:{a:5,b:8}}),ex([[]],{result:[],totals:{}})]),
workflow('W02','workflow','Cache entries expire at exactly written timestamp + TTL. Each operation is set(key,value,time,ttl) or get(key,time); return get results in order, null for expired/missing keys.',
`import {Cache} from './cache.mjs';export const solve=ops=>{const c=new Cache(),out=[];for(const [kind,...args] of ops){if(kind==='set')c.set(...args);else out.push(c.get(...args));}return out;};`,'cache',cache.replace('OP','<'),cache.replace('OP','<='),
[ex([[['set','a',8,0,10],['get','a',5]]],[8])],
[ex([[['set','a',8,0,10],['get','a',10],['get','a',11]]],[null,null]),ex([[['set','a',0,5,0],['get','a',5]]],[null]),ex([[['set','a',1,0,3],['set','a',2,2,3],['get','a',3],['get','a',5]]],[2,null])]),
workflow('W03','workflow','Paginate rows by ascending (ts,id) and return IDs after an exclusive cursor {ts,id}, limited to limit rows. Rows sharing a timestamp must not be skipped.',
`import {page} from './pagination.mjs';export const solve=(rows,cursor,limit)=>page(rows,cursor,limit);`,'pagination',pager.replace('FILTER','r.ts>cursor.ts'),pager.replace('FILTER','r.ts>cursor.ts||(r.ts===cursor.ts&&r.id.localeCompare(cursor.id)>0)'),
[ex([[{id:'b',ts:2},{id:'a',ts:1}],{id:'a',ts:1},2],['b'])],
[ex([[{id:'c',ts:1},{id:'a',ts:1},{id:'b',ts:1}],{id:'a',ts:1},2],['b','c']),ex([[{id:'b',ts:2},{id:'a',ts:1},{id:'c',ts:2}],{id:'b',ts:2},2],['c']),ex([[{id:'b',ts:1},{id:'a',ts:1}],null,1],['a'])]),
workflow('W04','workflow','Reserve an entire order atomically. If any SKU quantity is unavailable, reject without changing any stock. Multiple lines for the same SKU must be aggregated. Return each order status and final stock.',
`import {reserve} from './inventory.mjs';export const solve=(stock,orders)=>{const copy={...stock};const accepted=orders.map(items=>reserve(copy,items));return{accepted,stock:copy};};`,'inventory',`export function reserve(stock,items){for(const i of items){if((stock[i.sku]??0)<i.qty)return false;stock[i.sku]-=i.qty;}return true;}`,reserveRef,
[ex([{a:5,b:5},[[{sku:'a',qty:2},{sku:'b',qty:3}]]],{accepted:[true],stock:{a:3,b:2}})],
[ex([{a:4,b:1},[[{sku:'a',qty:3},{sku:'b',qty:2}]]],{accepted:[false],stock:{a:4,b:1}}),ex([{a:5},[[{sku:'a',qty:3},{sku:'a',qty:3}],[{sku:'a',qty:5}]]],{accepted:[false,true],stock:{a:0}}),ex([{a:3},[[{sku:'z',qty:1}],[{sku:'a',qty:1}]]],{accepted:[false,true],stock:{a:2}})]),
workflow('W05','workflow','Allow access only inside the same tenant, and then only for administrators or the resource owner. Evaluate each request {user,resource}; return Boolean results.',
`import {allowed} from './permissions.mjs';export const solve=requests=>requests.map(x=>allowed(x.user,x.resource));`,'permissions',auth.replace('RULE',"user.role==='admin'||(user.tenant===resource.tenant&&user.id===resource.owner)"),auth.replace('RULE',"user.tenant===resource.tenant&&(user.role==='admin'||user.id===resource.owner)"),
[ex([[{user:{tenant:'a',id:1,role:'admin'},resource:{tenant:'a',owner:2}}]],[true])],
[ex([[{user:{tenant:'a',id:1,role:'admin'},resource:{tenant:'b',owner:1}}]],[false]),ex([[{user:{tenant:'b',id:1,role:'member'},resource:{tenant:'a',owner:1}},{user:{tenant:'a',id:1,role:'member'},resource:{tenant:'a',owner:1}}]],[false,true]),ex([[{user:{tenant:'a',id:3,role:'member'},resource:{tenant:'a',owner:2}}]],[false])]),
workflow('W06','workflow','Webhooks can arrive out of order. Keep the highest version for each subscription ID; ignore events with version less than or equal to the already stored version. Return final subscription states.',
`import {apply} from './webhooks.mjs';export const solve=events=>apply(events);`,'webhooks',webhook.replace('CHECK','false'),webhook.replace('CHECK','old&&e.version<=old.version'),
[ex([[{id:'a',version:1,status:'active'},{id:'a',version:2,status:'cancelled'}]],{a:{version:2,status:'cancelled'}})],
[ex([[{id:'a',version:3,status:'active'},{id:'a',version:1,status:'cancelled'}]],{a:{version:3,status:'active'}}),ex([[{id:'a',version:1,status:'active'},{id:'a',version:1,status:'cancelled'},{id:'b',version:1,status:'active'}]],{a:{version:1,status:'active'},b:{version:1,status:'active'}}),ex([[]],{})]),
workflow('W07','workflow','Sliding-window rate limiter for each user. Permit up to limit accepted requests in interval (t-window,t], using nondecreasing timestamps; denied requests do not consume quota. Return decisions.',
`import {Limiter} from './limiter.mjs';export const solve=(limit,window,reqs)=>{const l=new Limiter(limit,window);return reqs.map(([u,t])=>l.accept(u,t));};`,'limiter',limiter.replace('OP','>='),limiter.replace('OP','>'),
[ex([2,10,[['a',0],['a',1],['a',2],['b',2]]],[true,true,false,true])],
[ex([1,10,[['a',0],['a',10],['a',11]]],[true,true,false]),ex([2,5,[['a',1],['a',2],['a',5],['a',6],['a',7]]],[true,true,false,true,true]),ex([1,5,[['a',0],['b',0],['a',5],['b',5]]],[true,true,true,true])]),
workflow('W08','workflow','Retry queue: maxAttempts includes the initial attempt. Process each job outcomes in order; stop on ok or exactly maxAttempts failures. Return done, dead (budget exhausted) or pending, with attempt counts.',
`import {run} from './retry.mjs';export const solve=(jobs,maxAttempts)=>run(jobs,maxAttempts);`,'retry',queue.replace('OP','>'),queue.replace('OP','>='),
[ex([[{id:'x',outcomes:['fail','ok']}],3],[{id:'x',status:'done',attempts:2}])],
[ex([[{id:'x',outcomes:['fail','fail','ok']}],2],[{id:'x',status:'dead',attempts:2}]),ex([[{id:'x',outcomes:['fail','ok']},{id:'y',outcomes:['ok']}],1],[{id:'x',status:'dead',attempts:1},{id:'y',status:'done',attempts:1}]),ex([[{id:'x',outcomes:['fail']}],3],[{id:'x',status:'pending',attempts:1}])]),
workflow('W09','workflow','Transfers must be atomic. Existing accounts are supplied; reject positive-amount transfers if source balance is insufficient, without changing either balance. Return decisions and final balances.',
`import {transfer} from './ledger.mjs';export const solve=(balances,txns)=>{const copy={...balances};return{accepted:txns.map(([f,t,a])=>transfer(copy,f,t,a)),balances:copy};};`,'ledger',book.replace('CHANGE','b[from]-=amount;if(b[from]<0)return false;b[to]+=amount;return true;'),book.replace('CHANGE','if(b[from]<amount)return false;b[from]-=amount;b[to]+=amount;return true;'),
[ex([{a:10,b:0},[['a','b',3]]],{accepted:[true],balances:{a:7,b:3}})],
[ex([{a:2,b:5},[['a','b',4]]],{accepted:[false],balances:{a:2,b:5}}),ex([{a:3,b:0},[['a','b',5],['a','b',3]]],{accepted:[false,true],balances:{a:0,b:3}}),ex([{a:3,b:4},[['a','b',3],['b','a',2]]],{accepted:[true,true],balances:{a:2,b:5}})]),
workflow('W10','workflow','Calculate integer-cent invoice subtotal, flat coupon discount capped at subtotal, then tax rounded to nearest cent on post-discount taxable amount. Return subtotal, discount, tax and total.',
`import {calculate} from './invoice.mjs';export const solve=(items,coupon,taxRate)=>calculate(items,coupon,taxRate);`,'invoice',invoice.replace('BASE','subtotal'),invoice.replace('BASE','taxable'),
[ex([[{price:100,qty:2}],0,10],{subtotal:200,discount:0,tax:20,total:220})],
[ex([[{price:100,qty:2}],50,10],{subtotal:200,discount:50,tax:15,total:165}),ex([[{price:100,qty:1}],150,18],{subtotal:100,discount:100,tax:0,total:0}),ex([[{price:33,qty:3},{price:50,qty:1}],20,5],{subtotal:149,discount:20,tax:6,total:135})]),
];
