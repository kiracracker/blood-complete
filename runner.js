'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const {stripVTControlCharacters}=require('node:util');

// Only plain text crosses the terminal boundary, including pasted input and errors.
// Drop ESC and C1 even for incomplete sequences split between two pipe reads.
function plain(text){
  return stripVTControlCharacters(String(text)).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,'');
}

function terminate(child){
  if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
  if(process.platform==='win32'){
    const exe=path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe');
    const killer=spawn(exe,['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});
    killer.on('error',()=>child.kill());
    killer.on('exit',code=>{if(code)child.kill();});
  }else{
    // Each invocation has its own process group, including a program started by blood run.
    try{process.kill(-child.pid,'SIGTERM');}catch{child.kill();}
    const force=setTimeout(()=>{
      if(child.exitCode===null&&child.signalCode===null){
        try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}
      }
    },1500);
    force.unref();
    child.once('close',()=>clearTimeout(force));
  }
}

// A VS Code pseudoterminal has no shell or task lifecycle. Retain the transcript
// after exit and reuse this tab for the same action and directory.
function consoleTab(v,name,onClose){
  const writes=new v.EventEmitter();
  let opened=false,closed=false,current,terminal;
  function print(s){if(!closed)writes.fire(plain(s).replace(/\r?\n/g,'\r\n'));}
  function stop(){
    if(!current||current.stopping)return;
    current.stopping=true;
    if(current.child)terminate(current.child);
    else finish(undefined);
  }
  function finish(code,reason){
    const job=current;
    if(!job)return;
    current=undefined;
    const status=job.stopping?'Stopped':reason||'Exit '+code;
    print('\n[Blood · '+status+' · '+(Date.now()-job.started)+' ms]\n');
    job.resolve({code:job.stopping?undefined:code,status:plain(status),stopped:!!job.stopping});
  }
  function launch(){
    const job=current;
    if(!job||job.child||closed||!opened)return;
    const {program,argv,cwd,report}=job;
    print('\n[Blood · '+name+'] '+cwd+'\n');
    let child;
    try{
      child=job.child=spawn(program,argv,{cwd,shell:false,windowsHide:true,
        detached:process.platform!=='win32',stdio:'pipe'});
    }catch(e){finish(undefined,e.message);return;}
    child.on('error',e=>{job.failure=e.message;print('\n'+e.message+'\n');});
    child.stdin.on('error',e=>{if(e.code!=='EPIPE')print('\n'+e.message+'\n');});
    for(const stream of [child.stdout,child.stderr]){
      stream.setEncoding('utf8');
      let tail='';
      stream.on('data',data=>{
        print(data);
        if(!report||job.stopping)return;
        const lines=(tail+data).split(/\r?\n/);
        tail=lines.pop().slice(-8192);
        for(const line of lines)report(plain(line.slice(0,8192)));
      });
      stream.on('end',()=>{if(tail&&!job.stopping)report(plain(tail));});
      stream.on('error',e=>print('\n'+e.message+'\n'));
    }
    child.once('close',(code,signal)=>finish(code??undefined,job.failure||signal));
  }
  function handleInput(data){
    const job=current,stdin=job?.child?.stdin;
    if(!job||job.stopping)return;
    if(data.includes('\x03'))return stop();
    if(!stdin?.writable)return;
    for(const c of data.replace(/\r\n/g,'\n').replace(/\x1b\[[0-9;?]*[a-zA-Z~]/g,'')){
      if(c==='\x04'){stdin.end(job.line);return;}
      if(c==='\r'||c==='\n'){
        stdin.write(job.line+'\n');job.line='';print('\n');
      }else if(c==='\x7f'||c==='\b'){
        if(job.line){job.line=job.line.replace(/.$/u,'');writes.fire('\b \b');}
      }else if(plain(c)){job.line+=c;print(c);}
    }
  }
  const pty={
    onDidWrite:writes.event,
    open(){opened=true;launch();},
    handleInput,
    close(){
      if(closed)return;
      closed=true;stop();writes.dispose();onClose();
    }
  };
  terminal=v.window.createTerminal({name:'Blood: '+name,pty,isTransient:true});
  return {
    run(spec){
      if(current||closed)throw Error('Blood terminal is busy or closed.');
      const result=new Promise(resolve=>{
        current={...spec,resolve,line:'',started:Date.now()};
      });
      terminal.show(!spec.interactive);
      launch();
      return result;
    },
    note(text){print(text+'\n');},
    stop,
    dispose(){pty.close();terminal.dispose();}
  };
}
module.exports={consoleTab,plain};
