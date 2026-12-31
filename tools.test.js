'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {project,plan,register}=require('./tasks'),{help}=require('./help');
const {analyze}=require('./model'),lib=require('./catalog');
test('all indexed functions have a signature explanation and an example',()=>{
  let count=0;
  for(const entry of lib.data.symbols.filter(e=>['fn','operation'].includes(e.kind))){
    const result=help({entry});
    assert.ok(result.description&&result.code.includes('('),entry.name);
    count++;
  }
  assert.ok(count>=6103);
});
test('service bindings expose correct calls and field names',()=>{
 const text='struct Color {\n r:u8\n g:u8\n b:u8\n a:u8\n}\nextern service Media {\n fn load(path:std.ffi.CStr) -> i32 = "media_load"\n}\nMedia.load';
 const m=analyze(text),s=m.at(text.length-1);
 assert.equal(help(s).code,'Media.load(c"Hello")');
 assert.doesNotMatch(s.entry.sig,/=/);
 assert.equal(m.types.get('Color').fields.size,4);
});
test('local documentation and receiver calls',()=>{
 const text='struct Player { score:u64 }\n/// Shows the score\nfn Player.show(p:Player) -> u64 {p.score}\nlet hero = Player {score:5}\nhero.show';
 const h=help(analyze(text).at(text.length-1));
 assert.match(h.description,/Shows the score/);assert.equal(h.code,'hero.show()');
});
test('nearest project and workspace boundary',async t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'blood-test-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const dir=path.join(base,'game files');fs.mkdirSync(dir);
 const file=path.join(dir,'sample.blood');
 fs.writeFileSync(path.join(base,'workspace.blood'),'');
 assert.equal(await project(file,dir),undefined);
 assert.equal(await project(file,base),base);
 fs.writeFileSync(path.join(dir,'package.blood'),'');
 assert.equal(await project(file,base),dir);
});
test('arguments stay separate and standalone mode does not guess a build target',()=>{
 const file=path.resolve('demo file.blood'),args=['a b','& whoami'];
 assert.deepEqual(plan('run',file,null,args),['run',file,'--',...args]);
 assert.throws(()=>plan('build',file,null,args));
 assert.deepEqual(plan('run',file,'.',args),['run','--',...args]);
 assert.deepEqual(plan('run',file,'.'),['run']);
 assert.deepEqual(plan('runFile',file,'.'),['run',file]);
 assert.deepEqual(plan('build',file,'.',args),['build']);
 assert.deepEqual(plan('check',file,'.',args),['check']);
 assert.deepEqual(plan('release',file,'.',[]),['build','--release']);
});
test('restricted mode never starts a process',async()=>{
 let blocked=false,commands={};
 register({workspace:{isTrusted:false},window:{showErrorMessage:m=>blocked=m.includes('trusted')},
 commands:{registerCommand:(id,f)=>{commands[id]=f;}}},{subscriptions:[]});
 await commands['bloodComplete.run']();assert.ok(blocked);
});

test('compiler smoke test with task events and real processes',{skip:!process.env.BLOOD_SAMPLE},async()=>{
 const {spawn}=require('node:child_process');
 const events=new (require('node:events').EventEmitter)();
 const commands={};
 const file=process.env.BLOOD_SAMPLE;
 const doc={languageId:'blood',uri:{scheme:'file',fsPath:file}};
 const output=[];
 const listen=name=>fn=>{events.on(name,fn);return {dispose:()=>events.off(name,fn)};};
 const api={
   commands:{registerCommand:(id,handler)=>{commands[id]=handler;}},
   workspace:{isTrusted:true,textDocuments:[doc],getWorkspaceFolder:()=>({uri:{fsPath:path.dirname(file)}}),
     getConfiguration:()=>({get:(key,val)=>val})},
   window:{activeTextEditor:{document:doc},showErrorMessage:m=>assert.fail(m)},
   Task:class{constructor(def,scope,name,source,exec){this.execution=exec;}},
   ProcessExecution:class{constructor(command,args,options){Object.assign(this,{command,args,options});}},
   TaskGroup:{Build:1,Test:2},TaskRevealKind:{Always:1},TaskPanelKind:{Dedicated:1},
   tasks:{onDidEndTaskProcess:listen('process'),onDidEndTask:listen('end'),
    executeTask:async task=>{
      const {command,args,options}=task.execution;
      const p=spawn(command,args,{...options,windowsHide:true});
      const execution={task};
      for(const stream of [p.stdout,p.stderr])stream.on('data',s=>output.push(s.toString()));
      p.on('close',exitCode=>{events.emit('process',{execution,exitCode});events.emit('end',{execution});});
      return execution;
    }}
 };
 register(api,{subscriptions:[]});
 for(const action of ['check','build','release','test','runFile']){
    const result=await commands['bloodComplete.'+action]();
    assert.equal(result,0,output.join(''));
 }
 assert.match(output.join(''),/hello from demo/);
 console.log(output.join('').trim());
});

test('each editor action starts only its own process',async()=>{
  const commands={},calls=[],events=new (require('node:events').EventEmitter)();
  const listen=name=>fn=>{events.on(name,fn);return {dispose:()=>events.off(name,fn)};};
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'bc-commands-'));
  try{
    fs.writeFileSync(path.join(folder,'package.blood'),'');
    const uri={scheme:'file',fsPath:path.join(folder,'demo.exe')};
    const api={
      commands:{registerCommand:(id,f)=>{commands[id]=f;}},
      Uri:{file:fsPath=>({fsPath})},
      window:{activeTextEditor:{document:{languageId:'blood',uri:{scheme:'file',fsPath:path.join(folder,'main.blood')}}},
        showOpenDialog:async()=>[uri],showErrorMessage:m=>assert.fail(m)},
      workspace:{isTrusted:true,textDocuments:[],getWorkspaceFolder:()=>({uri:{fsPath:folder}}),
        getConfiguration:()=>({get:(k,d)=>k==='runArguments'?['hello world']:d})},
      ProcessExecution:class{constructor(cmd,args){calls.push([cmd,...args]);}},
      Task:class{},TaskGroup:{},TaskRevealKind:{},TaskPanelKind:{},
      tasks:{onDidEndTaskProcess:listen('process'),onDidEndTask:listen('end'),executeTask:async()=>{
        const execution={};
        setImmediate(()=>{events.emit('process',{execution,exitCode:0});events.emit('end',{execution});});
        return execution;
      }}
    };
    register(api,{subscriptions:[]});
    for(const action of ['run','check','build','runBuilt'])await commands['bloodComplete.'+action]();
    assert.deepEqual(calls,[['blood','run','--','hello world'],['blood','check'],['blood','build'],[uri.fsPath,'hello world']]);
  }finally{fs.rmSync(folder,{recursive:true,force:true});}
});
