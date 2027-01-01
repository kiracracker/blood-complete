'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {register}=require(path.join(process.env.BLOOD_EXTENSION_PATH||__dirname,'server'));
function setup(t,file,compiler,trusted=true){
  let changed,search,restart;
  const logs=[],subscriptions=[],idle=()=>({dispose(){}});
  const root={uri:{scheme:'file',fsPath:path.dirname(file)}};
  const doc={languageId:'blood',uri:{scheme:'file',fsPath:file},version:1,getText(){return this.text;}};
  doc.text=fs.readFileSync(file,'utf8');
  const workspace={textDocuments:[doc],isTrusted:trusted,getWorkspaceFolder:()=>root,
    getConfiguration:()=>({get:(key,d)=>key==='compilerPath'?compiler:d}),
    onDidOpenTextDocument:idle,onDidCloseTextDocument:idle,onDidChangeTextDocument:f=>{changed=f;return idle();},
    onDidSaveTextDocument:idle,onDidGrantWorkspaceTrust:idle,onDidChangeWorkspaceFolders:idle,onDidChangeConfiguration:idle};
  const v={workspace,window:{createOutputChannel:()=>({...idle(),appendLine:x=>logs.push(x),show(){}})},
    languages:{createDiagnosticCollection:()=>({...idle(),set(){},delete(){}}),registerFoldingRangeProvider:idle,
      registerWorkspaceSymbolProvider:p=>{search=p.provideWorkspaceSymbols;return idle();}},
    commands:{registerCommand:(id,f)=>{restart=f;return idle();}},Uri:{parse:u=>({scheme:new URL(u).protocol.slice(0,-1),fsPath:require('node:url').fileURLToPath(u)})},
    WorkspaceEdit:class{items=[];replace(uri,range,text){this.items.push({uri,range,text});}},
    Position:class{constructor(line,character){Object.assign(this,{line,character});}},
    Range:class{constructor(start,end){Object.assign(this,{start,end});}},
    Location:class{constructor(uri,range){Object.assign(this,{uri,range});}},
    SymbolInformation:class{constructor(name){this.name=name;}},DocumentSymbol:class{constructor(name){this.name=name;}},
    FoldingRange:class{constructor(start,end){Object.assign(this,{start,end});}}};
  const provide=register(v,{subscriptions});
  t.after(()=>subscriptions.forEach(s=>s.dispose()));
  return {logs,search,restart,ask:(method,params)=>provide(method,doc,{line:7,character:30},null,()=>null,undefined,params),
    edit(){doc.text=doc.text.replaceAll('greet','salut');doc.version++;changed({document:doc,contentChanges:[{}]});}};
}
test('untrusted folders use synchronous local providers',t=>{
  const s=setup(t,__filename,'',false);
  assert.equal(s.ask('hover'),null);
  assert.deepEqual(s.logs,[]);
});
test('missing compiler resolves pending requests and keeps offline mode',async t=>{
  const s=setup(t,__filename,path.resolve('missing-blood-compiler'));
  assert.equal(await s.ask('definition'),null);
  assert.equal(s.ask('hover'),null);
  assert.match(s.logs.join(' '),/ENOENT/);
});
test('Blood LSP navigation, workspace search, unsaved edits and restart',{skip:!process.env.BLOOD_SAMPLE},async t=>{
  const s=setup(t,process.env.BLOOD_SAMPLE,'');
  assert.match((await s.ask('hover'))?.value||'',/greet/,s.logs.join(' '));
  assert.equal((await s.ask('definition'))[0].range.start.line,2);
  assert.ok((await s.ask('documentSymbol')).some(i=>i.name==='greet'));
  assert.ok((await s.search('greet')).some(i=>i.name.endsWith('.greet')));
  assert.ok((await s.ask('foldingRange')).length);
  s.edit();
  assert.match((await s.ask('hover')).value,/salut/);
  s.restart();
  assert.match((await s.ask('hover')).value,/salut/);
});
// A real stdio child exits on the first launch. Its replacement serves UTF-16
// requests only after it receives the document again.
test('LSP reconnects, reopens documents, supplies references and validates rename edits',
 {skip:process.platform==='win32',timeout:12000},async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bc-lsp-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'file.blood'),compiler=path.join(dir,'mock');
  fs.writeFileSync(file,'fn greet() {}');
  fs.writeFileSync(compiler,`#!/usr/bin/env node
const fs=require('node:fs');
if(!fs.existsSync('seen')){fs.writeFileSync('seen','1');process.exit(1);}
let buf=Buffer.alloc(0),uri;
const range={start:{line:0,character:3},end:{line:0,character:8}};
process.stdin.on('data',data=>{
 buf=Buffer.concat([buf,data]);
 while(true){
  const i=buf.indexOf('\\r\\n\\r\\n');if(i<0)return;
  const end=i+4+Number(buf.slice(0,i).toString().split(':')[1]);if(buf.length<end)return;
  const {method,id,params}=JSON.parse(buf.slice(i+4,end));buf=buf.slice(end);
  if(method==='textDocument/didOpen')uri=params.textDocument.uri;
  if(id===undefined)continue;
  let result=null;
  if(method==='initialize')result={capabilities:{referencesProvider:true,renameProvider:{prepareProvider:true}}};
  if(uri&&method==='textDocument/references'&&params.context.includeDeclaration)result=[{uri,range}];
  if(uri&&method==='textDocument/prepareRename')result=range;
  if(uri&&method==='textDocument/rename')result={changes:{[uri]:[{range,newText:params.newName==='reject'?'wrong':params.newName}]}};
  const msg=JSON.stringify({jsonrpc:'2.0',id,result});
  process.stdout.write('Content-Length: '+Buffer.byteLength(msg)+'\\r\\n\\r\\n'+msg);
 }
});`,{mode:0o755});
  const s=setup(t,file,compiler);
  for(let i=0;i<100&&!s.logs.some(x=>x.includes('Connected'));i++)await new Promise(r=>setTimeout(r,60));
  assert.ok(s.logs.some(x=>x.includes('Retrying')),s.logs.join(' '));
  const refs=await s.ask('references',{context:{includeDeclaration:true}});
  assert.equal(refs?.[0].uri.fsPath,file);
  assert.equal((await s.ask('prepareRename')).start.character,3);
  assert.equal((await s.ask('rename',{newName:'hello'})).items[0].text,'hello');
  await assert.rejects(s.ask('rename',{newName:'reject'}),/Unexpected replacement/);
});
