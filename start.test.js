'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const {validate,scaffold,header,register}=require('./start');
const {release,download}=require('./toolchain');
const {analyze}=require('./model');
const {collect,lookup}=require('./siblings');
const {complete,signature}=require('./context');
const {indent}=require('./format');
async function temp(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'blood project '));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}
test('scaffold three templates with matching package entry and namespace',async t=>{
  const dir=await temp(t);
  for(const id of ['hello','tests','player']){
    const name='app_'+id;
    const file=await scaffold(dir,name,id);
    const main=await fs.readFile(file,'utf8');
    assert.ok(main.startsWith('namespace '+name+'\n'));
    assert.match(main,/pub fn main\(/);
    assert.equal(main.includes('test "'),id!=='hello');
    assert.ok((await fs.readFile(path.join(dir,name,'package.blood'),'utf8')).includes(name+'.main'));
    await assert.rejects(scaffold(dir,name,'hello'),{code:'EEXIST'});
    assert.equal(await fs.readFile(file,'utf8'),main);
  }
});
test('reject traversal, reserved names and executable injection',async t=>{
  const dir=await temp(t);
  for(const name of ['..','ab/c','foo\\bar','a"b','fn','nul','aux','std','9x','bad name','test','x'.repeat(64)]){
    assert.ok(validate(name),name);
    await assert.rejects(scaffold(dir,name,'hello'));
  }
  assert.deepEqual(await fs.readdir(dir),[]);
});
test('guarded header imports prototypes and reports skipped callbacks',()=>{
  const draft=header('#ifndef PAINT_H\r\n#define PAINT_H\r\n#include <stdint.h>\r\nvoid Paint(uint32_t color);\nvoid Callback(void (*fn)());\n#endif // PAINT_H','PaintLib');
  assert.deepEqual(draft.symbols,['Paint']);assert.equal(draft.skipped.length,1);
  assert.match(draft.content,/fn paint\(color: u32\)/);
  assert.ok(header('#pragma once\nint Init(void);','Lib').symbols.length);
});
test('reject conditional ABI decisions, macro code, packing and oversized data',()=>{
  for(const s of ['#define A 3\nvoid Go(void);','#if X\nvoid Go(void);\n#endif','#pragma pack(1)\nint F(void);','x'.repeat(100001),'\0','extern "C" { int Bar(void); }'])
    assert.throws(()=>header(s,'Lib'));
});
test('pinned release URLs cover known platforms and refuse unknown targets',()=>{
  for(const [p,a] of [['win32','x64'],['darwin','arm64'],['linux','arm64'],['linux','x64']]){
    const r=release(p,a);assert.match(r.hash,/^[0-9a-f]{64}$/);
    assert.ok(r.url.endsWith('/v'+r.version+'/'+r.name));
  }
  assert.equal(release('win32','arm64'),undefined);
});
test('multi-chunk download verifies bytes and rejects corruption or cancellation',async t=>{
  const d=await temp(t),file=n=>path.join(d,n);
  const info={url:'https://example.invalid/',hash:createHash('sha256').update('1234').digest('hex')};
  const request=async()=>({ok:true,body:[Buffer.from('12'),Buffer.from('34')]});
  const c=new AbortController();
  await download(info,file('ok'),c.signal,()=>{},request);
  assert.equal(await fs.readFile(file('ok'),'utf8'),'1234');
  await assert.rejects(download({...info,hash:'x'},file('bad'),c.signal,()=>{},request),/checksum/);
  c.abort();await assert.rejects(download(info,file('abort'),c.signal,()=>{},request),{name:'AbortError'});
});
test('indent preserves multiline strings and ignores delimiters in comments',()=>{
  const opts={insertSpaces:true,tabSize:2};
  const text='fn main() {\r\nlet a = """hello\r\n  }\r\nend"""\r\n// }\r\n  }';
  assert.deepEqual(indent(text,opts),[{line:1,length:0,after:'  '},{line:4,length:0,after:'  '},{line:5,length:2,after:''}]);
  assert.deepEqual(indent('fn main(){\nlet x = 3\n',opts),[]);
  assert.deepEqual(indent('fn main(){\nhello()\n}',{insertSpaces:false}),[{line:1,length:0,after:'\t'}]);
});
function document(name,code){
  return {uri:{scheme:'file',fsPath:path.resolve(name)},languageId:'blood',m:analyze(code)};
}
test('siblings supply completion, signatures, extern calls and definition targets',()=>{
  const prefix='namespace myapp\nfn main() { ';
  const peer=document('peer.blood','namespace myapp\npub fn sum(a:u32,b:u32) -> u32 { a+b }\nextern service Audio { fn play() = "Play" }');
  const doc=document('main.blood',prefix);
  const peers=collect(doc,[peer],d=>d.m);
  assert.equal(complete(prefix+'su',undefined,{peers}).find(x=>x.label==='sum').document,peer);
  assert.equal(signature(prefix+'sum(1,',undefined,{peers}).active,1);
  assert.equal(complete(prefix+'Audio.',undefined,{peers})[0].entry.native,'Play');
  assert.equal(lookup(analyze(prefix+'Audio.play'),prefix.length+10,peers).document,peer);
  assert.equal(complete(prefix+'// Audio.',undefined,{peers}).length,0);
});
test('siblings respect ambiguous, closed, shadowed and unrelated declarations',()=>{
  const doc=document('main.blood','namespace app\nfn f() {}');
  const src='namespace app\nfn f() {} fn g() {}';
  const peers=collect(doc,[document('one.blood',src),document('two.blood',src),document('x/three.blood','namespace app\nfn extra() {}'),
    document('four.blood','namespace unrelated\nfn wrong() {}'),{...document('five.blood','namespace app\nfn gone() {}'),isClosed:true}],d=>d.m);
  assert.equal(peers.size,0);
});
test('Welcome scripts use a nonce, allowlisted buttons, correct trust and no remote content',()=>{
  const html=require('./welcome').render(),sent=[],elements=new Map(),events={};
  const buttons=[...html.matchAll(/data-action="(\w+)"/g)].map(([,action])=>({dataset:{action}}));
  const document={querySelectorAll:()=>buttons,querySelector:q=>buttons.find(b=>q.includes('"'+b.dataset.action+'"')),
    getElementById:id=>{if(!elements.has(id))elements.set(id,{});return elements.get(id);}};
  const script=html.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/);
  assert.ok(html.includes("script-src 'nonce-"+script[1]+"'"));
  assert.doesNotMatch(html,/src="https?:/);
  vm.runInNewContext(script[2],{document,window:{addEventListener:(k,f)=>events[k]=f},acquireVsCodeApi:()=>({postMessage:x=>sent.push(x)})});
  const status=(trusted,file='')=>events.message({data:{type:'status',trusted,file,version:'0.0.30'}});
  status(false);assert.ok(buttons.filter(b=>/Compiler/.test(b.dataset.action)).every(b=>b.hidden));
  status(true);assert.equal(document.querySelector('"installCompiler"').hidden,false);
  status(true,'/bin/blood');assert.equal(document.querySelector('"checkCompiler"').hidden,false);
  buttons.forEach(btn=>btn.onclick());
  assert.deepEqual(sent,['ready','newProject','playground','importHeader','library','checkCompiler','chooseCompiler','installCompiler']);
});
test('restricted mode never spawns or installs a compiler',async()=>{
  const map={},errors=[],idle=()=>({dispose(){}});
  register({commands:{registerCommand:(n,f)=>{map[n]=f;return idle();}},workspace:{isTrusted:false,onDidChangeConfiguration:idle,onDidGrantWorkspaceTrust:idle},window:{showErrorMessage:s=>errors.push(s)}},{subscriptions:[]});
  for(const cmd of ['chooseCompiler','installCompiler','checkCompiler'])await map['bloodComplete.'+cmd]();
  assert.equal(errors.length,3);assert.ok(errors.every(s=>s.includes('trusted')));
});
test('verified package extraction selects a private executable and cleans broken installs',{skip:process.platform==='win32'},async t=>{
  const dir=await temp(t),src=path.join(dir,'src'),base=path.join(dir,'storage');
  await fs.mkdir(path.join(src,'blood-test/bin'),{recursive:true});
  await fs.writeFile(path.join(src,'blood-test/bin/blood'),'#!/bin/sh\necho "blood 0.0.30"\n',{mode:0o755});
  const bytes=require('node:child_process').execFileSync('/usr/bin/tar',['-czf','-','-C',src,'blood-test']);
  t.mock.method(globalThis,'fetch',async()=>new Response(bytes));
  const info={...release('linux','x64'),hash:createHash('sha256').update(bytes).digest('hex')};
  const {install}=require('./toolchain');
  const controller=new AbortController();
  const file=await install(base,info,controller.signal,()=>{});
  assert.ok(file.startsWith(base+path.sep));
  await assert.rejects(install(base,{...info,hash:'wrong'},controller.signal,()=>{}),/checksum/);
  assert.equal((await fs.readdir(base)).length,1);
});
test('New Project command opens main with a test linked to greet and never runs on dismissal',async t=>{
  const dir=await temp(t),map={},idle=()=>({dispose(){}});
  let opened;
  const ui={showQuickPick:async choices=>choices.find(c=>c.id==='tests'),showInputBox:async()=>'first_app',
    showOpenDialog:async()=>[{scheme:'file',fsPath:dir}],showTextDocument:async doc=>{opened=doc;},
    showInformationMessage:async()=>undefined,showErrorMessage:assert.fail};
  register({window:ui,Uri:{file:fsPath=>({scheme:'file',fsPath})},commands:{
    registerCommand:(id,fn)=>{map[id]=fn;return idle();},executeCommand:assert.fail},
    workspace:{isTrusted:true,onDidChangeConfiguration:idle,onDidGrantWorkspaceTrust:idle,
      openTextDocument:async uri=>({uri,text:await fs.readFile(uri.fsPath,'utf8')}),getConfiguration:()=>({get:()=>process.execPath})}
  },{subscriptions:[]});
  await map['bloodComplete.newProject']();
  assert.equal(opened.uri.fsPath,path.join(dir,'first_app','main.blood'));
  const g=require('./impact').graph(analyze(opened.text));
  assert.equal(g.related.get(g.nodes.find(x=>x.name==='greet')).length,1);
});
test('Welcome library opens selected example without editing any workspace document',async()=>{
  const doc=await require('./welcome').library({window:{showQuickPick:async items=>items.find(x=>x.label==='std.sys.Stdio.write_out'),
    showTextDocument:async d=>d},workspace:{openTextDocument:async d=>d}});
  assert.equal(doc.language,'blood');
  assert.match(doc.content,/write_out\("Hello!/);
});
test('Welcome ignores arbitrary webview command requests',async()=>{
  const calls=[],map={},idle=()=>({dispose(){}});
  let send;
  const panel={reveal(){},webview:{onDidReceiveMessage:f=>{send=f;return idle();},postMessage:idle},onDidDispose:idle};
  register({window:{createWebviewPanel:()=>panel,showErrorMessage:assert.fail},ViewColumn:{Active:1},Uri:{joinPath:()=>''},
    commands:{registerCommand:(id,fn)=>{map[id]=fn;return idle();},executeCommand:id=>calls.push(id)},
    workspace:{isTrusted:false,onDidChangeConfiguration:idle,onDidGrantWorkspaceTrust:idle,getConfiguration:()=>({get:()=>''})}
  },{subscriptions:[]});
  await map['bloodComplete.home']();
  for(const key of ['constructor','__proto__','workbench.action.closeWindow','run','playground'])await send(key);
  assert.deepEqual(calls,['bloodComplete.playground']);
});
