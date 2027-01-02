'use strict';
const path=require('node:path');
const namespace=m=>m?.code.match(/^\s*namespace[ \t]+([\w.]+)\s*$/m)?.[1];

// Limit suggestions to open siblings. Ambiguous names never win a lookup.
function collect(doc,documents,getModel){
  const found=new Map();
  if(doc.uri.scheme!=='file')return found;
  const m=getModel(doc),ns=namespace(m);
  if(!ns)return found;
  const folder=path.dirname(doc.uri.fsPath);
  for(const other of documents){
    if(other===doc||other.isClosed||other.uri.scheme!=='file'||other.languageId!=='blood'||
      path.dirname(other.uri.fsPath)!==folder)continue;
    const peer=getModel(other);
    if(namespace(peer)!==ns)continue;
    for(const [name,entry] of peer.roots){
      if(!['local','service','struct','enum','const','type'].includes(entry.kind)||
         (name.includes('.')&&!entry.external)||m.roots.has(name.split('.')[0])||/^priv\b/.test(entry.sig))continue;
      found.set(name,found.has(name)?null:{entry,label:name.split('.').at(-1),document:other});
    }
  }
  for(const [name,item] of found){
    if(!item||(name.includes('.')&&!found.get(name.split('.')[0])))found.delete(name);
  }
  return found;
}
function lookup(model,offset,peers){
  const code=model?.code.slice(0,offset);
  const name=code?.match(/[\w.]+$/)?.[0];
  if(!name||!peers?.size||model.visible(offset).some(s=>s.label===name.split('.')[0]))return;
  return peers.get(name);
}
module.exports={collect,lookup};
