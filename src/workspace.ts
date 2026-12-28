import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
const IGNORE = new Set(['.git','node_modules','.proofrun','benchmark-results','.env','.npmrc','.ssh','.aws','.netrc','.pypirc','.git-credentials']);
const MAX_FILE = 1024*1024; const MAX_TREE = 30*1024*1024; const MAX_FILES = 5000;
export const REPRO_FILE = '.proofrun-repro.test.mjs';
export function hash(data: string | Buffer): string { return createHash('sha256').update(data).digest('hex'); }
function included(name: string): boolean { return !IGNORE.has(name) && !name.startsWith('.env.') && !/\.(pem|key|p12|pfx)$/i.test(name); }
export function relative(input: string, allowRoot = false): string {
  if (typeof input !== 'string' || input.includes('\\') || input.includes('\0') || input.startsWith('/') || /^[A-Za-z]:/.test(input)) throw Error('Path must be relative to workspace');
  if (allowRoot && (input === '' || input === '.')) return '';
  if (!input || input.split('/').some(p=>!p || p==='.' || p==='..' || /[:<>|?*"\x00-\x1f]/.test(p) || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p) || !included(p)) || input === REPRO_FILE) throw Error('Disallowed path');
  return input;
}
export function isEditable(rel: string, prefixes: string[]): boolean {
  if (/(^|\/)(__tests__|tests?|specs?|fixtures|snapshots|__snapshots__)(\/|$)/i.test(rel) || /(?:\.test|\.spec|\.snap)\.[^.]+$|\.snap$/i.test(rel)) return false;
  if (/(^|\/)(package(?:-lock)?\.json|(?:tsconfig|jsconfig).*\.json|.*lock(?:\.json|\.yaml)?|(?:jest|vitest|webpack|vite|babel|eslint|rollup|playwright)\.config\..*|Dockerfile.*|Makefile|\.github|\.gitignore|proofrun\.json)(\/|$)/i.test(rel)) return false;
  return prefixes.some(p=>p.endsWith('/') ? rel.startsWith(p) : rel===p);
}
export function safePath(root: string, rel: string, allowRoot=false): string {
  const clean=relative(rel,allowRoot); let cur=root;
  if (fs.lstatSync(root).isSymbolicLink()) throw Error('Symlink root rejected');
  for (const part of clean.split('/').filter(Boolean)) { cur=path.join(cur,part); if (fs.existsSync(cur) || (()=>{try{return fs.lstatSync(cur).isSymbolicLink()}catch{return false}})()) { const st=fs.lstatSync(cur); if(st.isSymbolicLink() || (!st.isFile()&&!st.isDirectory())) throw Error('Symlink/special file rejected'); } }
  return cur;
}
export function copyTree(from: string, to: string): void {
  const source=path.resolve(from), dest=path.resolve(to);
  if (dest===source || dest.startsWith(source+path.sep)) throw Error('Output must be outside input tree');
  if (!fs.lstatSync(source).isDirectory() || fs.lstatSync(source).isSymbolicLink()) throw Error('Repository must be a real directory');
  fs.mkdirSync(dest,{recursive:true}); let bytes=0, count=0;
  function walk(a:string,b:string){
    for(const name of fs.readdirSync(a).sort()){
      if(!included(name)) continue;
      if(name===REPRO_FILE) throw Error(`Reserved filename found: ${name}`);
      const src=path.join(a,name), dst=path.join(b,name), s=fs.lstatSync(src);
      if(s.isSymbolicLink() || (!s.isDirectory()&&!s.isFile())) throw Error(`Unsupported symlink/special file: ${src}`);
      if(s.isDirectory()){fs.mkdirSync(dst,{recursive:true,mode:0o755});walk(src,dst);}
      else {bytes+=s.size; count++; if(s.size>MAX_FILE || bytes>MAX_TREE || count>MAX_FILES) throw Error('Repository exceeds snapshot size limits');fs.copyFileSync(src,dst);fs.chmodSync(dst,s.mode&0o111?0o755:0o644);}
    }
  }
  walk(source,dest);
}
export function manifest(root:string): Record<string,string> {
  const out:Record<string,string>=Object.create(null); let count=0, bytes=0;
  function scan(dir:string,prefix:string){for(const name of fs.readdirSync(dir).sort()) {const rel=prefix+name,p=path.join(dir,name),s=fs.lstatSync(p);if(s.isSymbolicLink()||(!s.isFile()&&!s.isDirectory()))throw Error(`Unexpected symlink/special file: ${rel}`); if(s.isDirectory())scan(p,rel+'/');else{count++;bytes+=s.size;if(count>MAX_FILES||bytes>MAX_TREE||s.size>MAX_FILE)throw Error('Workspace exceeds limits'); out[rel]=hash(fs.readFileSync(p));}}}
  scan(root,'');return Object.fromEntries(Object.entries(out).sort(([a],[b])=>a.localeCompare(b)));
}
export function hashManifest(entries:Record<string,string>):string {return hash(JSON.stringify(Object.fromEntries(Object.entries(entries).sort(([a],[b])=>a.localeCompare(b)))));}
export function manifestHash(root:string):string {return hashManifest(manifest(root));}
export function protectedChanges(baseline:Record<string,string>, current:Record<string,string>, editable:string[]):string[]{
  return [...new Set([...Object.keys(baseline),...Object.keys(current)])].filter(k=>!isEditable(k,editable) && baseline[k]!==current[k]);
}
export function listFiles(root:string, input=''):string[]{const prefix=relative(input,true);if(prefix)safePath(root,prefix);return Object.keys(manifest(root)).filter(f=>!prefix||f===prefix||f.startsWith(prefix+'/'));}
export function readLines(root:string, file:string, start=1,end=start+149):string {
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end-start>300)throw Error('Invalid line range (max 301 lines)');
  const bytes=fs.readFileSync(safePath(root,file));if(bytes.includes(0))throw Error('Binary file not readable');
  return bytes.toString('utf8').split(/\r?\n/).slice(start-1,end).map((s,i)=>`${start+i}: ${s}`).join('\n').slice(0,18000);
}
export function searchFiles(root:string,query:string):string{
  if(typeof query!=='string'||!query||query.length>300)throw Error('Search query must be 1–300 characters');
  const matches:string[]=[]; for(const f of listFiles(root)){const b=fs.readFileSync(safePath(root,f));if(b.includes(0))continue;for(const [i,l] of b.toString('utf8').split(/\r?\n/).entries()){if(l.toLowerCase().includes(query.toLowerCase())){matches.push(`${f}:${i+1}: ${l.slice(0,400)}`);if(matches.length===80)return matches.join('\n');}}}return matches.join('\n')||'No matches';
}
export function writeFile(root:string,rel:string,content:string,editable:string[]):void{
  relative(rel);if(!isEditable(rel,editable))throw Error(`Protected path: ${rel}`);if(typeof content!=='string'||Buffer.byteLength(content)>MAX_FILE)throw Error('File content too large');
  const p=safePath(root,rel); fs.mkdirSync(path.dirname(p),{recursive:true});
  // Commit replacement atomically; keep the temporary file outside the worktree for crash recovery.
  const temp=path.join(path.dirname(root),'.proofrun-write-'+randomUUID());
  const mode=fs.existsSync(p)?fs.statSync(p).mode&0o777:0o644;
  try{fs.writeFileSync(temp,content,{flag:'wx',mode});fs.chmodSync(temp,mode);fs.renameSync(temp,p);}finally{fs.rmSync(temp,{force:true});}
}

export function replaceExactly(root:string,rel:string,old:string,replacement:string):string {
  if(!old)throw Error('Edit requires nonempty old text');
  const p=safePath(root,rel), raw=fs.readFileSync(p);
  if(raw.includes(0))throw Error('Binary file not editable');
  const text=raw.toString('utf8'), first=text.indexOf(old);
  if(first<0)throw Error('Old text not found; read file first');
  if(text.indexOf(old,first+1)>=0)throw Error('Old text is ambiguous; include more context');
  return text.slice(0,first)+replacement+text.slice(first+old.length);
}
export function expectedWriteHash(root:string,rel:string,content:string,editable:string[]):string {
  relative(rel);if(!isEditable(rel,editable))throw Error(`Protected path: ${rel}`);
  safePath(root,rel);if(Buffer.byteLength(content)>MAX_FILE)throw Error('File content too large');
  return hashManifest({...manifest(root),[rel]:hash(content)});
}
export function changes(baseline:string,worktree:string){
  const a=manifest(baseline),b=manifest(worktree);return [...new Set([...Object.keys(a),...Object.keys(b)])].sort().filter(p=>a[p]!==b[p]).map(p=>({path:p,kind:!a[p]?'added':!b[p]?'deleted':'modified',before:a[p]??null,after:b[p]??null}));
}
