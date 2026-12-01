import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=dirname(dirname(fileURLToPath(import.meta.url))); process.chdir(root);
const win=process.platform==='win32';
function pnpm(args, capture=false) {
  const result=spawnSync(win?'pnpm.cmd':'pnpm',args,{shell:win,stdio:capture?['ignore','pipe','inherit']:'inherit',encoding:'utf8'});
  if(result.error || result.status!==0) throw new Error(`pnpm ${args.join(' ')} failed: ${result.error?.message??result.status}`);
  return result.stdout?.trim();
}
function read(p){return JSON.parse(readFileSync(join(root,p),'utf8'));}
function write(p,v){writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');}
const [major,minor]=process.versions.node.split('.').map(Number);
if(major<22 || (major===22&&minor<18)) throw new Error('Install Node.js 24 LTS (or Node 22.18+).');
const version=pnpm(['--version'],true);
if(!/^10\./.test(version)) throw new Error('Install pnpm 10: npm install --global pnpm@10');
if(['apps/web','apps/mobile'].some(p=>existsSync(join(root,p)))) throw new Error('Web or mobile directory already exists. Refusing to overwrite it. See README recovery instructions.');
const pkg=read('package.json'); pkg.packageManager=`pnpm@${version}`; write('package.json',pkg);
pnpm(['dlx','create-next-app@latest','apps/web','--ts','--eslint','--app','--src-dir','--no-tailwind','--use-pnpm','--skip-install','--disable-git','--yes']);
pnpm(['dlx','create-expo-app@latest','apps/mobile','--template','blank-typescript','--no-install','--yes']);
for(const [app,name] of [['web','@platform/web'],['mobile','@platform/mobile']]){
  const p=`apps/${app}/package.json`; const manifest=read(p); manifest.name=name; manifest.private=true;
  manifest.dependencies={...manifest.dependencies,'@platform/contracts':'workspace:*'};
  manifest.scripts={...manifest.scripts,typecheck:'tsc --noEmit'};
  if(app==='web') manifest.scripts.lint='eslint .';
  delete manifest.packageManager; write(p,manifest);
  // Remove a generated nested repository, never the root repository.
  for(const file of ['.git','pnpm-lock.yaml','package-lock.json','pnpm-workspace.yaml']) { const target=join(root,'apps',app,file); if(existsSync(target)) rmSync(target,{recursive:true,force:true}); }
}
for(const file of ['page.tsx','layout.tsx','globals.css']) copyFileSync(join(root,'templates','web',file),join(root,'apps','web','src','app',file));
copyFileSync(join(root,'templates','web','next.config.ts'),join(root,'apps','web','next.config.ts'));
copyFileSync(join(root,'templates','mobile','App.tsx'),join(root,'apps','mobile','App.tsx'));
writeFileSync(join(root,'apps','web','.env.example'),'NEXT_PUBLIC_API_URL=http://127.0.0.1:4000\n');
writeFileSync(join(root,'apps','mobile','.env.example'),'# Android emulator: http://10.0.2.2:4000\n# Physical device: use your PC LAN IP on a trusted network\nEXPO_PUBLIC_API_URL=http://10.0.2.2:4000\n');
pnpm(['install']); pnpm(['test']);
console.log('Bootstrap complete. Start the API, web and mobile applications in separate terminals. See README.md.');
