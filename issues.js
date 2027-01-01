'use strict';
const path=require('node:path');

// Support compiler locations, multi-line arrow reports and runtime traps.
// Never invent a source location for an unlocated linker error.
function parse(line,previous=''){
  line=line.trim();
  const loc=line.match(/\.blood:(\d+)(?::(\d+))?(?=[:\s)\]]|$)/i);
  if(!loc)return;
  let left=line.slice(0,loc.index+6),right=line.slice(loc.index+loc[0].length).replace(/^[\s:)\]-]+/,'');
  let header='';
  const at=left.lastIndexOf(' at ');
  if(at>=0){header=left.slice(0,at);left=left.slice(at+4);}
  else{
    const prefix=left.match(/^(?:(?:error|warning|warn|failed|fatal)(?:\[[^\]]+\])?\s*:?\s+|(?:-->|:::|at|[╭┌]─*\[?)\s*)/i);
    if(prefix){header=prefix[0].trim();left=left.slice(prefix[0].length);}
  }
  const file=left.trim().replace(/^["'[(]/,'');
  if(!file||file.length>1024||!Number(loc[1])||Number(loc[1])>1e7||Number(loc[2])>1e7)return;
  const prior=/^(?:error|warn(?:ing)?|failed|fatal|blood trap)\b/i.test(previous)?previous:'';
  const message=right||prior||header;
  if(!message||/^(?:-->|:::|at|[╭┌]─*\[?)$/.test(message))return;
  return {file,line:Number(loc[1])-1,column:Math.max(0,Number(loc[2]||1)-1),message,
    warning:/^warn(?:ing)?\b/i.test(right||prior)||/^warn(?:ing)?\b/i.test(header)};
}

function tracker(v,context){
  const collection=v.languages.createDiagnosticCollection('Blood Complete CLI');
  const groups=new Map();
  function clear(cwd){
    const group=groups.get(cwd);
    if(!group)return;
    for(const {uri} of group.files.values())collection.delete(uri);
    groups.delete(cwd);
  }
  context.subscriptions.push(collection,
    v.workspace.onDidChangeTextDocument(e=>{
      if(!e.contentChanges.length||e.document.uri.scheme!=='file')return;
      const file=e.document.uri.fsPath;
      for(const [cwd,group] of groups){
        const rel=path.relative(cwd,file);
        if(rel.startsWith('..'+path.sep)||path.isAbsolute(rel))continue;
        group.edited.add(file);
        if(group.files.delete(file))collection.delete(e.document.uri);
      }
    }),
    v.commands.registerCommand('bloodComplete.clearProblems',()=>{groups.clear();collection.clear();}));
  return cwd=>{
    clear(cwd);
    const group={files:new Map(),edited:new Set()};
    groups.set(cwd,group);
    const seen=new Set();
    let previous='';
    return (line,located)=>{
      if(groups.get(cwd)!==group||seen.size>=500)return;
      const issue=located||parse(line,previous);
      if(line.trim())previous=line.trim();
      if(!issue)return;
      const file=path.resolve(cwd,issue.file),rel=path.relative(cwd,file);
      if(rel.startsWith('..'+path.sep)||path.isAbsolute(rel)||group.edited.has(file))return;
      const {line:row,column:col,message,warning}=issue;
      const key=JSON.stringify([file,row,col,message,warning]);
      if(seen.has(key))return;
      seen.add(key);
      const bucket=group.files.get(file)||{uri:v.Uri.file(file),items:[]};
      const range=new v.Range(row,col,row,col+1);
      const item=new v.Diagnostic(range,message,warning?v.DiagnosticSeverity.Warning:v.DiagnosticSeverity.Error);
      item.source='Blood CLI';
      bucket.items.push(item);
      group.files.set(file,bucket);
      collection.set(bucket.uri,bucket.items.slice());
    };
  };
}
module.exports={parse,tracker};
