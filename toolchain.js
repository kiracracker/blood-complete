'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFile} = require('node:child_process');
const exec = require('node:util').promisify(execFile);

// Reviewed archives from https://github.com/anomalyco/blood/releases/tag/v0.0.30.
// Keep the download and its expected hash independent at runtime.
const version='0.0.30';
const releases={
  'win32-x64':['windows-x86_64.zip','cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'],
  'linux-x64':['linux-x86_64.tar.gz','634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab'],
  'linux-arm64':['linux-arm64.tar.gz','db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387'],
  'darwin-arm64':['macos-arm64.tar.gz','302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed']
};
function release(platform=process.platform,arch=process.arch){
  const info=releases[platform+'-'+arch];
  if(!info)return;
  const name='blood-'+version+'-'+info[0];
  return {name,version,hash:info[1],url:'https://github.com/anomalyco/blood/releases/download/v'+version+'/'+name};
}
async function probe(file){
  if(!file||!path.isAbsolute(file))throw Error('Choose a Blood compiler executable.');
  const {stdout,stderr}=await exec(file,['--version'],{cwd:path.dirname(file),windowsHide:true,timeout:6000,maxBuffer:65536});
  const m=(stdout+' '+stderr).match(/\b(?:blood(?: compiler)?[ :]+v?)?(\d+\.\d+\.\d+)\b/i);
  if(!m)throw Error('Could not read a Blood version from this executable.');
  return m[1];
}
async function download(info,target,signal,report,request=fetch){
  const response=await request(info.url,{signal});
  if(!response.ok||!response.body)throw Error('GitHub could not serve the release (HTTP '+response.status+').');
  const out=await fs.open(target,'wx',0o600);
  const sum=createHash('sha256');
  let size=0,last=0;
  try{
    for await(const chunk of response.body){
      signal.throwIfAborted();
      size+=chunk.length;
      if(size>1024**3)throw Error('Compiler download exceeds 1 GiB.');
      sum.update(chunk);
      await out.writeFile(chunk);
      if(size-last>=1024**2){last=size;report(Math.floor(size/1024**2)+' MiB downloaded');}
    }
  }finally{await out.close();}
  if(sum.digest('hex')!==info.hash)throw Error('Blood archive checksum mismatch. Installation stopped.');
}
async function install(base,info,signal,report){
  await fs.mkdir(base,{recursive:true,mode:0o700});
  const stage=await fs.mkdtemp(path.join(base,'blood-'+info.version+'-'));
  let ready=false;
  try{
    const archive=path.join(stage,info.name);
    await download(info,archive,signal,report);
    signal.throwIfAborted();
    report('Verified SHA-256. Extracting Blood…');
    const windows=process.platform==='win32';
    const tar=windows?path.join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar';
    const env={...process.env};delete env.TAR_OPTIONS;
    await exec(tar,['-xf',archive,'-C',stage],{signal,env,cwd:stage,windowsHide:true,timeout:120000});
    await fs.unlink(archive);
    const exe=windows?'blood.exe':'blood';
    const directories=(await fs.readdir(stage,{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name);
    for(const sub of ['',...directories]){
      const file=path.join(stage,sub,'bin',exe);
      if(!(await fs.stat(file).catch(()=>null))?.isFile())continue;
      if(await probe(file)!==info.version)throw Error('Unexpected Blood compiler version.');
      signal.throwIfAborted();
      ready=true;
      return file;
    }
    throw Error('No Blood compiler was found in the verified archive.');
  }finally{if(!ready)await fs.rm(stage,{recursive:true,force:true});}
}
module.exports={install,release,probe,download};
