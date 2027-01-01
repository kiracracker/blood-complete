'use strict';
const {selectable}=require('./explorer');
const {bindings}=require('./bindings');
const graphs=new WeakMap();
function graph(m){
  if(graphs.has(m))return graphs.get(m);
  const nodes=m.decls.filter(e=>e.kind==='local'||e.kind==='test').concat(bindings(m)).sort((a,b)=>a.start-b.start);
  const tests=nodes.filter(n=>n.kind==='test');
  const owners=new Map(),incoming=new Map(),outgoing=new Map();
  for(const node of nodes){
    if(node.body)owners.set(node.body,node);
    incoming.set(node,new Map());outgoing.set(node,new Map());
  }
  function add(map,key,r){
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(r);
  }
  const t=m.tokens;
  for(const r of m.references){
    const target=r.entry;
    if(!incoming.has(target)||r.s===target.start)continue;
    const i=m.beforeIndex(r.e);
    if(t[i+1]?.v!=='(')continue;
    let scope=t[i].scope;
    while(scope&&!owners.has(scope))scope=scope.parent;
    const caller=owners.get(scope);
    if(!caller)continue;
    add(incoming.get(target),caller,r);add(outgoing.get(caller),target,r);
  }
  // Follow calls once per test, with a visited set for mutual recursion.
  const related=new Map();
  const named=selectable(tests);
  if(named)for(const test of tests){
    const seen=new Set([test]);
    for(const node of seen){
      if(!related.has(node))related.set(node,[]);
      related.get(node).push(test);
      for(const target of outgoing.get(node).keys())seen.add(target);
    }
  }
  const result={nodes,incoming,outgoing,related,named,tests};
  graphs.set(m,result);
  return result;
}
function register(v,context,getModel,execute){
  const w=v.workspace,ui=v.window;
  const changed=new v.EventEmitter(),results=new WeakMap(),runs=new WeakSet(),items=new WeakMap();
  const range=(doc,s,e)=>new v.Range(doc.positionAt(s),doc.positionAt(e));
  function item(doc,node){
    const end=node.body?Math.min(doc.getText().length,node.body.end+1):node.end;
    const it=new v.CallHierarchyItem(node.kind==='test'?v.SymbolKind.Event:v.SymbolKind.Function,
      node.name,node.native||node.sig,doc.uri,range(doc,node.fullStart??node.start,end),range(doc,node.start,node.end));
    items.set(it,{doc,node,version:doc.version});
    return it;
  }
  function edges(it,reverse){
    const record=items.get(it);
    if(!record||record.doc.isClosed||record.version!==record.doc.version)return [];
    const {doc,node}=record,g=graph(getModel(doc));
    const list=(reverse?g.incoming:g.outgoing).get(node);
    return [...list].map(([target,refs])=>{
      const ranges=refs.map(r=>range(doc,r.s,r.e));
      return reverse?new v.CallHierarchyIncomingCall(item(doc,target),ranges):new v.CallHierarchyOutgoingCall(item(doc,target),ranges);
    });
  }
  function lenses(doc){
    if(!w.isTrusted||doc.uri.scheme!=='file'||!w.getConfiguration('bloodComplete',doc.uri).get('codeLens',true))return [];
    const model=getModel(doc);
    if(!model)return [];
    const g=graph(model),list=[],record=results.get(doc);
    function lens(node,title,mode,tooltip){
      list.push(new v.CodeLens(range(doc,node.start,node.end),{title,command:'bloodComplete.inlineAction',
        arguments:[doc.uri,doc.version,node.start,mode],tooltip}));
    }
    for(const n of g.nodes){
      if(n.kind==='test'){
        if(!g.named&&n!==g.tests[0])continue;
        const status=record?.version===doc.version?record.data.get(g.named?n.name:null):undefined;
        const label=g.named?'Run test':'Run test file';
        lens(n,status?label+' · '+status:label,'tests','Run from the saved file in the quiet Blood terminal');
        continue;
      }
      if(n.name==='main'&&!n.external)lens(n,'Run main','main','Run the package or standalone file');
      const linked=g.related.get(n);
      if(linked?.length)lens(n,'Run '+linked.length+' related test'+(linked.length===1?'':'s'),'tests',
        'Calls traced in this file\n'+linked.map(test=>test.name).join('\n'));
      const count=g.incoming.get(n).size;
      if(count)lens(n,count+' caller'+(count===1?'':'s'),'callers','Show direct call sites in this file');
    }
    return list;
  }
  async function action(uri,version,start,mode){
    const doc=ui.activeTextEditor?.document;
    if(!doc||doc.uri.toString()!==uri?.toString()||doc.version!==version||!w.isTrusted||doc.uri.scheme!=='file')return;
    const m=getModel(doc);if(!m)return;
    const g=graph(m),node=g.nodes.find(n=>n.start===start);
    if(!node)return;
    if(mode==='callers'){
      const locations=[...g.incoming.get(node).values()].flat().map(r=>new v.Location(doc.uri,range(doc,r.s,r.e)));
      return v.commands.executeCommand('editor.action.showReferences',doc.uri,doc.positionAt(start),locations);
    }
    if(mode==='main'&&node.name==='main'&&!node.external)return v.commands.executeCommand('bloodComplete.run');
    if(mode!=='tests'||runs.has(doc))return;
    const targets=g.named?g.related.get(node)?.map(t=>t.name):node.kind==='test'?[null]:undefined;
    if(!targets?.length)return;
    if(doc.isDirty)return ui.setStatusBarMessage('Blood · Save this file before running selected tests.',4500);
    if(!results.has(doc)||results.get(doc).version!==version)results.set(doc,{version,data:new Map()});
    const data=results.get(doc).data;
    runs.add(doc);
    try{
      for(const name of targets){
        if(doc.version!==version||doc.isClosed||!w.isTrusted)break;
        const began=Date.now();
        data.set(name,'Running');changed.fire();
        try{
          const code=await execute(doc,name??undefined);
          data.set(name,(code===undefined?'Stopped':code===0?'Passed':'Failed')+' · '+(Date.now()-began)+' ms');
          if(code===undefined)break;
        }catch(e){
          data.set(name,'Unavailable');ui.setStatusBarMessage('Blood · '+e.message,6000);break;
        }finally{changed.fire();}
      }
    }finally{runs.delete(doc);}
  }
  context.subscriptions.push(changed,v.languages.registerCodeLensProvider({language:'blood',scheme:'file'},
    {onDidChangeCodeLenses:changed.event,provideCodeLenses:lenses}),
    v.commands.registerCommand('bloodComplete.inlineAction',action),
    w.onDidChangeConfiguration(e=>{if(e.affectsConfiguration('bloodComplete.codeLens'))changed.fire();}),
    w.onDidGrantWorkspaceTrust(()=>changed.fire()),
    v.languages.registerCallHierarchyProvider({language:'blood'},{
      prepareCallHierarchy(doc,pos){
        const m=getModel(doc);if(!m)return;
        const at=doc.offsetAt(pos),entry=m.at(at)?.entry,g=graph(m);
        const n=g.incoming.has(entry)?entry:g.nodes.find(x=>x.start<=at&&at<=x.end);
        if(n)return item(doc,n);
      },
      provideCallHierarchyIncomingCalls:it=>edges(it,true),
      provideCallHierarchyOutgoingCalls:it=>edges(it,false)
    }));
}
module.exports={graph,register};
