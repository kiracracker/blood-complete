'use strict';
const {spawn}=require('node:child_process');

// Minimal stdio transport for Blood's UTF-16, full-document protocol.
function connect(executable,cwd,rootUri,log,notify){
  const child=spawn(executable,['lsp'],{cwd,windowsHide:true});
  let sequence=0,buffer=Buffer.alloc(0),dead=false;
  const pending=new Map();
  function stop(reason){
    if(dead)return;
    dead=true; api.onStop?.();
    if(reason)log(String(reason));
    for(const finish of [...pending.values()])finish();
    child.kill();
  }
  function send(message){
    if(dead)return;
    const body=JSON.stringify({jsonrpc:'2.0',...message});
    child.stdin.write('Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body);
  }
  function request(method,params,timeout=2500,token){
    if(dead||token?.isCancellationRequested)return;
    return new Promise(resolve=>{
      const id=++sequence;
      let subscription;
      function finish(value){
        if(!pending.delete(id))return;
        clearTimeout(timer);
        subscription?.dispose();
        resolve(value);
      }
      const timer=setTimeout(()=>{log(method+' timed out');finish();},timeout);
      pending.set(id,finish);
      subscription=token?.onCancellationRequested?.(()=>finish());
      send({id,method,params});
    });
  }
  child.on('error',stop);
  child.stdin.on('error',stop);
  child.on('close',code=>stop('Blood server exited ('+code+'). Offline assistance remains available.'));
  child.stderr.on('data',data=>log(data.toString().trim().slice(0,500)));
  child.stdout.on('data',chunk=>{
    buffer=Buffer.concat([buffer,chunk]);
    try{
      while(!dead){
        const i=buffer.indexOf('\r\n\r\n');
        if(i>8192||(i<0&&buffer.length>8192))throw Error('Invalid LSP header');
        if(i<0)return;
        const size=Number(buffer.toString('ascii',0,i).match(/^Content-Length:\s*(\d+)\s*$/im)?.[1]);
        if(!Number.isInteger(size)||size>32*1024*1024)throw Error('Invalid LSP length');
        const end=i+4+size;
        if(buffer.length<end)return;
        const msg=JSON.parse(buffer.toString('utf8',i+4,end));
        buffer=buffer.subarray(end);
        if(msg.method&&msg.id!=null)send({id:msg.id,error:{code:-32601,message:'Unsupported method'}});
        else if(msg.method)notify(msg.method,msg.params);
        else{
          if(msg.error)log(msg.error.message);
          pending.get(msg.id)?.(msg.result);
        }
      }
    }catch(e){stop(e);}
  });
  const ready=request('initialize',{processId:process.pid,rootUri,
    workspaceFolders:[{uri:rootUri,name:require('node:path').basename(cwd)}],
    capabilities:{general:{positionEncodings:['utf-16']},textDocument:{hover:{contentFormat:['markdown','plaintext']},publishDiagnostics:{},references:{},rename:{prepareSupport:true}}}
  },10000).then(result=>{
    const c=result?.capabilities;
    if(!c||(c.positionEncoding&&c.positionEncoding!=='utf-16')){stop('Could not initialize Blood LSP');return;}
    send({method:'initialized',params:{}});
    log('Connected to Blood '+(result.serverInfo?.version||'')+' in '+cwd);
    return c;
  });
  const api={ready,request,send,stop,get dead(){return dead;}};
  return api;
}
module.exports={connect};
