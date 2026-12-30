'use strict';
// Build-time only. Query a trusted local installation in a scratch Blood package.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const compiler = process.argv[2] || process.env.BLOOD_COMPILER || 'blood';
const cwd = fs.mkdtempSync(path.join(process.env.BLOOD_BUILD_TEMP || os.tmpdir(), 'blood-index-'));
fs.writeFileSync(path.join(cwd, 'package.blood'), 'Package { name: "completion_index", version: "0.1.0", entry: "completion_index.main" }\n');
fs.writeFileSync(path.join(cwd, 'main.blood'), 'namespace completion_index\npub fn main() {}\n');
const run = (...args) => execFileSync(compiler, args, {cwd,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024});
const version = run('--version').match(/blood ([^\s]+)/)[1];
const items = JSON.parse(run('map','--docs','std.*','--json')).sigs;
const records = new Map();
const fields = {};
const clean = s => s.replace(/\s+/g,' ').trim();
for (const item of items) {
  if(item.kind==='impl' || item.visibility!=='pub' || !item.name.startsWith('std.')) continue;
  records.set(item.name,{name:item.name,kind:item.kind,sig:clean(item.sig),doc:clean(item.doc||'')});
}

// 'map' lists services themselves but omits their operations, variants and fields.
const types = [...records.values()].filter(r=>['service','struct','enum'].includes(r.kind));
function enrich(item) {
  const rec = records.get(item.name);
  if(!rec) return;
  const lines=item.text.split(/\r?\n/);
  if (lines.some(l=>/^@prelude\b/.test(l))) rec.prelude=true;
  let docs=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(/^    \/\/\/(?!\/)/.test(line)){docs.push(line.slice(7).trim());continue;}
    if(/^    @/.test(line))continue;
    const doc=clean(docs.join(' ')).split(/\.\s/)[0].replace(/\.$/,'');
    docs=[];
    if(!/^    \S/.test(line))continue;
    if(rec.kind==='service'){
      const m=line.match(/^    (?:pub )?(?:unsafe )?fn ([A-Za-z_]\w*)/);
      if(!m) continue;
      let declaration=line.trim();
      for(let j=i+1;j<lines.length && !declaration.includes(')') && /^    (?:    |\))/.test(lines[j]);j++) declaration+=' '+lines[j].trim();
      // Strip bodies of default operations, preserving fails/needs sets.
      declaration=clean(declaration).replace(/;$/,'').replace(/(?<!\b(?:fails|needs|from)) \{.*$/,'').trim();
      const name=rec.name+'.'+m[1];
      const sig=declaration.replace('fn '+m[1],'fn '+name);
      if(!records.has(name)) records.set(name,{name,kind:'operation',sig,doc});
    } else if (rec.kind==='enum'){
      const variant = line.match(/^    (?:pub )?([A-Z]\w*)\b(.*)/);
      if(!variant)continue;
      const name=rec.name+'.'+variant[1];
      let tail=variant[2];
      if(tail.trim()==='{'){
        for(let j=i+1;j<lines.length && !tail.includes('}');j++)
          if(!lines[j].trimStart().startsWith('//')) tail+=' '+lines[j].trim();
      }
      if(!records.has(name))records.set(name,{name,kind:'variant',sig:name+tail.replace(/,$/,''),doc});
    } else {
      const field=line.match(/^    (?:pub )?([A-Za-z_]\w*): (.+)/);
      if(field)(fields[rec.name]??=[]).push({name:field[1],kind:'field',sig:field[1]+': '+field[2].replace(/,$/,''),doc});
    }
  }
}
for(let i=0;i<types.length;i+=48) {
  const request=types.slice(i,i+48).map(t=>t.name);
  const result=JSON.parse(run('show','--json',...request));
  if(result.count!==request.length)throw Error('Incomplete type batch at '+i);
  result.items.forEach(enrich);
}
const data={version,symbols:[...records.values()].sort((a,b)=>a.name.localeCompare(b.name,'en')),fields};
for(const key of ['std.sys.Stdio.write_out','std.sys.Fs.read_text','std.json.encode','std.Option.Some'])if(!records.has(key))throw Error('Missing '+key);
if(records.has('std.sys.Stdio.write_out_progress'))throw Error('Private operation exposed');
const root=__dirname;
fs.writeFileSync(path.join(root,'stdlib.json'),JSON.stringify(data)+'\n');
console.log(version,data.symbols.length,'symbols,',Object.values(fields).flat().length,'fields');
