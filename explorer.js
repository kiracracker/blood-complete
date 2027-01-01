'use strict';
const {scan}=require('./model');

// Tokenize before looking for test declarations to ignore comments and strings.
function discover(text){
  const {tokens}=scan(text),found=[];
  let line=0,lastNewline=-1;
  for(let i=0;i<tokens.length-2;i++){
    const a=tokens[i],label=tokens[i+1];
    if(a.v!=='test'||!label.literal||tokens[i+2].v!=='{')continue;
    const name=text.slice(label.s+1,label.e-1);
    let next;
    while((next=text.indexOf('\n',lastNewline+1))!==-1&&next<a.s){lastNewline=next;line++;}
    found.push({name,line,col:a.s-lastNewline-1});
  }
  return found;
}
function selectable(tests){
  // -k is a name filter. Keep ambiguous names as a single file suite.
  return tests.length<=300&&tests.every(t=>t.name.trim()&&!/^[\s-]|[\\\r\n"\x00]/.test(t.name)&&
    !tests.some(other=>other!==t&&other.name.toLowerCase().includes(t.name.toLowerCase())));
}
function register(v,context,execute){
  const w=v.workspace;
  const controller=v.tests.createTestController('bloodComplete.tests','Blood');
  const pending=new Map();
  let disposed=false,epoch=0,started=false;
  const key=uri=>uri.toString();
  const allowed=uri=>uri.scheme==='file'&&w.isTrusted&&w.getWorkspaceFolder(uri)&&
    uri.fsPath.endsWith('.blood')&&!/[\\/](?:node_modules|\.git|\.blood|target)[\\/]/.test(uri.fsPath);
  function remove(uri){pending.delete(key(uri));controller.items.delete(key(uri));}
  async function update(uri){
    if(!allowed(uri))return;
    const id=key(uri),ticket={};
    pending.set(id,ticket);
    try{
      const doc=w.textDocuments.find(d=>key(d.uri)===id);
      let text;
      if(doc)text=doc.getText();
      else{
        if((await w.fs.stat(uri)).size>1000000){if(pending.get(id)===ticket)remove(uri);return;}
        text=Buffer.from(await w.fs.readFile(uri)).toString('utf8');
      }
      if(disposed||pending.get(id)!==ticket||!allowed(uri))return;
      const found=text.length<=1000000?discover(text):[];
      if(!found.length)return remove(uri);
      const file=controller.createTestItem(id,w.asRelativePath(uri),uri);
      if(selectable(found)){
        for(const t of found){
          const child=controller.createTestItem(id+'#'+encodeURIComponent(t.name),t.name,uri);
          child.range=new v.Range(t.line,t.col,t.line,t.col+4);
          file.children.add(child);
        }
      }else file.description=found.length+' tests · run as a file';
      controller.items.add(file);
    }catch{if(pending.get(id)===ticket)remove(uri);}
    finally{if(pending.get(id)===ticket)pending.delete(id);}
  }
  async function refresh(token){
    started=true;
    const id=++epoch;
    pending.clear();controller.items.replace([]);
    if(!w.isTrusted||disposed)return;
    const files=await w.findFiles('**/*.blood','**/{node_modules,.git,.blood,target}/**',undefined,token);
    for(let i=0;i<files.length;i+=8){
      if(id!==epoch||disposed||token?.isCancellationRequested)return;
      await Promise.all(files.slice(i,i+8).map(update));
    }
  }
  controller.refreshHandler=refresh;
  controller.resolveHandler=async item=>{
    if(!item&&!started){started=true;await refresh();}
  };
  const watcher=w.createFileSystemWatcher('**/*.blood');
  const changed=uri=>{if(started)void update(uri);};
  context.subscriptions.push(controller,watcher,watcher.onDidCreate(changed),watcher.onDidChange(changed),
    watcher.onDidDelete(remove),w.onDidSaveTextDocument(doc=>changed(doc.uri)),
    w.onDidGrantWorkspaceTrust(()=>{if(started)void refresh();}),
    w.onDidChangeWorkspaceFolders(()=>{if(started)void refresh();}),
    {dispose(){disposed=true;epoch++;pending.clear();}});
  controller.createRunProfile('Run Blood Tests',v.TestRunProfileKind.Run,async(request,token)=>{
    const run=controller.createTestRun(request);
    try{
      const excluded=new Set((request.exclude||[]).map(item=>item.id));
      const jobs=new Map();
      function collect(item){
        if(excluded.has(item.id)||excluded.has(item.parent?.id))return;
        if(item.children.size)item.children.forEach(collect);
        else jobs.set(item.id,item);
      }
      if(request.include)request.include.forEach(collect);
      else controller.items.forEach(collect);
      for(const item of jobs.values())run.enqueued(item);
      for(const item of jobs.values()){
        if(token.isCancellationRequested){run.skipped(item);continue;}
        run.started(item);
        const start=Date.now();
        try{
          if(!allowed(item.uri))throw Error('Open a trusted local Blood workspace.');
          const doc=await w.openTextDocument(item.uri);
          if(doc.isDirty)throw Error('Save this test file before running it.');
          if(item.parent){
            const tests=discover(doc.getText());
            if(!selectable(tests)||!tests.some(t=>t.name===item.label))
              throw Error('The test list changed. Refresh Blood tests.');
          }
          const code=await execute(doc,item.parent?item.label:undefined,token,
            line=>run.appendOutput(line+'\r\n',undefined,item));
          const elapsed=Date.now()-start;
          if(token.isCancellationRequested)run.skipped(item);
          else if(code===0)run.passed(item,elapsed);
          else if(code===undefined)run.errored(item,new v.TestMessage('Blood stopped. See the terminal.'),elapsed);
          else run.failed(item,new v.TestMessage('Blood test exited with code '+code+'. See test output.'),elapsed);
        }catch(e){run.errored(item,new v.TestMessage(e.message));}
      }
    }finally{run.end();}
  },true);
}
module.exports={register,discover,selectable};
