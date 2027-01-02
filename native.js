'use strict';
const path=require('node:path');
const {convert,bindings,lint,missingSymbol}=require('./bindings');
function inside(cwd,file){
  const relative=path.relative(cwd,file);
  return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
}
// Only inspect open files, and only when an actual linker message arrives.
function matchLinker(v,cwd,mark,getModel){
  let index;
  return line=>{
    const name=missingSymbol(line);
    if(!name||!getModel)return;
    if(!index){
      index=new Map();
      for(const doc of v.workspace.textDocuments){
        if(doc.languageId!=='blood'||doc.uri.scheme!=='file'||doc.isDirty||!inside(cwd,doc.uri.fsPath))continue;
        const m=getModel(doc);
        if(!m)continue;
        for(const e of bindings(m)){
          const pos=doc.positionAt(e.start);
          if(!index.has(e.native))index.set(e.native,[]);
          index.get(e.native).push({doc,version:doc.version,e,pos});
        }
      }
    }
    const hit=require('./winlibs').lookup(name);
    for(const {doc,version,e,pos} of index.get(name)||[]){
      if(doc.version!==version||doc.isDirty)continue;
      mark('',{file:doc.uri.fsPath,line:pos.line,column:pos.character,
        message:'Unresolved C symbol '+name+' for '+e.name+'. '+(hit?'Check '+hit.library+' on Windows. ':'')+'Check ffi.symbols, libraries and target architecture.\n'+line.slice(0,500)});
    }
  };
}
function register(v,context,getModel){
  const {workspace:w,window:ui}=v;
  const problems=v.languages.createDiagnosticCollection('Blood FFI');
  const timers=new Map(),cache=new WeakMap();
  const range=(doc,issue)=>new v.Range(doc.positionAt(issue.s),doc.positionAt(issue.e));
  function check(doc){
    if(doc.languageId!=='blood')return;
    clearTimeout(timers.get(doc));timers.delete(doc);
    const m=w.getConfiguration('bloodComplete',doc.uri).get('ffiChecks',true)&&getModel(doc);
    const list=m?lint(m):[];
    const items=list.map(issue=>{
      const d=new v.Diagnostic(range(doc,issue),issue.message,v.DiagnosticSeverity.Warning);
      d.source='Blood FFI';
      return d;
    });
    cache.set(doc,{version:doc.version,list,items});
    problems.set(doc.uri,items);
  }
  function close(doc){
    clearTimeout(timers.get(doc));timers.delete(doc);
    if(cache.delete(doc))problems.delete(doc.uri);
  }
  function refresh(){w.textDocuments.forEach(check);}
  context.subscriptions.push(problems,{dispose(){for(const t of timers.values())clearTimeout(t);timers.clear();}},
    w.onDidOpenTextDocument(check),w.onDidCloseTextDocument(close),
    w.onDidChangeConfiguration(e=>{if(e.affectsConfiguration('bloodComplete.ffiChecks'))refresh();}),
    w.onDidChangeTextDocument(e=>{
      const doc=e.document;
      if(doc.languageId!=='blood'||!e.contentChanges.length)return;
      clearTimeout(timers.get(doc));timers.set(doc,setTimeout(()=>check(doc),180));
    }),
    v.languages.registerCodeActionsProvider({language:'blood'},{
      provideCodeActions(doc,selection){
        if(cache.get(doc)?.version!==doc.version)check(doc);
        const {items,list}=cache.get(doc);
        const start=doc.offsetAt(selection.start),end=doc.offsetAt(selection.end),actions=[];
        for(const [i,issue] of list.entries()){
          if(issue.s>end||issue.e<start)continue;
          const fix=new v.CodeAction(issue.title,v.CodeActionKind.QuickFix);
          fix.diagnostics=[items[i]];
          fix.edit=new v.WorkspaceEdit();
          fix.edit.replace(doc.uri,items[i].range,issue.replace);
          actions.push(fix);
        }
        // Offer an explicit edit for a bare call. Never mark a project function as an error.
        const m=getModel(doc);
        const i=m?.beforeIndex(start+1),word=m?.tokens[i];
        if(word&&word.s<=start&&start<=word.e&&m.tokens[i+1]?.v==='('&&
          !['.','fn','namespace','@'].includes(m.tokens[i-1]?.v)&&!m.at(word.s)&&
          !m.visible(word.s).some(s=>s.label===word.v)){
          const lib=require('./catalog');
          for(const candidate of require('./model').shortNames(word.v)){
            if(candidate.label!==word.v)continue;
            const qualified=lib.escapeName(candidate.entry.name);
            const fix=new v.CodeAction('Use '+qualified,v.CodeActionKind.QuickFix);
            fix.edit=new v.WorkspaceEdit();
            fix.edit.replace(doc.uri,range(doc,word),qualified);
            actions.push(fix);
          }
        }
        return actions;
      }
    },{providedCodeActionKinds:[v.CodeActionKind.QuickFix]}),
    v.commands.registerCommand('bloodComplete.cBindings',async()=>{
      const editor=ui.activeTextEditor;
      if(!editor||editor.selection.isEmpty)return ui.showInformationMessage('Select complete C declarations in a header or text editor first.');
      const source=editor.document.getText(editor.selection);
      const service=await ui.showInputBox({title:'C declarations → Blood',prompt:'Name the external service',value:'Native',
        validateInput:name=>/^[A-Z][A-Za-z0-9_]*$/.test(name)?undefined:'Start with an uppercase letter, for example Raylib.'});
      if(!service)return;
      let draft;
      try{draft=convert(source,service);}catch(e){return ui.showWarningMessage(e.message);}
      const doc=await w.openTextDocument({language:'blood',content:draft.content});
      await ui.showTextDocument(doc,{preview:false,viewColumn:v.ViewColumn.Beside});
    }),
    v.commands.registerCommand('bloodComplete.findBinding',async()=>{
      const records=[];
      for(const doc of w.textDocuments){
        if(doc.languageId!=='blood')continue;
        const m=getModel(doc);
        if(!m)continue;
        for(const e of bindings(m))records.push({label:e.native,description:e.name,detail:w.asRelativePath(doc.uri),
          doc,version:doc.version,e});
      }
      if(!records.length)return ui.showInformationMessage('Open a Blood source file containing an extern service.');
      const hit=await ui.showQuickPick(records,{title:'C symbols in open Blood files',matchOnDescription:true,matchOnDetail:true});
      if(hit&&!hit.doc.isClosed&&hit.version===hit.doc.version)await ui.showTextDocument(hit.doc,
        {selection:range(hit.doc,{s:hit.e.start,e:hit.e.end})});
    }));
  refresh();
}
module.exports={register,matchLinker};
