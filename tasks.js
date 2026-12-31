'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const actions={run:'Run',runFile:'Run File',runBuilt:'Run Existing Executable',build:'Build',release:'Build Release',check:'Check',test:'Test'};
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
function register(v,context){
  const {workspace:w,window:ui,tasks}=v;
  const pending=new Set();
  async function start(action){
    if(!w.isTrusted)throw Error('Running Blood requires a trusted workspace.');
    const doc=ui.activeTextEditor?.document;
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
      const compiler=cfg.get('compilerPath','').trim()||'blood';
      if(action!=='runBuilt'&&compiler!=='blood'&&!path.isAbsolute(compiler))throw Error('Set Blood Complete: Compiler Path to an absolute path.');
      if(action!=='runBuilt'&&compiler!=='blood')await fs.access(compiler);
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
        if(doc.isDirty&&!await doc.save())return;
        if(root && w.textDocuments.some(d=>d.isDirty&&d.uri.scheme==='file'&&d.uri.fsPath.startsWith(root+path.sep)&&d.fileName.endsWith('.blood')))
        throw Error('Save the other modified Blood files in this package first.');
      }
      const processTask=new v.ProcessExecution(program,argv,{cwd});
      const task=new v.Task({type:'bloodComplete',action,entry:file},folder||v.TaskScope.Global,
        actions[action],'Blood Complete',processTask,[]);
      if(action==='build'||action==='release')task.group=v.TaskGroup.Build;
      if(action==='test')task.group=v.TaskGroup.Test;
      task.presentationOptions={reveal:v.TaskRevealKind.Always,panel:v.TaskPanelKind.Dedicated,focus:action.startsWith('run')};
      const exec=await tasks.executeTask(task);
      const exit=await new Promise(resolve=>{
        let status;
        const a=tasks.onDidEndTaskProcess(e=>{if(e.execution===exec)status=e.exitCode;});
        const b=tasks.onDidEndTask(e=>{if(e.execution===exec){a.dispose();b.dispose();resolve(status);}});
      });
      if(exit===undefined)ui.showWarningMessage('Blood task stopped. If the compiler was not found, set Blood Complete: Compiler Path.');
      return exit;
    }finally{
      pending.delete(cwd);
    }
  }
  for(const id of Object.keys(actions))context.subscriptions.push(v.commands.registerCommand('bloodComplete.'+id,
    ()=>start(id).catch(e=>{ui.showErrorMessage('Blood Complete: '+e.message); })));
}
module.exports={register,plan,project};
