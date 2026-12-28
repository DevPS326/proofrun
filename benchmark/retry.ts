import { ModelHttpError,ModelTransportError } from '../src/model.ts';
export const RETRY_POLICY={maxRetries:4,maxWaitMs:120_000,baseRateLimitMs:15_000,baseServerMs:3_000} as const;
type Sleep=(ms:number)=>Promise<void>;
const sleep:Sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** Repeat only after a retryable provider response; caller checkpoints before each request.
 * Failed requests remain charged to both trial and global request ceilings. Long quota windows stop. */
export async function retryProvider<T>(run:()=>Promise<T>,onRetry:(e:ModelHttpError|ModelTransportError,delayMs:number,attempt:number)=>void,wait:Sleep=sleep):Promise<T>{
  for(let retry=0;;retry++){
    try{return await run();}catch(e){
      const http=e instanceof ModelHttpError,transport=e instanceof ModelTransportError;
      if((!transport&&(!http||![408,429,500,502,503,504].includes(e.status)))||retry>=RETRY_POLICY.maxRetries)throw e;
      const delay=Math.max((http&&e.status===429?RETRY_POLICY.baseRateLimitMs:RETRY_POLICY.baseServerMs)*2**retry,http?e.retryAfterMs??0:0);
      if(delay>RETRY_POLICY.maxWaitMs)throw e;
      onRetry(e,delay,retry+1);await wait(delay);
    }
  }
}
export function requestPacer(intervalMs:number,clock=()=>Date.now(),wait:Sleep=sleep){
  if(!Number.isSafeInteger(intervalMs)||intervalMs<0||intervalMs>60_000)throw Error('min-request-interval-ms must be an integer between 0 and 60000');
  let previous:number|undefined;
  return async()=>{if(previous!==undefined){const delay=Math.max(0,previous+intervalMs-clock());if(delay)await wait(delay);}previous=clock();};
}
