'use strict';
// Adapter-level tests for the exact package installed by the VS Code CLI.
// This lightweight double tests provider contracts without a running Electron window.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const root=process.env.BLOOD_EXTENSION_PATH||__dirname;
const pkg=require(path.join(root,'package.json'));
class Position {
  constructor(line,character){Object.assign(this,{line,character});}
  translate(line,character){return new Position(this.line+line,this.character+character);}
}
class Range {constructor(start,end){Object.assign(this,{start,end});}}
class MarkdownString {
  constructor(){this.value='';}
  appendCodeblock(s){this.value+=s;return this;}
  appendText(s){this.value+=s;return this;}
}
const providers={};
const idle=()=>({dispose(){}});
const subscriptions=[];
let appearance;
const register=kind=>(selector,provider,...triggers)=>{
  assert.equal(selector.language,'blood');
  providers[kind]={provider,triggers};
  return {dispose(){}};
};
const mock={
  Range,MarkdownString,
  CompletionItemKind:{Function:2,Method:1,Module:8},
  CompletionList:class {constructor(items,isIncomplete){Object.assign(this,{items,isIncomplete});}},
  CompletionItem:class {constructor(label,kind){Object.assign(this,{label,kind});}},
  SnippetString:class {constructor(value){this.value=value;}},
  SignatureHelp:class {},
  SignatureInformation:class {constructor(label,documentation){Object.assign(this,{label,documentation});}},
  ParameterInformation:class {constructor(label){this.label=label;}},
  Hover:class {constructor(contents,range){Object.assign(this,{contents,range});}},
  DocumentHighlightKind:{Read:1,Write:2},ColorThemeKind:{Dark:2,Light:1,HighContrast:3},
  DocumentHighlight:class {constructor(range,kind){Object.assign(this,{range,kind});}},
  SymbolKind:{Struct:1,Function:2,Field:3,EnumMember:4,Event:5},
  Location:class {constructor(uri,range){Object.assign(this,{uri,range});}},
  DocumentSymbol:class {constructor(name,detail,kind,range,selectionRange){Object.assign(this,{name,detail,kind,range,selectionRange});}},
  DecorationRangeBehavior:{ClosedClosed:1},
  workspace:{textDocuments:[],onDidOpenTextDocument:idle,onDidCloseTextDocument:idle,onDidSaveTextDocument:idle,
    onDidGrantWorkspaceTrust:idle,onDidChangeWorkspaceFolders:idle,getConfiguration:()=>({get:(name,fallback)=>name==='highlighting'&&appearance||fallback}),
    onDidChangeTextDocument:idle,onDidChangeConfiguration:idle,
    openTextDocument:async data=>data},
  languages:{createDiagnosticCollection:idle,registerFoldingRangeProvider:idle,registerWorkspaceSymbolProvider:idle,registerCompletionItemProvider:register('complete'),registerSignatureHelpProvider:register('signature'),
    registerHoverProvider:register('hover'),registerDocumentHighlightProvider:register('highlight'),
    registerDefinitionProvider:register('definition'),registerDocumentSymbolProvider:register('outline')},
  commands:{registerCommand(id,handler){providers[id]=handler;return {dispose(){}};}},
  window:{createOutputChannel:idle,visibleTextEditors:[],activeColorTheme:{kind:2},
    onDidChangeVisibleTextEditors:f=>{providers.refresh=f;return idle();},
    onDidChangeActiveColorTheme:idle,onDidChangeTextEditorVisibleRanges:idle,
    createTextEditorDecorationType:opt=>({...opt,...idle()}),showTextDocument:async doc=>{providers.demo=doc;}}
};
const original=Module._load;
try {
  Module._load=function(id,...args){return id==='vscode'?mock:original.call(this,id,...args);};
  const extension=require(path.join(root,pkg.main));
  extension.activate({subscriptions});
} finally {Module._load=original;}
function input(source,offset=source.length,filename='main.blood'){
  const before=source.slice(0,offset).split('\n');
  const pos=new Position(before.length-1,before.at(-1).length);
  const doc={
    uri:{path:'/example/'+filename},languageId:'blood',version:1,
    offsetAt:p=>source.split('\n').slice(0,p.line).reduce((n,s)=>n+s.length+1,0)+p.character,getText:()=>source,
    positionAt:off=>{const lines=source.slice(0,off).split('\n');return new Position(lines.length-1,lines.at(-1).length);},
    lineAt:i=>({text:source.split('\n')[i]}),
    getWordRangeAtPosition:()=>new Range(pos.translate(0,-before.at(-1).split('.').at(-1).length),pos)
  };
  return [doc,pos,{isCancellationRequested:false}];
}
function get(text,...args){return providers.complete.provider.provideCompletionItems(...input(text,...args));}
test('extension registers all providers, commands and trigger characters',()=>{
  assert.deepEqual(providers.complete.triggers,['.']);
  assert.deepEqual(providers.signature.triggers,['(',',']);
  assert.equal(typeof providers['bloodComplete.search'],'function');
  assert(pkg.contributes.languages[0].extensions.includes('.blood'));
});
test('member insert and replace ranges retain the namespace and do not double parentheses',()=>{
  const prefix='std.sys.Stdio.wr';
  const item=get(prefix).find(i=>i.label==='write_out');
  assert.equal(item.range.inserting.start.character,prefix.length-2);
  assert.equal(item.range.inserting.end.character,prefix.length);
  assert.equal(item.insertText.value,'write_out($'+'{1:bytes})$0');
  assert.equal(item.command.command,'editor.action.triggerParameterHints');
  const existing=get(prefix+'ite_out(greet())?',prefix.length).find(i=>i.label==='write_out');
  assert.equal(existing.insertText,'write_out');
  assert.equal(existing.range.replacing.end.character,prefix.length+7);
  assert.equal(get('std.',4,'package.blood'),undefined);
  assert.equal(get('std.',4,'workspace.blood'),undefined);
});
test('registered providers return hover text and the correct parameter span',()=>{
  const hover=providers.hover.provider.provideHover(...input('std.sys.Stdio.write_out'));
  assert.match(hover.contents.value,/std.sys.IoError/);
  assert.match(hover.contents.value,/Example call/);
  assert.equal(typeof providers['bloodComplete.run'],'function');
  const help=providers.signature.provider.provideSignatureHelp(...input('std.text.join(parts, '));
  assert.equal(help.activeParameter,1);
  const signature=help.signatures[0];
  assert.equal(signature.label.slice(...signature.parameters[1].label),'sep: str');
});
test('search command inserts a fully qualified call',async()=>{
  const [document,pos]=input('    ');
  let code;
  mock.window.activeTextEditor={document,selection:{start:pos,end:pos},insertSnippet:async s=>{code=s.value;}};
  mock.window.showQuickPick=async list=>list.find(i=>i.label==='std.sys.Stdio.write_out');
  await providers['bloodComplete.search']();
  assert.equal(code,'std.sys.Stdio.write_out($'+'{1:bytes})$0');
});
test('provider expands short names without losing their fully qualified path',()=>{
  assert(get('wr').isIncomplete);
  const s=get('write_ou').find(x=>x.label.label==='write_out');
  assert.equal(s.label.description,'std.sys.Stdio.write_out');
  assert.match(s.insertText.value,/^std\.sys\.Stdio\.write_out\(/);
});
test('scope-aware read/write highlights, definition and outline',()=>{
  const src='struct User { name: str }\nfn greet(user: User) -> str { user.name }\nfn main() { let user = "elsewhere" }';
  const [doc,pos]=input(src,src.indexOf('user.name')+2);
  const refs=providers.highlight.provider.provideDocumentHighlights(doc,pos);
  assert.equal(refs.length,2);
  assert.deepEqual(refs.map(r=>r.kind),[2,1]);
  const hit=providers.definition.provider.provideDefinition(doc,pos);
  assert.equal(doc.offsetAt(hit.range.start),src.indexOf('user:'));
  const outline=providers.outline.provider.provideDocumentSymbols(doc);
  assert.deepEqual(outline.map(o=>o.name),['User','greet','main']);
  assert.equal(outline[0].children[0].name,'name');
  const field=providers.definition.provider.provideDefinition(doc,doc.positionAt(src.indexOf('user.name')+6));
  assert.equal(doc.offsetAt(field.range.start),src.indexOf('name:'));
});
test('playground opens as unsaved Blood content',async()=>{
  await providers['bloodComplete.playground']();
  assert.equal(providers.demo.language,'blood');
  assert.match(providers.demo.content,/std\.sys\.Stdio\.write_out\(player\.label\(\)\)/);
});
test('visible decorations respect editor language, theme and opt-out setting',async()=>{
  const [document]=input('fn main() { std.sys.Stdio.write_out("test")? }');
  const visible=new Map();
  const editor={document,visibleRanges:[],setDecorations(key,ranges){visible.set(key,ranges);}};
  mock.window.visibleTextEditors=[editor];
  const refresh=async()=>{providers.refresh();await new Promise(resolve=>setTimeout(resolve,90));};
  const colors=()=>[...visible.values()].filter(rs=>rs.length).length;
  await refresh();assert(colors()>=5);
  appearance='theme';await refresh();assert.equal(colors(),0);
  appearance='vivid';mock.window.activeColorTheme.kind=1;await refresh();assert(colors()>=5);
  mock.window.activeColorTheme.kind=3;await refresh();assert.equal(colors(),0);
  document.languageId='javascript';mock.window.activeColorTheme.kind=2;await refresh();assert.equal(colors(),0);
  for(const d of subscriptions)d.dispose();
});

test('external services keep separate native symbols, docs and signatures',()=>{
 const src='shareable extern service Audio {\n /// Read a sample\n fn read(count: u32) -> i32 = "audio_read"\n}\nextern service Disk { fn read() -> bool = "disk_read" }\nservice Internal { fn read() -> bool }\nAudio.';
 const item=get(src).find(x=>x.label==='read');
 assert.match(item.detail,/fn Audio.read.*audio_read.*extern/);
 assert.match(item.documentation.value,/Read a sample/);
 assert.match(item.documentation.value,/Audio.read\(10\)/);
 assert.equal(item.insertText.value,'read($'+'{1:count})$0');
 const [doc,pos]=input(src+'read');
 assert.equal(providers.definition.provider.provideDefinition(doc,pos).range.start.line,2);
 assert.match(providers.hover.provider.provideHover(doc,pos).contents.value,/audio_read/);
 assert.equal(providers.outline.provider.provideDocumentSymbols(doc)[0].children[0].name,'Audio.read');
 const sig=providers.signature.provider.provideSignatureHelp(...input(src+'read(')).signatures[0];
 assert.equal(sig.label.slice(...sig.parameters[0].label),'count: u32');
 assert.match(get(src.slice(0,-6)+'Disk.').find(x=>x.label==='read').detail,/disk_read/);
 assert.doesNotMatch(get(src.slice(0,-6)+'Internal.').find(x=>x.label==='read').detail,/extern/);
});
