import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
// Node 24's type stripping transforms the CLI into normal JS for installation.
// Source files remain the canonical TypeScript implementation; this is not a type checker.
fs.rmSync('dist',{recursive:true,force:true});fs.mkdirSync('dist');
for(const name of fs.readdirSync('src').filter(name=>name.endsWith('.ts'))){
  const input=fs.readFileSync(path.join('src',name),'utf8');
  const js=stripTypeScriptTypes(input,{mode:'strip'}).replace(/(from\s+['"]\.\/[^'"]+)\.ts(['"])/g,'$1.mjs$2');
  fs.writeFileSync(path.join('dist',name.replace(/\.ts$/,'.mjs')),js);
}
fs.chmodSync('dist/cli.mjs',0o755);
