'use strict';
const vscode = require('vscode');
const lib = require('./catalog');
const ctx = require('./context');
const editorTools = require('./editor');
const K = vscode.CompletionItemKind;
const kinds = {
  module:K.Module, service:K.Interface, trait:K.Interface, struct:K.Struct, enum:K.Enum,
  variant:K.EnumMember, fn:K.Function, local:K.Function, operation:K.Method,
  field:K.Field, const:K.Constant, layer:K.Class, bundle:K.Module, refined:K.TypeParameter,
  variable:K.Variable, parameter:K.Variable, type:K.Class
};
const priority = new Map(['std','sys','Stdio','write_out','Fs','read_text','json','text',
  'os','path','Vec','Map','encode','decode','join','len','push','new'].map((s,i)=>[s,i]));
function settings(doc) {
  const cfg = vscode.workspace.getConfiguration('bloodComplete',doc.uri);
  return {insertArguments:cfg.get('insertArguments',true),localFunctions:cfg.get('localFunctions',true),
    receiverMethods:cfg.get('receiverMethods',true),shortNames:cfg.get('shortNames',true),
    model:editorTools.getModel(doc),
    peers:cfg.get('openFileSuggestions',true)?require('./siblings').collect(doc,vscode.workspace.textDocuments,editorTools.getModel):undefined};
}
function context(doc,pos) {
  const offset=doc.offsetAt(pos);
  const source=doc.getText();
  // Keep analysis bounded on very large generated files.
  const cfg=settings(doc);
  const start=cfg.model?0:Math.max(0,offset-48000);
  return {before:source.slice(start,offset),source:cfg.model?source:source.slice(start,offset+24000),
    line:doc.lineAt(pos.line).text,cfg};
}
const {help}=require('./help');
function docs(s,md=new vscode.MarkdownString()) {
  const entry=s.entry;
  if(!md.value)md.appendCodeblock(lib.displaySig(entry),'blood');
  const example=help(s);
  if(example){
    md.appendText('\n\n'+example.description+'\n\nExample call (adapt variables to your code)\n');
    md.appendCodeblock(example.code,'blood');
  }else if(entry.doc)md.appendText('\n\n'+entry.doc.replaceAll(String.fromCharCode(96),''));
  return md;
}
function asItem(s,range,after,cfg) {
  const {entry,label}=s;
  const parsed=lib.call(entry);
  const item=new vscode.CompletionItem(label, s.receiver ? K.Method : kinds[entry.kind] ?? K.Value);
  item.range=range;
  item.sortText=String(s.qualified?80:entry.start!==undefined?1:priority.get(label)??50).padStart(2,'0')+label;
  if(s.qualified)item.label={label,description:lib.escapeName(entry.name)};
  item.detail=lib.displaySig(entry)+(s.document?' · '+require('node:path').basename(s.document.uri.fsPath):'');
  item.documentation=docs(s);
  const insertion=lib.insertion(s,after,cfg.insertArguments);
  if (insertion===label) item.insertText=label;
  else {
    item.insertText=new vscode.SnippetString(insertion);
    if(parsed && lib.argumentsFor(s).length) item.command={command:'editor.action.triggerParameterHints',title:'Show parameters'};
  }
  return item;
}
function provideCompletionItems(doc,pos,token) {
  if(token.isCancellationRequested || /(?:^|\/)(?:package|workspace)\.blood$/i.test(doc.uri.path))return;
  const {before,source,line,cfg}=context(doc,pos);
  const word=before.match(/[\w#]*$/)[0];
  const after=line.slice(pos.character);
  const suffix=after.match(/^[\w#]*/)[0];
  const start=pos.translate(0,-word.length);
  const range={inserting:new vscode.Range(start,pos),replacing:new vscode.Range(start,pos.translate(0,suffix.length))};
  const results=ctx.complete(before,source,cfg);
  const items=results.map(s=>asItem(s,range,after.slice(suffix.length),cfg));
  if(cfg.shortNames && word.length && before.at(-word.length-1)!=='.' &&
      (word.length<3 || results.filter(s=>s.qualified).length>=18)){
    return new vscode.CompletionList(items,true);
  }
  return items;
}
function provideSignatureHelp(doc,pos) {
  const {before,source,cfg}=context(doc,pos);
  const hit=ctx.signature(before,source,cfg);
  if(!hit)return;
  const result=new vscode.SignatureHelp();
  const info=new vscode.SignatureInformation(hit.label,hit.doc);
  info.parameters=hit.parameters.map(p=>new vscode.ParameterInformation(p.span));
  info.activeParameter=hit.active;
  result.activeParameter=hit.active;
  result.activeSignature=0;
  result.signatures=[info];
  return result;
}
function provideHover(doc,pos,contents) {
  const range=doc.getWordRangeAtPosition(pos,/(?:r#)?[A-Za-z_]\w*/);
  if (!range)return;
  const {before,source,cfg}=context(doc,range.end);
  const code=cfg.model?cfg.model.code.slice(0,before.length):ctx.codeAt(before);
  if(code===undefined)return;
  const s=cfg.model?(cfg.model.at(before.length-1)||require('./siblings').lookup(cfg.model,before.length,cfg.peers)):ctx.findSymbol(ctx.pathAt(code),code,source,cfg);
  const md=new vscode.MarkdownString();
  for(const part of [contents].flat().filter(Boolean)){
    if(typeof part==='string')md.appendMarkdown(part);
    else if(part.language)md.appendCodeblock(part.value,part.language);
    else if(part.kind==='markdown')md.appendMarkdown(part.value);
    else md.appendText(part.value);
  }
  if(s||md.value)return new vscode.Hover(s?docs(s,md):md,range);
}
async function search() {
  const editor=vscode.window.activeTextEditor;
  if(!editor || editor.document.languageId!=='blood')return;
  const doc=editor.document, version=doc.version, selection=editor.selection;
  const picked=await vscode.window.showQuickPick(lib.data.symbols.map(entry=>({
    label:lib.escapeName(entry.name), description:entry.kind, detail:lib.displaySig(entry), entry
  })),{title:'Blood Complete  ·  Standard library '+lib.data.version,
    placeHolder:'Find a symbol by name or type, then press Enter to insert it',matchOnDetail:true});
  if(!picked || editor!==vscode.window.activeTextEditor || doc.version!==version)return;
  const after=doc.lineAt(selection.end.line).text.slice(selection.end.character);
  const insert=lib.insertion(picked,after,settings(doc).insertArguments);
  await editor.insertSnippet(new vscode.SnippetString(insert),selection);
}
// Material Icon Theme resolves custom SVG paths from its dist directory.
async function fileIcon(context,manual){
  const theme=vscode.extensions?.getExtension('PKief.material-icon-theme');
  const warn=msg=>{if(manual)vscode.window.showWarningMessage(msg);};
  if(!theme||!context.extensionPath)return warn('Material Icon Theme is unavailable.');
  const path=require('node:path');
  if(path.dirname(theme.extensionPath)!==path.dirname(context.extensionPath))
    return warn('Both extensions must be installed in the same extensions directory.');
  const config=vscode.workspace.getConfiguration('material-icon-theme');
  const associations=config.inspect('files.associations')?.globalValue||{};
  const key='*.blood';
  const previous=associations[key];
  const icon='../../'+path.basename(context.extensionPath)+'/blood';
  if(!manual && !/^\.\.\/\.\.\/kiracracker\.blood-complete-[\d.]+\/blood$/i.test(previous||''))return;
  if(previous!==icon)await config.update('files.associations',{...associations,[key]:icon},vscode.ConfigurationTarget.Global);
  if(manual)vscode.window.showInformationMessage('Blood file icon configured for Material Icon Theme.');
}
function activate(context) {
  require('./start').register(vscode,context);
  require('./format').register(vscode,context);
  fileIcon(context,false).catch(e=>console.warn('Blood icon refresh failed',e));
  context.subscriptions.push(vscode.commands.registerCommand('bloodComplete.fileIcon',()=>fileIcon(context,true)));
  const selector={language:'blood'};
  const provide=require('./server').register(vscode,context);
  editorTools.register(context,selector,provide);
  require('./symbols').register(vscode,context,selector,editorTools.getModel,provide);
  const executeTest=require('./tasks').register(vscode,context,editorTools.getModel);
  require('./winlibs').register(vscode,context);
  require('./native').register(vscode,context,editorTools.getModel);
  require('./impact').register(vscode,context,editorTools.getModel,executeTest);
  require('./explorer').register(vscode,context,executeTest);
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(selector,{provideCompletionItems},'.'),
    vscode.languages.registerSignatureHelpProvider(selector,{provideSignatureHelp},'(',','),
    vscode.languages.registerHoverProvider(selector,{provideHover:(doc,pos,token)=>
      provide('hover',doc,pos,token,()=>provideHover(doc,pos),contents=>provideHover(doc,pos,contents))}),
    vscode.commands.registerCommand('bloodComplete.search',search)
  );
}
module.exports={activate};
