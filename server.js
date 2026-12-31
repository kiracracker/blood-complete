'use strict';
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {connect}=require('./rpc');
const uriOf=doc=>pathToFileURL(doc.uri.fsPath).href;

// Resolve PATH explicitly so Windows never auto-launches a workspace-local blood.exe.
function compilerPath(value){
  if(value&&value!=='blood')return path.isAbsolute(value)?value:undefined;
  const name=process.platform==='win32'?'blood.exe':'blood';
  for(const raw of (process.env.PATH||'').split(path.delimiter)){
    const dir=raw.replace(/^"|"$/g,'');
    if(!path.isAbsolute(dir))continue;
    const file=path.join(dir,name);
    try{
      if(require('node:fs').statSync(file).isFile())return file;
    }catch{/* Try the next PATH entry. */}
  }
}

function register(v,context){
  const w=v.workspace, sessions=new Map();
  const output=v.window.createOutputChannel('Blood Complete');
  const diagnostics=v.languages.createDiagnosticCollection('Blood');
  const log=line=>output.appendLine(String(line));
  const pos=p=>new v.Position(p.line,p.character);
  const range=r=>new v.Range(pos(r.start),pos(r.end));
  function location(l){
    const uri=v.Uri.parse(l.uri||l.targetUri);
    if(uri.scheme==='file')return new v.Location(uri,range(l.range||l.targetSelectionRange));
  }
  function symbol(s){
    const item=new v.DocumentSymbol(s.name,s.detail||'',s.kind-1,range(s.range),range(s.selectionRange));
    item.children=(s.children||[]).map(symbol);
    return item;
  }
  function start(folder,compiler){
    const docs=new Map();
    function notify(method,p){
      if(method!=='textDocument/publishDiagnostics')return;
      const doc=docs.get(p.uri)?.doc;
      if(!doc||(p.version!=null&&p.version!==doc.version))return;
      diagnostics.set(doc.uri,p.diagnostics.map(d=>{
        const item=new v.Diagnostic(range(d.range),d.message,(d.severity||1)-1);
        item.source='Blood';
        return item;
      }));
    }
    const client=connect(compiler,folder.uri.fsPath,uriOf(folder),log,notify);
    client.onStop=()=>{for(const {doc} of docs.values())diagnostics.delete(doc.uri);};
    let caps;
    function sync(record){
      if(!caps||client.dead||record.version===record.doc.version)return;
      const {doc}=record,uri=uriOf(doc),version=doc.version,text=doc.getText();
      if(record.version===undefined)
        client.send({method:'textDocument/didOpen',params:{textDocument:{uri,version,text,languageId:'blood'}}});
      else client.send({method:'textDocument/didChange',params:{textDocument:{uri,version},contentChanges:[{text}]}});
      record.version=version;
    }
    client.ready.then(c=>{caps=c;for(const record of docs.values())sync(record);});
    function close(doc){
      const uri=uriOf(doc),record=docs.get(uri);
      if(!record)return;
      clearTimeout(record.timer);
      if(record.version!==undefined)client.send({method:'textDocument/didClose',params:{textDocument:{uri}}});
      diagnostics.delete(doc.uri);
      docs.delete(uri);
    }
    function track(doc,change){
      const uri=uriOf(doc);
      if(doc.languageId!=='blood'||doc.getText().length>1000000)return close(doc);
      const record=docs.get(uri)||{doc};
      docs.set(uri,record);
      clearTimeout(record.timer);
      if(change)record.timer=setTimeout(()=>sync(record),150);
      else sync(record);
    }
    async function query(method,doc,position,token,query){
      const version=doc?.version;
      const c=caps||await client.ready;
      if(!c?.[method+'Provider']||client.dead)return;
      const params={query};
      if(doc){
        const uri=uriOf(doc),record=docs.get(uri);
        if(!record||record.doc!==doc||version!==doc.version)return;
        sync(record);
        params.textDocument={uri};
        if(position)params.position={line:position.line,character:position.character};
      }
      const result=await client.request(method==='workspaceSymbol'?'workspace/symbol':'textDocument/'+method,params,2500,token);
      if(!result||token?.isCancellationRequested||doc?.version!==version||client.dead)return;
      if(method==='hover')return result.contents;
      if(method==='definition')return [result].flat().map(location).filter(Boolean);
      if(method==='documentSymbol')return result.map(symbol);
      if(method==='foldingRange')return result.map(r=>new v.FoldingRange(r.startLine,r.endLine));
      return result.map(s=>{
        const loc=location(s.location);
        return loc&&new v.SymbolInformation(s.name,s.kind-1,s.containerName||'',loc);
      }).filter(Boolean);
    }
    return {client,track,close,query,docs,save(doc){
      if(!caps?.textDocumentSync?.save||!docs.has(uriOf(doc)))return;
      track(doc);
      client.send({method:'textDocument/didSave',params:{textDocument:{uri:uriOf(doc)}}});
    }};
  }
  function folderOf(doc){
    if(w.isTrusted&&doc.uri.scheme==='file')return w.getWorkspaceFolder(doc.uri);
  }
  function session(doc){return sessions.get(folderOf(doc)?.uri.fsPath);}
  function open(doc,change=false){
    if(doc.languageId!=='blood')return;
    const folder=folderOf(doc);
    if(!folder||folder.uri.scheme!=='file')return;
    const key=folder.uri.fsPath;
    if(!sessions.has(key)){
      const cfg=w.getConfiguration('bloodComplete',doc.uri);
      if(!cfg.get('languageServer',true))return;
      const compiler=compilerPath(cfg.get('compilerPath','').trim());
      if(!compiler){
        sessions.set(key,null);
        return log('Blood not found. Set Blood Complete: Compiler Path, then restart the server.');
      }
      sessions.set(key,start(folder,compiler));
    }
    sessions.get(key)?.track(doc,change);
  }
  function dispose(){
    for(const s of sessions.values()){
      if(!s)continue;
      for(const {doc} of s.docs.values())s.close(doc);
      s.client.stop();
    }
    sessions.clear();
  }
  function restart(){dispose();w.textDocuments.forEach(doc=>open(doc));}
  function provide(method,doc,position,token,fallback,render=x=>x){
    const s=session(doc);
    if(!s||s.client.dead||!s.docs.has(uriOf(doc)))return fallback();
    return s.query(method,doc,position,token).then(value=>
      value&&(!Array.isArray(value)||value.length)?render(value):fallback()
    ).catch(err=>{log(err);return fallback();});
  }
  context.subscriptions.push({dispose},output,diagnostics,
    w.onDidOpenTextDocument(doc=>open(doc)),
    w.onDidCloseTextDocument(doc=>session(doc)?.close(doc)),
    w.onDidChangeTextDocument(e=>{if(e.contentChanges.length)open(e.document,true);}),
    w.onDidSaveTextDocument(doc=>session(doc)?.save(doc)),
    w.onDidGrantWorkspaceTrust(restart),w.onDidChangeWorkspaceFolders(restart),
    w.onDidChangeConfiguration(e=>{
      if(['compilerPath','languageServer'].some(k=>e.affectsConfiguration('bloodComplete.'+k)))restart();
    }),
    v.commands.registerCommand('bloodComplete.restartServer',()=>{restart();output.show(true);}),
    v.languages.registerFoldingRangeProvider({scheme:'file',language:'blood'},{
      provideFoldingRanges:(doc,_,token)=>provide('foldingRange',doc,null,token,()=>undefined)
    }),
    v.languages.registerWorkspaceSymbolProvider({
      async provideWorkspaceSymbols(query,token){
        const results=await Promise.all([...sessions.values()].filter(Boolean).map(s=>
          s.query('workspaceSymbol',null,null,token,query).catch(log)));
        return results.flat().filter(Boolean);
      }
    }));
  restart();
  return provide;
}
module.exports={register};
