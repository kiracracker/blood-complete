'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {register}=require('./server');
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
    commands:{registerCommand:(id,f)=>{restart=f;return idle();}},Uri:{parse:u=>({scheme:new URL(u).protocol.slice(0,-1)})},
    Position:class{constructor(line,character){Object.assign(this,{line,character});}},
    Range:class{constructor(start,end){Object.assign(this,{start,end});}},
    Location:class{constructor(uri,range){Object.assign(this,{uri,range});}},
    SymbolInformation:class{constructor(name){this.name=name;}},DocumentSymbol:class{constructor(name){this.name=name;}},
    FoldingRange:class{constructor(start,end){Object.assign(this,{start,end});}}};
  const provide=register(v,{subscriptions});
  t.after(()=>subscriptions.forEach(s=>s.dispose()));
  return {logs,search,restart,ask:method=>provide(method,doc,{line:7,character:30},null,()=>null),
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
