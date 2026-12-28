import type { Message, Model, ModelReply } from './types.ts';
export type ModelOptions={baseUrl:string;apiKey:string;model:string;timeoutMs?:number;temperature?:number|null;maxOutputTokens?:number;tokenParameter?:'max_tokens'|'max_completion_tokens'};
async function boundedJson(response:Response,maxBytes=2*1024*1024):Promise<unknown>{
  const reader=response.body?.getReader();if(!reader)throw Error('Model response has no body');
  const chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){await reader.cancel();throw Error('Model response exceeds size limit');}chunks.push(value);}}
  finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export class ModelHttpError extends Error {
  readonly status:number; readonly retryAfterMs?:number;
  constructor(status:number,retryAfter:string|null=null){
    super(`Model HTTP ${status}; check endpoint, credentials, quota, model support.`);this.name='ModelHttpError';this.status=status;
    if(retryAfter!==null){const ms=/^\d+(?:\.\d+)?$/.test(retryAfter.trim())?Number(retryAfter)*1000:Date.parse(retryAfter)-Date.now();if(Number.isFinite(ms))this.retryAfterMs=Math.max(0,Math.ceil(ms));}
  }
}
export class OpenAICompatibleModel implements Model {
  id:string; endpoint:string; apiKey:string; model:string; timeoutMs:number; temperature:number|null; maxOutputTokens:number;tokenParameter:'max_tokens'|'max_completion_tokens';
  constructor(opts:ModelOptions){
    this.endpoint=opts.baseUrl.replace(/\/+$/,'')+'/chat/completions';
    const u=new URL(this.endpoint);if(u.username||u.password||u.search||u.hash)throw Error('Model URL cannot contain credentials, query or fragment');
    if(u.protocol!=='https:' && !(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('Use HTTPS or localhost HTTP for model API');
    if(!opts.model||opts.model.length>200)throw Error('Invalid model ID');
    this.apiKey=opts.apiKey;this.model=opts.model;this.timeoutMs=opts.timeoutMs??120000;this.temperature=opts.temperature===undefined?0:opts.temperature;
    this.maxOutputTokens=opts.maxOutputTokens??4096;this.tokenParameter=opts.tokenParameter??'max_tokens';
    if(!Number.isInteger(this.timeoutMs)||this.timeoutMs<1000||this.timeoutMs>600000)throw Error('Invalid API timeout');
    if(this.temperature!==null&&(!Number.isFinite(this.temperature)||this.temperature<0||this.temperature>2))throw Error('Invalid temperature');
    if(!Number.isInteger(this.maxOutputTokens)||this.maxOutputTokens<256||this.maxOutputTokens>32768)throw Error('Invalid model output token limit');
    if(!['max_tokens','max_completion_tokens'].includes(this.tokenParameter))throw Error('Invalid token parameter');
    // Resume/benchmark identity includes all sampling knobs, but never credentials.
    this.id=`openai-compatible:${u.origin}${u.pathname}:${opts.model}:temp=${this.temperature}:output=${this.maxOutputTokens}:${this.tokenParameter}`;
  }
  async complete(messages:Message[]):Promise<ModelReply>{
    const headers:Record<string,string>={'Content-Type':'application/json'};if(this.apiKey)headers.Authorization=`Bearer ${this.apiKey}`;
    const body={model:this.model,messages,[this.tokenParameter]:this.maxOutputTokens,...(this.temperature===null?{}:{temperature:this.temperature})};
    const response=await fetch(this.endpoint,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});
    if(!response.ok){await response.body?.cancel();throw new ModelHttpError(response.status,response.headers.get('retry-after'));}
    const result=await boundedJson(response) as any;const text=result.choices?.[0]?.message?.content;
    if(typeof text!=='string'||!text.trim())throw Error('Model returned no text action');
    const token=(x:unknown)=>Number.isSafeInteger(x)&&Number(x)>=0?Number(x):undefined;
    return{text,inputTokens:token(result.usage?.prompt_tokens),outputTokens:token(result.usage?.completion_tokens)};
  }
}
export function modelFromEnv(modelName?:string):OpenAICompatibleModel{
  const model=modelName??process.env.PROOFRUN_MODEL;if(!model)throw Error('Set PROOFRUN_MODEL or pass --model NAME');
  const baseUrl=process.env.PROOFRUN_BASE_URL??'https://api.openai.com/v1';const apiKey=process.env.PROOFRUN_API_KEY??process.env.OPENAI_API_KEY??'';
  if(!apiKey&&!/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/.test(baseUrl))throw Error('Set PROOFRUN_API_KEY (or OPENAI_API_KEY)');
  return new OpenAICompatibleModel({model,baseUrl,apiKey,temperature:process.env.PROOFRUN_TEMPERATURE==='omit'?null:Number(process.env.PROOFRUN_TEMPERATURE??0),maxOutputTokens:Number(process.env.PROOFRUN_MAX_OUTPUT_TOKENS??4096),tokenParameter:(process.env.PROOFRUN_TOKEN_PARAMETER??'max_tokens') as ModelOptions['tokenParameter']});
}
