'use strict';
const catalog=require('./catalog');
const {analyze,shortNames,codeAt}=require('./model');

function pathAt(code){
  let i=code.length;
  while(i && /[\w.#]/.test(code[i-1]))i--;
  return code.slice(i);
}
function visibleCode(before,model){
  const offset=before.length;
  if(model.spans.some(s=>s.start<offset && (offset<s.end||offset===s.end&&!s.closed)))return;
  return model.code.slice(0,offset);
}

function complete(before,source=before,settings={}){
  const model=settings.model||analyze(source||before);
  const code=visibleCode(before,model);
  if(code===undefined)return [];
  const path=pathAt(code),dot=path.lastIndexOf('.');
  const prefix=path.slice(dot+1);
  const query=prefix.replace(/^r#/,'').toLowerCase();
  let list=[];
  if(dot>=0){
    const owner=path.slice(0,dot);
    if(owner)list=catalog.members(owner);
    if(!list.length && (settings.receiverMethods!==false||model.types.has(owner))){
      list=model.memberList(code.length-prefix.length-1);
    }
  }else{
    if(/\b(?:fn|let|struct|enum|service|namespace|const|trait|layer|type)\s+[\w#]*$/.test(code))return [];
    const local=model.visible(code.length).filter(s=>settings.localFunctions!==false||s.entry.kind!=='local');
    const names=new Set(local.map(x=>x.label));
    list=[...local,...catalog.roots().filter(s=>!names.has(s.label))];
    if(settings.shortNames!==false){
      list.push(...shortNames(query).filter(s=>!names.has(s.label)));
    }
  }
  if(settings.peers?.size){
    const owner=dot<0?'':path.slice(0,dot);
    const occupied=new Set(list.map(s=>s.label));
    if(!owner||(!list.length&&!model.visible(code.length).some(s=>s.label===owner))){
      for(const [name,item] of settings.peers){
        if((settings.localFunctions===false&&item.entry.kind==='local')||occupied.has(item.label))continue;
        if((!owner&&!name.includes('.'))||(owner&&name===owner+'.'+item.label))list.push(item);
      }
    }
  }
  return list.filter(({label})=>label.replace(/^r#/,'').toLowerCase().startsWith(query));
}
function findSymbol(path,before,source,settings={}){
  const entry=catalog.byName.get(catalog.qualify(path));
  if(entry)return {entry,label:catalog.leaf(path)};
  const model=settings.model||analyze(source||before);
  const hit=model.lookup(model.beforeIndex(before.length))||require('./siblings').lookup(model,before.length,settings.peers);
  if(!hit || (settings.localFunctions===false&&hit.entry.kind==='local') ||
    (settings.receiverMethods===false&&hit.receiver))return;
  return hit;
}
function signature(before,source=before,settings={}){
  const model=settings.model||analyze(source||before);
  const code=visibleCode(before,model);
  if(code===undefined)return;
  const stack=[];
  for(let i=0;i<code.length;i++){
    const c=code[i];
    if('([{'.includes(c) || (c==='<' && /[\w>]/.test(code[i-1]||'') && /[\w?\[]/.test(code[i+1]||''))) {
      stack.push({open:c,at:i,index:0});
    } else if(')]}'.includes(c) || (c==='>' && stack.at(-1)?.open==='<' && code[i-1]!=='-')){
      stack.pop();
    } else if(c===','&&stack.length)stack.at(-1).index++;
  }
  for(let i=stack.length-1;i>=0;i--){
    const {open,at,index}=stack[i];
    if(open!=='(')continue;
    const left=code.slice(0,at).trimEnd().replace(/<[\w.#,\s<>]+>$/,'');
    const path=pathAt(left);
    if(!path || /\bfn\s+$/.test(left.slice(0,-path.length)))continue;
    const hit=findSymbol(path,left,source,{...settings,model});
    if(!hit||!catalog.call(hit.entry))continue;
    const label=catalog.displaySig(hit.entry);
    const parameters=catalog.parseCall(label).params.slice(hit.receiver?1:0);
    return {label,parameters,doc:hit.entry.doc,active:Math.min(index,Math.max(0,parameters.length-1))};
  }
}
module.exports={codeAt,pathAt,complete,findSymbol,signature};
