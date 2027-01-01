'use strict';
const lib=require('./catalog');
const {validName}=require('./model');

function references(model,offset,includeDeclaration){
  const entry=model?.at(offset)?.entry;
  if(!entry)return [];
  return model.references.filter(r=>r.entry===entry&&(includeDeclaration||r.s!==entry.start));
}
function localRename(model,offset,name){
  const entry=model?.at(offset)?.entry;
  if(!entry||!['variable','parameter','const'].includes(entry.kind)||!entry.block?.depth)
    throw Error('Select a local binding, or connect a Blood server with Rename support.');
  const refs=references(model,offset,true);
  if(!refs.some(r=>r.s===entry.start))throw Error('Cannot locate the declaration.');
  if(name!==undefined){
    if(!validName(name))throw Error('Use a valid Blood identifier.');
    if(name!==entry.name){
      const {start,end}=entry.block;
      if(model.visible(start).some(r=>r.label===name)||
        model.tokens.some(t=>t.s>=start&&t.s<end&&t.v===name)||
        model.references.some(r=>r.entry.name===name&&r.s>=start&&r.s<end))
        throw Error('The new name could shadow another symbol in this scope.');
    }
  }
  return refs;
}
function hints(m,from,to,types,parameters){
  const result=[],t=m.tokens;
  for(let i=0;i<t.length;i++){
    const a=t[i],b=a.decl;
    if(a.s>to)break;
    if(types&&a.e>=from&&b?.init!=null&&t[i+1]?.v==='='){
      const first=t[b.init];
      if(!first)continue;
      const value=first.v;
      let type=b.type?.replace(/^std\.(?=(?:[iuf]\d+|bool)$)/,'');
      if(first.literal&&m.source[first.s]!=='"')type=undefined;
      if(value==='true'||value==='false')type='bool';
      if(/^\d/.test(value))type=value.match(/([iuf]\d+)$/)?.[1];
      const next=t[b.init+1];
      if(next&&['+','-','*','/','==','!=','>','<=','>=','&&','||'].includes(next.v))continue;
      if(type&&!/^(T|U|K|V|std\.slice)$/.test(type))
        result.push({at:a.e,label:': '+type,kind:'Type'});
    }
    if(!parameters||a.v!=='('||a.pair==null||t[a.pair].s<from||t[i-1]?.decl)continue;
    const fn=m.lookup(i-1);
    const args=fn&&lib.argumentsFor(fn);
    if(!args?.length)continue;
    const starts=[];
    for(let j=i+1;j<a.pair;j++){
      if(j===i+1||t[j-1].v===',')starts.push(j);
      if(t[j].pair>j)j=t[j].pair;
    }
    if(starts.length!==args.length)continue;
    for(const [k,j] of starts.entries()){
      const arg=t[j],key=args[k].key;
      if(arg.s<from||arg.s>to||!key||/^arg\d+$/.test(key)||arg.v===key||
        t[j+1]?.v===':'||(['move','mut','view'].includes(arg.v)&&t[j+1]?.v===key))continue;
      result.push({at:arg.s,label:key+':',kind:'Parameter'});
    }
  }
  return result.sort((a,b)=>a.at-b.at);
}

function register(v,context,selector,getModel,provide){
  const range=(doc,r)=>new v.Range(doc.positionAt(r.s),doc.positionAt(r.e));
  const changed=new v.EventEmitter();
  context.subscriptions.push(changed,v.workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('bloodComplete.inlayHints'))changed.fire();
  }),v.languages.registerReferenceProvider(selector,{
    provideReferences(doc,pos,options,token){
      return provide('references',doc,pos,token,()=>references(getModel(doc),doc.offsetAt(pos),
        options.includeDeclaration).map(r=>new v.Location(doc.uri,range(doc,r))),undefined,
        {context:{includeDeclaration:options.includeDeclaration}});
    }
  }),v.languages.registerRenameProvider(selector,{
    prepareRename(doc,pos,token){
      const offset=doc.offsetAt(pos);
      return provide('prepareRename',doc,pos,token,()=>{
        const refs=localRename(getModel(doc),offset);
        return range(doc,refs.find(r=>r.s<=offset&&offset<=r.e));
      });
    },
    provideRenameEdits(doc,pos,name,token){
      if(!validName(name))throw Error('Use a valid Blood identifier.');
      return provide('rename',doc,pos,token,()=>{
        const edit=new v.WorkspaceEdit();
        for(const r of localRename(getModel(doc),doc.offsetAt(pos),name))edit.replace(doc.uri,range(doc,r),name);
        return edit;
      },undefined,{newName:name});
    }
  }),v.languages.registerInlayHintsProvider(selector,{
    onDidChangeInlayHints:changed.event,
    provideInlayHints(doc,range,token){
      const mode=v.workspace.getConfiguration('bloodComplete',doc.uri).get('inlayHints','both');
      if(mode==='off'||token?.isCancellationRequested)return [];
      const m=getModel(doc);
      if(!m)return [];
      return hints(m,doc.offsetAt(range.start),doc.offsetAt(range.end),mode!=='parameters',mode!=='types')
        .map(h=>{
          const hint=new v.InlayHint(doc.positionAt(h.at),h.label,v.InlayHintKind[h.kind]);
          hint.paddingRight=h.kind==='Parameter';
          return hint;
        });
    }
  }));
}
module.exports={register,hints,references,localRename};
