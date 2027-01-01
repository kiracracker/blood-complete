'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {project,plan}=require('./tasks'),{help}=require('./help');
const {analyze}=require('./model'),lib=require('./catalog');
test('all indexed functions have a signature explanation and an example',()=>{
  let count=0;
  for(const entry of lib.data.symbols.filter(e=>['fn','operation'].includes(e.kind))){
    const result=help({entry});
    assert.ok(result.description&&result.code.includes('('),entry.name);
    count++;
  }
  assert.ok(count>=6103);
});
test('service bindings expose correct calls and field names',()=>{
 const text='struct Color {\n r:u8\n g:u8\n b:u8\n a:u8\n}\nextern service Media {\n fn load(path:std.ffi.CStr) -> i32 = "media_load"\n}\nMedia.load';
 const m=analyze(text),s=m.at(text.length-1);
 assert.equal(help(s).code,'Media.load(c"Hello")');
 assert.doesNotMatch(s.entry.sig,/=/);
 assert.equal(m.types.get('Color').fields.size,4);
});
test('local documentation and receiver calls',()=>{
 const text='struct Player { score:u64 }\n/// Shows the score\nfn Player.show(p:Player) -> u64 {p.score}\nlet hero = Player {score:5}\nhero.show';
 const h=help(analyze(text).at(text.length-1));
 assert.match(h.description,/Shows the score/);assert.equal(h.code,'hero.show()');
});
test('nearest project and workspace boundary',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'blood-test-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const dir=path.join(base,'game files');fs.mkdirSync(dir);
 const file=path.join(dir,'sample.blood');
 fs.writeFileSync(path.join(base,'workspace.blood'),'');
 assert.equal(await project(file,dir),undefined);
 assert.equal(await project(file,base),base);
 fs.writeFileSync(path.join(dir,'package.blood'),'');
 assert.equal(await project(file,base),dir);
});
test('arguments stay separate and standalone mode does not guess a build target',()=>{
 const file=path.resolve('demo file.blood'),args=['a b','& whoami'];
 assert.deepEqual(plan('run',file,null,args),['run',file,'--',...args]);
 assert.throws(()=>plan('build',file,null,args));
 assert.deepEqual(plan('run',file,'.',args),['run','--',...args]);
 assert.deepEqual(plan('run',file,'.'),['run']);
 assert.deepEqual(plan('runFile',file,'.'),['run',file]);
 assert.deepEqual(plan('build',file,'.',args),['build']);
 assert.deepEqual(plan('check',file,'.',args),['check']);
 assert.deepEqual(plan('release',file,'.',[]),['build','--release']);
});
