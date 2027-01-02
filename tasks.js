'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const {compilerPath}=require('./server');
const {consoleTab,plain}=require('./runner');
const {tracker}=require('./issues');
const winlibs=require('./winlibs');
const actions={run:'Run',runFile:'Run File',runBuilt:'Run Existing Executable',build:'Build',release:'Build Release',check:'Check',test:'Test',lint:'Lint'};
async function project(file,limit){
  let dir=path.dirname(file);
  for(;;){
    for(const name of ['package.blood','workspace.blood']){
      try{if((await fs.stat(path.join(dir,name))).isFile())return dir;}
      catch(e){if(e.code!=='ENOENT')throw e;}
    }
    if(dir===limit||dir===path.dirname(dir))return;
    dir=path.dirname(dir);
  }
}
function plan(action,file,root,args=[]){
  if(action==='run'||action==='runFile'){
    const single=action==='runFile'||!root;
    if(single&&/^(package|workspace)\.blood$/i.test(path.basename(file)))
      throw Error('Select a source file to run, not the package manifest.');
    return ['run',...(single?[file]:[]),...(args.length?['--',...args]:[])];
  }
  if(!root)throw Error('Open a Blood package to '+action+'. A standalone file supports Run only.');
  return action==='release'?['build','--release']:[action];
}
function register(v,context,getModel){
  const {workspace:w,window:ui}=v;
  const begin=tracker(v,context);
  const tabs=new Map(),active=new Map();
  const log=ui.createOutputChannel('Blood Commands');
  const failures=ui.createOutputChannel('Blood Failures');
  function failure(e){
    if(ui.showErrorMessage&&/compiler path|ENOENT|EACCES/i.test(e.message)){
      ui.showErrorMessage('Could not start Blood. Check your compiler setup.','Open Welcome')
        .then(choice=>{if(choice)v.commands.executeCommand('bloodComplete.home');});
    }
    log.appendLine('Blood Complete: '+plain(e.message));
    log.show(true);
  }
  context.subscriptions.push(log,failures,
    v.commands.registerCommand('bloodComplete.showFailures',()=>failures.show(true)),{dispose(){for(const tab of tabs.values())tab.dispose();}},
    v.commands.registerCommand('bloodComplete.showCommandLog',()=>log.show(true)),
    v.commands.registerCommand('bloodComplete.stop',async()=>{
      if(active.size===1)return active.values().next().value.stop();
      if(!active.size)return;
      const selected=await ui.showQuickPick([...active.keys()],{title:'Stop Blood in…'});
      if(selected)active.get(selected)?.stop();
    }));
  const pending=new Set();
  async function start(action,selectedDoc,filter,token,output){
    if(!w.isTrusted)throw Error('Running Blood requires a trusted workspace.');
    const doc=selectedDoc||ui.activeTextEditor?.document;
    if(!doc||doc.languageId!=='blood')throw Error('Open a Blood file first.');
    if(doc.isUntitled){await v.commands.executeCommand('workbench.action.files.save');return;}
    if(doc.uri.scheme!=='file')throw Error('Open a Blood file on disk.');
    const folder=w.getWorkspaceFolder(doc.uri), file=doc.uri.fsPath;
    const root=action==='runFile'?undefined:await project(file,folder?.uri.fsPath);
    const cwd=root||path.dirname(file);
    if(pending.has(cwd))throw Error('A Blood task is already running here. Stop it in the terminal first.');
    pending.add(cwd);
    try{
      const cfg=w.getConfiguration('bloodComplete',doc.uri);
      const compiler=compilerPath(cfg.get('compilerPath','').trim());
      if(action!=='runBuilt'&&!compiler)throw Error('Set Blood Complete: Compiler Path to an absolute path.');
      if(action!=='runBuilt'&&compiler)await fs.access(compiler);
      const args=['run','runFile','runBuilt'].includes(action)?cfg.get('runArguments',[]):[];
      if(!Array.isArray(args)||args.some(x=>typeof x!=='string'))throw Error('Run Arguments must be a list of strings.');
      let program=compiler,argv;
      if(action==='runBuilt'){
        const chosen=await ui.showOpenDialog({title:'Run an existing program without building',openLabel:'Run',
          defaultUri:v.Uri.file(cwd),canSelectMany:false,canSelectFolders:false,canSelectFiles:true,
          filters:process.platform==='win32'?{Executable:['exe']}:undefined});
        if(!chosen?.length)return;
        if(chosen[0].scheme!=='file'||!w.isTrusted)throw Error('Choose a local executable in a trusted workspace.');
        program=chosen[0].fsPath;
        if(process.platform==='win32'&&!/\.exe$/i.test(program))throw Error('Choose an .exe file.');
        argv=args;
      }else{
        argv=plan(action,file,root,args);
        if(selectedDoc){
          if(!root||doc.isDirty)throw Error('Save the test file inside a Blood package.');
          argv=['test',...(filter?['-k',filter]:[]),'.'+path.sep+path.relative(cwd,file)];
        }
        if(doc.isDirty&&!await doc.save())return;
        if(root && w.textDocuments.some(d=>d.isDirty&&d.uri.scheme==='file'&&d.uri.fsPath.startsWith(root+path.sep)&&d.fileName.endsWith('.blood')))
        throw Error('Save the other modified Blood files in this package first.');
      }
      if(!w.isTrusted)throw Error('Running Blood requires a trusted workspace.');
      if(token?.isCancellationRequested)return;
      const key=JSON.stringify([cwd,action]);
      let tab=tabs.get(key);
      if(!tab){
        tab=consoleTab(v,actions[action],()=>tabs.delete(key));
        tabs.set(key,tab);
      }
      active.set(cwd,tab);
      const mark=action==='runBuilt'?undefined:begin(cwd);
      const link=mark&&require('./native').matchLinker(v,cwd,mark,getModel);
      const suggestions=new Set();
      const tail=[];
      const report=line=>{
        mark?.(line);link?.(line);output?.(line);
        if(mark&&/(undefined (symbol|reference)|unresolved external symbol)/i.test(line)){
          const hit=winlibs.lookup(line);
          if(hit)suggestions.add(hit);
        }
        if(line.trim()){tail.push(line.slice(0,1000));if(tail.length>12)tail.shift();}
      };
      const started=Date.now();
      const cancellation=token?.onCancellationRequested(()=>tab.stop());
      let result;
      try{result=await tab.run({program,argv,cwd,report,interactive:action.startsWith('run')});}
      finally{cancellation?.dispose();}
      const {code,status,stopped}=result;
      const summary=plain('['+new Date(started).toLocaleTimeString()+'] '+actions[action]+
        (filter?' · '+filter:'')+' · '+status+' · '+(Date.now()-started)+' ms · '+cwd);
      log.appendLine(summary);
      if(!stopped&&code!==0){
        const tips=suggestions.size?'Windows libraries to check (Blood Complete: Find Windows Library)\n'+winlibs.summary(suggestions):'';
        if(tips){tab.note(tips);output?.(tips.replace(/\n/g,'\r\n'));}
        failures.appendLine([summary,...tail,tips].join('\n'));
      }
      return code;
    }finally{
      active.delete(cwd);
      pending.delete(cwd);
    }
  }
  for(const id of Object.keys(actions))context.subscriptions.push(v.commands.registerCommand('bloodComplete.'+id,
    ()=>start(id).catch(failure)));
  return (doc,filter,token,output)=>start('test',doc,filter,token,output);
}
module.exports={register,plan,project};
