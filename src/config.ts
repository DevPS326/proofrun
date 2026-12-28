import { readFileSync } from 'node:fs';
import type { Config } from './types.ts';
export const DEFAULT_CONFIG: Config = {
  editable: ['src/'], test: ['node', '--test', '--test-reporter=tap', 'test/public.test.mjs'],
  repro: ['node', '--test', '--test-reporter=tap', '{repro}'], dockerImage: 'node:24-alpine',
  timeoutMs: 15000, maxSteps: 20, maxOutputChars: 18000, reproductionMode: 'script', maxTokens: 2000000,
};
function integer(v: unknown, min: number, max: number, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw Error(`${name} must be an integer in [${min}, ${max}]`);
  return v;
}
function strings(v: unknown, name: string): string[] {
  if (!Array.isArray(v) || !v.length || v.some(x => typeof x !== 'string' || !x || x.includes('\0'))) throw Error(`${name} must be a nonempty string array`);
  return v;
}
export function validateConfig(raw: Partial<Config>): Config {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Config must be an object');
  for (const k of Object.keys(raw)) if (!(k in DEFAULT_CONFIG)) throw Error(`Unknown configuration key: ${k}`);
  const c = { ...DEFAULT_CONFIG, ...raw };
  const editable = strings(c.editable,'editable');
  for (const p of editable) {
    if (p.startsWith('/') || p.includes('\\') || p.split('/').some(x => x === '..' || x === '.') || !/^[a-zA-Z0-9_./-]+$/.test(p) || p.startsWith('.')) throw Error(`Unsafe editable prefix: ${p}`);
  }
  const test = strings(c.test, 'test'), repro = strings(c.repro, 'repro');
  if (repro.filter(x=>x === '{repro}').length !== 1) throw Error('repro must include exactly one {repro} argument');
  if (test.includes('{repro}')) throw Error('test command must not include {repro}');
  if (typeof c.dockerImage !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]*$/.test(c.dockerImage)) throw Error('Invalid Docker image');
  if(!['script','declarative'].includes(c.reproductionMode))throw Error('Invalid reproductionMode');
  return { editable, test, repro, reproductionMode:c.reproductionMode, maxTokens:integer(c.maxTokens,1,100000000,'maxTokens'), dockerImage:c.dockerImage, timeoutMs:integer(c.timeoutMs,1000,300000,'timeoutMs'), maxSteps:integer(c.maxSteps,1,200,'maxSteps'), maxOutputChars:integer(c.maxOutputChars,2000,100000,'maxOutputChars') };
}
export function loadConfig(path?: string): Config { return validateConfig(path ? JSON.parse(readFileSync(path,'utf8')) : {}); }
