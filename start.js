'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {validName}=require('./model');
const {convert}=require('./bindings');
const {compilerPath}=require('./server');
const tools=require('./toolchain');

function validate(name){
  if(!/^[a-z][a-z0-9_]{0,62}$/.test(name)||!validName(name)||/^(con|prn|aux|nul|com\d|lpt\d|std)$/.test(name))
    return 'Use a lowercase name like hello_world. Avoid keywords and reserved names.';
}
async function scaffold(parent,name,kind){
  if(validate(name)||!['hello','tests','player'].includes(kind))throw Error('Invalid project name or template.');
  const dir=path.join(parent,name);
  const body=kind==='player'?(await fs.readFile(path.join(__dirname,'playground.blood'),'utf8')).replace(/^namespace playground/,'namespace '+name):
    'namespace '+name+'\n\n'+(kind==='tests'?
    'fn greet() -> str {\n    "Hello, Blood!\\n"\n}\n\n':'')+
    'pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {\n    std.sys.Stdio.write_out('+
    (kind==='tests'?'greet()':'"Hello, Blood!\\n"')+')?\n}\n'+
    (kind==='tests'?'\ntest "returns the greeting" {\n    assert greet() == "Hello, Blood!\\n"\n}\n':'');
  const main=path.join(dir,'main.blood');
  await fs.mkdir(dir);
  const created=[];
  try{
    for(const [file,text] of [[path.join(dir,'package.blood'),'Package { name: "'+name+'", version: "0.1.0", entry: "'+name+'.main" }\n'],[main,body]]){
      await fs.writeFile(file,text,{flag:'wx'});created.push(file);
    }
  }catch(e){
    for(const file of created)await fs.unlink(file).catch(()=>{});
    await fs.rmdir(dir).catch(()=>{});throw e;
  }
  return main;
}

// Accept include guards, but don't silently generate bindings for inactive
// conditional branches, altered packing, macro bodies or C++ wrappers.
function header(source,service){
  if(source.length>100000||source.includes('\0'))throw Error('Select a text header under 100,000 characters or use a smaller selection.');
  let s=source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,' ').trim();
  const guard=s.match(/^#\s*ifndef\s+(\w+)\s*\n\s*#\s*define\s+\1[ \t]*\r?\n([\s\S]*)\n\s*#\s*endif\s*$/);
  if(guard)s=guard[2];
  s=s.replace(/^\s*#\s*(?:pragma\s+once|include\s*[<"][^\n>"]+[>"])\s*$/gm,'');
  if(/^\s*#|extern\s+"C"|\\\r?\n/m.test(s))throw Error('Header uses macros, conditional code or C++ wrappers. Select simple declarations and use Generate Bindings from C Selection.');
  const draft=convert(s,service);
  if(!draft.symbols.length&&!draft.content.includes('@repr(C)'))throw Error('No supported declarations found. Try selecting individual C prototypes.');
  return draft;
}
function register(v,context){
  const w=v.workspace,ui=v.window,commands=v.commands;
  const cfg=()=>w.getConfiguration('bloodComplete');
  const compiler=()=>compilerPath(cfg().get('compilerPath','').trim());
  const trusted=()=>{if(!w.isTrusted)throw Error('Open a trusted folder to configure or run Blood.');};
  const chooseFile=async(title,filters)=>(await ui.showOpenDialog({title,filters,canSelectMany:false,canSelectFiles:true,canSelectFolders:false}))?.[0];
  async function project(){
    const selected=await ui.showQuickPick([
      {label:'Hello, Blood!',detail:'A small program that writes to standard output.',id:'hello'},
      {label:'Function and test',detail:'Follow a call to greet() and run its test.',id:'tests'},
      {label:'Player scoreboard',detail:'Explore structs, methods, interpolation and a test.',id:'player'}
    ],{title:'New Blood project · Choose a template'});
    if(!selected)return;
    const name=await ui.showInputBox({title:'New Blood project · Name',value:'hello_blood',validateInput:validate});
    if(!name)return;
    const parent=(await ui.showOpenDialog({title:'Create '+name+' inside…',openLabel:'Select parent folder',canSelectFiles:false,canSelectFolders:true,canSelectMany:false}))?.[0];
    if(!parent)return;
    if(parent.scheme!=='file')throw Error('Choose a local folder.');
    let file;
    try{file=await scaffold(parent.fsPath,name,selected.id);}
    catch(e){if(e.code==='EEXIST')throw Error('That folder already exists. Pick a new name.');throw e;}
    const uri=v.Uri.file(file);
    await ui.showTextDocument(await w.openTextDocument(uri),{preview:false});
    const open='Open project folder',run='Run';
    const action=await ui.showInformationMessage(name+' is ready.',...(compiler()&&w.isTrusted?[run]:[]),open);
    if(action===open)return commands.executeCommand('vscode.openFolder',v.Uri.file(path.dirname(file)),true);
    if(action===run){
      const editor=await ui.showTextDocument(uri);
      if(ui.activeTextEditor!==editor||editor.document.uri.fsPath!==file)return;
      return commands.executeCommand('bloodComplete.run');
    }
  }
  async function importHeader(selected){
    const uri=selected instanceof v.Uri && selected.path.toLowerCase().endsWith('.h')?selected:await chooseFile('Import C header',{Headers:['h']});
    if(!uri)return;
    if((await w.fs.stat(uri)).size>400000)throw Error('Header too large. Select only the declarations you need.');
    const doc=await w.openTextDocument(uri);
    const service=await ui.showInputBox({title:'Name the external service',value:'Native',
      validateInput:s=>/^[A-Z]\w*$/.test(s)?undefined:'Start with a capital letter.'});
    if(!service)return;
    const draft=header(doc.getText(),service);
    const text=await w.openTextDocument({language:'blood',content:draft.content});
    await ui.showTextDocument(text,{preview:false});
    ui.showInformationMessage(draft.symbols.length+' functions drafted · '+draft.skipped.length+' skipped. Review types and linking before use.');
  }
  let installing=false,panel;
  async function configure(file){
    trusted();
    await cfg().update('compilerPath',file,v.ConfigurationTarget.Global);
    ui.showInformationMessage('Blood compiler selected. '+file);
  }
  async function locate(){
    trusted();
    const uri=await chooseFile('Select the Blood executable',process.platform==='win32'?{Compiler:['exe']}:undefined);
    if(!uri)return;
    if(uri.scheme!=='file'||!/^blood(?:\.exe)?$/i.test(path.basename(uri.fsPath)))throw Error('Choose blood or blood.exe.');
    const answer=await ui.showInformationMessage('Check this compiler with --version and use it for Blood projects?',{modal:true,detail:uri.fsPath},'Use compiler');
    if(answer==='Use compiler'){await tools.probe(uri.fsPath);await configure(uri.fsPath);}
  }
  async function install(){
    trusted();
    if(installing)return;
    const info=tools.release();
    if(!info)throw Error('No bundled download information for this platform. Choose an existing compiler.');
    installing=true;
    try{
      const ok=await ui.showInformationMessage('Install Blood '+info.version+' for Blood Complete?',{modal:true,
        detail:'Download '+info.name+' from github.com/anomalyco/blood and verify its SHA-256. Use this version in VS Code. Existing installations and PATH stay unchanged.'+
        (process.platform==='win32'?' The Windows build is experimental.':'')},'Install and use');
      if(ok!=='Install and use')return;
      const file=await ui.withProgress({location:v.ProgressLocation.Notification,title:'Installing Blood',cancellable:true},async(p,token)=>{
        const abort=new AbortController();
        const sub=token.onCancellationRequested(()=>abort.abort());
        try{return await tools.install(context.globalStorageUri.fsPath,info,abort.signal,message=>p.report({message}));}
        finally{sub.dispose();}
      });
      await configure(file);
    }finally{installing=false;}
  }
  const actions={newProject:project,importHeader,chooseCompiler:locate,installCompiler:install,
    checkCompiler:async()=>{trusted();const file=compiler();const ver=await tools.probe(file);ui.showInformationMessage('Blood '+ver+' · '+file);}};
  const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(e){if(e.name!=='AbortError')ui.showErrorMessage('Blood Complete: '+e.message);}};
  async function refresh(){
    if(!panel)return;
    const target=panel,exe=compiler();
    let found=false;
    if(exe)found=await fs.stat(exe).then(s=>s.isFile(),()=>false);
    if(panel===target)target.webview.postMessage({type:'status',trusted:w.isTrusted,file:found?exe:'',version:tools.release()?.version});
  }
  function home(){
    if(panel){panel.reveal();return;}
    const web=ui.createWebviewPanel('bloodComplete.home','Blood Complete',v.ViewColumn.Active,{enableScripts:true,localResourceRoots:[]});
    panel=web;
    web.iconPath=v.Uri.joinPath(context.extensionUri,'icon.png');
    const receive=web.webview.onDidReceiveMessage(safeMessage);
    async function safeMessage(key){
      if(panel!==web||typeof key!=='string')return;
      if(key==='ready')return refresh();
      if(key==='library')return safe(()=>require('./welcome').library(v))();
      if(key==='playground'||Object.hasOwn(actions,key))await safe(()=>commands.executeCommand('bloodComplete.'+key))();
      await refresh();
    }
    web.onDidDispose(()=>{receive.dispose();panel=undefined;});
    web.webview.html=require('./welcome').render();
  }
  for(const [id,fn] of Object.entries({...actions,home}))context.subscriptions.push(commands.registerCommand('bloodComplete.'+id,safe(fn)));
  context.subscriptions.push({dispose:()=>panel?.dispose()},w.onDidChangeConfiguration(e=>{if(e.affectsConfiguration('bloodComplete.compilerPath'))refresh();}),w.onDidGrantWorkspaceTrust(refresh));
  if(context.globalState&&!context.globalState.get('welcome4')){
    context.globalState.update('welcome4',true);
    ui.showInformationMessage('Blood Complete 4 is ready. Create a project, set up Blood or explore the playground.','Open Welcome')
      .then(answer=>{if(answer)home();});
  }
}
module.exports={register,validate,scaffold,header};
