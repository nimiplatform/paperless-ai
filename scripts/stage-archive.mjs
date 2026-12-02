import path from 'node:path';
import { createRequire } from 'node:module';
import { cp, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

// Lay out the installed, lockfile-selected server packages as ordinary directories.
// Electron runs the service outside ASAR so SQLite, PDFium WASM and worker files keep their layout.
export async function stageArchive(appRoot, directory) {
  const manifest = JSON.parse(await readFile(path.join(appRoot,'package.json'),'utf8'));
  const roots = Object.keys({...manifest.dependencies,...manifest.optionalDependencies})
    .filter(name => !name.startsWith('@nimiplatform/') && !['i18next','@anthropic-ai/sdk','onnxruntime-node','@huggingface/transformers'].includes(name));
  const packages = new Map(), defaults = new Map();
  async function discover(name, from, optional) {
    const candidates = createRequire(path.join(from,'package.json')).resolve.paths(name) || [];
    const file = candidates.map(dir=>path.join(dir,name,'package.json')).find(existsSync);
    if (!file) {
      if (optional) return null;
      throw new Error('Missing archive dependency ' + name + ' from ' + from);
    }
    const source = await realpath(path.dirname(file));
    if (!defaults.has(name)) defaults.set(name,source);
    if (packages.has(source)) return source;
    const deps = new Map();
    packages.set(source,deps);
    const pkg = JSON.parse(await readFile(file,'utf8'));
    for (const key of Object.keys({...pkg.dependencies,...pkg.optionalDependencies,...pkg.peerDependencies})) {
      const optional = key in (pkg.optionalDependencies || {}) || pkg.peerDependenciesMeta?.[key]?.optional === true;
      const child = await discover(key,source,optional);
      if (child) deps.set(key,child);
    }
    return source;
  }
  for (const name of roots) await discover(name,appRoot,false);
  const moduleRoot = path.join(directory,'node_modules');
  const copy = async (name, source, parent, visible) => {
    const target = path.join(parent,name);
    await mkdir(path.dirname(target),{recursive:true});
    await cp(source,target,{recursive:true,dereference:true,filter:entry=>path.basename(entry)!=='node_modules'});
    const local = new Map();
    for (const [key,child] of packages.get(source)) if (visible.get(key)!==child) local.set(key,child);
    const next = new Map([...visible,...local]);
    for (const [key,child] of local) await copy(key,child,path.join(target,'node_modules'),next);
  };
  for (const [name,source] of defaults) await copy(name,source,moduleRoot,defaults);
  for (const part of ['server','shared','public']) await cp(path.join(appRoot,'dist',part),path.join(directory,'dist',part),{recursive:true});
  await writeFile(path.join(directory,'package.json'),JSON.stringify({name:manifest.name,version:manifest.version,type:'module'}));
  for (const name of ['LICENSE','THIRD_PARTY_NOTICES.md']) await cp(path.join(appRoot,name),path.join(directory,name));
}
