'use strict';
const vscode=require('vscode');
const {analyze}=require('./model');
const fs=require('node:fs/promises');
const path=require('node:path');
const models=new WeakMap();
const LIMIT=220000;
const palette={
  keyword:['#CCABFF','#6B30AD'], control:['#F0A5E8','#942580'], effect:['#FF9A88','#AD3624'],
  namespace:['#80C5FF','#15579E'], service:['#52DBCB','#02665F'], type:['#70DFB4','#066054'],
  function:['#FFD780','#805000'], constant:['#FFB17C','#9D3E00'], parameter:['#C1BDFF','#5440A2'],
  variable:['#ADDCFF','#155479'], field:['#89D5E9','#006376'], attribute:['#F0A5E8','#942580']
};
function getModel(doc){
  if(doc.languageId!=='blood')return;
  const cached=models.get(doc);
  if(cached?.version===doc.version)return cached.result;
  const source=doc.getText();
  const result=source.length<=LIMIT?analyze(source):undefined;
  models.set(doc,{version:doc.version,result});
  return result;
}
function range(doc,s,e){return new vscode.Range(doc.positionAt(s),doc.positionAt(e));}
function highlight(doc,pos){
  if(!vscode.workspace.getConfiguration('bloodComplete',doc.uri).get('documentHighlights',true))return;
  const m=getModel(doc);
  const hit=m?.at(doc.offsetAt(pos));
  if(!hit)return;
  const K=vscode.DocumentHighlightKind;
  return m.references.filter(r=>r.entry===hit.entry).map(r=>
    new vscode.DocumentHighlight(range(doc,r.s,r.e),r.write?K.Write:K.Read));
}
function definition(doc,pos){
  const entry=getModel(doc)?.at(doc.offsetAt(pos))?.entry;
  if(entry?.start===undefined){
    if(!vscode.workspace.getConfiguration('bloodComplete',doc.uri).get('openFileSuggestions',true))return;
    const word=doc.getWordRangeAtPosition(pos);
    if(!word)return;
    const peers=require('./siblings');
    const hit=peers.lookup(getModel(doc),doc.offsetAt(word.end),peers.collect(doc,vscode.workspace.textDocuments,getModel));
    if(hit)return new vscode.Location(hit.document.uri,range(hit.document,hit.entry.start,hit.entry.end));
    return;
  }
  return new vscode.Location(doc.uri,range(doc,entry.start,entry.end));
}
function outline(doc){
  const m=getModel(doc);
  if(!m)return;
  const K=vscode.SymbolKind;
  const kinds={struct:K.Struct,enum:K.Enum,local:K.Function,field:K.Field,variant:K.EnumMember,
    service:K.Interface,trait:K.Interface,test:K.Event,const:K.Constant,type:K.Class};
  function make(e){
    const end=e.body?Math.min(m.code.length,e.body.end+1):e.end;
    const item=new vscode.DocumentSymbol(e.name,e.sig,kinds[e.kind]??K.Object,
      range(doc,e.fullStart??e.start,end),range(doc,e.start,e.end));
    if(e.fields)item.children=Array.from(e.fields.values(),make);
    if(e.external&&e.methods)item.children=Array.from(e.methods.values(),make);
    return item;
  }
  return m.decls.map(make);
}
async function playground(){
  const content=await fs.readFile(path.join(__dirname,'playground.blood'),'utf8');
  const document=await vscode.workspace.openTextDocument({language:'blood',content});
  await vscode.window.showTextDocument(document,{preview:false});
}

// Keep the user's theme and other languages untouched. Paint only visible
// Blood ranges, and let high-contrast themes choose all of their own colors.
function register(context,selector,provide){
  const {window,workspace,languages,commands}=vscode;
  const keep=(...items)=>context.subscriptions.push(...items);
  keep(languages.registerDocumentHighlightProvider(selector,{provideDocumentHighlights:highlight}),
    languages.registerDefinitionProvider(selector,{provideDefinition:(doc,pos,token)=>
      provide('definition',doc,pos,token,()=>definition(doc,pos))}),
    languages.registerDocumentSymbolProvider(selector,{provideDocumentSymbols:(doc,token)=>
      provide('documentSymbol',doc,null,token,()=>outline(doc),items=>{
        const names=new Set(items.map(i=>i.name));
        return items.concat((outline(doc)||[]).filter(i=>!names.has(i.name)));
      })},{label:'Blood Complete'}),
    commands.registerCommand('bloodComplete.playground',playground));
  const brushes=new Map();
  for(const [kind,[dark,light]] of Object.entries(palette)){
    const style=window.createTextEditorDecorationType({
      dark:{color:dark},light:{color:light},rangeBehavior:vscode.DecorationRangeBehavior.ClosedClosed
    });
    brushes.set(kind,style);keep(style);
  }
  const active=new WeakMap();
  function paint(editor){
    const doc=editor.document;
    const theme=window.activeColorTheme.kind;
    const on=doc.languageId==='blood' &&
      (theme===vscode.ColorThemeKind.Light||theme===vscode.ColorThemeKind.Dark) &&
      workspace.getConfiguration('bloodComplete',doc.uri).get('highlighting','vivid')==='vivid';
    const model=on?getModel(doc):undefined;
    const previously=active.get(editor)||new Set();
    const groups=new Map();
    if(model){
      const visible=editor.visibleRanges.map(r=>[doc.offsetAt(r.start),doc.offsetAt(r.end)]);
      for(const {s,e,kind} of model.marks){
        if(visible.length&&!visible.some(([a,b])=>s<=b&&e>=a))continue;
        if(!groups.has(kind))groups.set(kind,[]);
        groups.get(kind).push(range(doc,s,e));
      }
    }
    for(const kind of previously)if(!groups.has(kind))editor.setDecorations(brushes.get(kind),[]);
    for(const [kind,rs] of groups)editor.setDecorations(brushes.get(kind),rs);
    active.set(editor,new Set(groups.keys()));
  }
  let timer;
  function refresh(){for(const e of window.visibleTextEditors)paint(e);}
  function schedule(){clearTimeout(timer);timer=setTimeout(refresh,60);}
  keep(window.onDidChangeVisibleTextEditors(schedule),window.onDidChangeActiveColorTheme(schedule),
    window.onDidChangeTextEditorVisibleRanges(e=>{if(e.textEditor.document.languageId==='blood')schedule();}),
    workspace.onDidChangeTextDocument(e=>{if(e.document.languageId==='blood')schedule();}),
    workspace.onDidChangeConfiguration(e=>{if(e.affectsConfiguration('bloodComplete.highlighting'))schedule();}),
    {dispose(){clearTimeout(timer);}});
  refresh();
}
module.exports={register,getModel,palette};
