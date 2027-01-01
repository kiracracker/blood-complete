'use strict';
const lib = require('./catalog');

const words = text=>new Set(text.split(' '));
const declarations=words('struct enum service layer trait type bundle');
const effects=words('needs fails provide try catch fail defer errdefer requires ensures');
const control=words('if else for while loop match is return in continue break assert fork race race_ok all with_timeout');
const keywords=words('fn namespace test prop pub priv mut move view linear shareable extern default dyn const let where from impl quote');
const scalars=words('bool str u8 u16 u32 u64 i8 i16 i32 i64 f16 f32 f64 simd buf');
const ident=/^(?:r#)?[A-Za-z_]\w*$/;
const functions=new Map();
const common=words('sys text json path os num time enc rand bytes');
for(const entry of lib.data.symbols){
  if(!['fn','operation'].includes(entry.kind))continue;
  const parts=entry.name.split('.');
  if(!common.has(parts[1]) || (parts.length>3 && !['Stdio','Env','Fs','Process','Bytes'].includes(parts[2])))continue;
  const label=lib.leaf(entry.name);
  const key=label.slice(0,3).toLowerCase();
  if(!functions.has(key))functions.set(key,[]);
  functions.get(key).push({entry,label,qualified:true});
}
function shortNames(query){
  if(query.length<3)return [];
  return (functions.get(query.slice(0,3))||[]).filter(s=>s.label.toLowerCase().startsWith(query))
    .sort((a,b)=>a.label.length-b.label.length).slice(0,18);
}

// Offsets use UTF-16, the same units as VS Code. Preserve newlines and offsets
// while excluding literal text from the declaration and scope analysis.
function scan(text){
  let i=0,from=0,code='',blocked=false;
  const tokens=[],spans=[];
  const raw=/r(#{0,32})"/y;
  const token=/(?:r#)?[A-Za-z_]\w*|0[xX][\da-fA-F_]+(?:[ui]\d+)?|0[bBoO][\d_]+(?:[ui]\d+)?|[\d][\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?(?:[uif]\d+)?|->|=>|==|!=|>=|<=|\.\.=?|\?\?|\S/gy;
  while(i<text.length){
    const start=i,c=text[i];
    if(/\s/.test(c)){i++;continue;}
    raw.lastIndex=i;
    const match=c==='r' && raw.exec(text);
    const line=text.startsWith('//',i) || (i===0 && text.startsWith('#!'));
    const triple=text.startsWith('"""',i);
    const bytes=(c==='b'||c==='c') && text[i+1]==='"';
    if(line || match || triple || bytes || c==='"' || c==="'"){
      let closed=true;
      if(line){
        i=text.indexOf('\n',start);
        if(i<0){i=text.length;closed=false;}
      }else if(match||triple){
        const end=triple?'"""':'"'+match[1];
        const at=text.indexOf(end,i+(triple?3:match[0].length));
        closed=at>=0;
        i=closed?at+end.length:text.length;
      }else{
        i+=bytes?2:1;
        const quote=bytes?'"':c;
        while(i<text.length && text[i]!==quote && text[i]!=='\n'){
          i=Math.min(text.length,i+(text[i]==='\\'?2:1));
        }
        closed=text[i]===quote;
        if(closed)i++;
      }
      code+=text.slice(from,start)+(line?' ':'@')+text.slice(start+1,i).replace(/[^\r\n]/g,' ');
      spans.push({start,end:i,closed,kind:line?'comment':'string',interpolated:!line&&!bytes&&!match&&c!=="'"});
      if(!line)tokens.push({s:start,e:i,v:'@string',literal:true});
      blocked=!closed&&i===text.length;
      from=i;
      continue;
    }
    token.lastIndex=i;
    const value=token.exec(text)?.[0]||c;
    i+=value.length;
    tokens.push({s:start,e:i,v:value});
  }
  return {code:code+text.slice(from),blocked,tokens,spans};
}
function codeAt(text){const s=scan(text);return s.blocked?undefined:s.code;}
function normalize(t){return (t||'').replace(/^(?:view|mut|move)\s+/,'').split(/[\s<]/)[0];}
function resultType(entry){
  return lib.call(entry)?.tail.match(/^->\s*(?:view\s+)?([\w.#]+(?:<[^>\n]+>)?|\[[^\]]+\])/i)?.[1];
}
function vectorItem(type){
  return type?.match(/^(?:std\.)?Vec\s*<\s*((?:r#)?[\w.]+)\s*>$/)?.[1];
}
function compatible(owner,entry){
  const item=vectorItem(owner);
  if(!item || item==='T')return true;
  const expects=vectorItem(lib.call(entry)?.params[0]?.type);
  return !expects || expects==='T' || item===expects;
}

function analyze(text){
  const {tokens:t,spans,code}=scan(text);
  const roots=new Map(),types=new Map(),decls=[],locals=[],marks=[],references=[],interpolations=[];
  const v=i=>t[i]?.v;
  const root={start:0,end:text.length+1,depth:0};
  let scope=root;
  const stack=[];
  const close={')':'(',']':'[','}':'{'};
  for(let i=0;i<t.length;i++){
    const a=t[i]; a.scope=scope;
    if(['(','[','{'].includes(a.v)){
      stack.push(i);
      if(a.v==='{'){
        scope={start:a.e,end:text.length+1,depth:scope.depth+1,parent:scope,owner:v(i-1)};
        a.body=scope;
      }
    }else if(Object.hasOwn(close,a.v)){
      if(a.v==='}'&&scope.parent){scope.end=a.s;scope=scope.parent;}
      if(v(stack.at(-1))===close[a.v]){
        const open=stack.pop();
        t[open].pair=i;a.pair=open;
      }
    }
  }
  function symbol(i,kind,name,sig,extra={}){
    const target=t[i];
    const e={kind,name,sig,doc:'Declared in this file.',start:target.s,end:target.e,...extra};
    target.decl=e;
    return e;
  }
  function addBinding(i,kind,type,block,init){
    const name=v(i);
    if(!block || !ident.test(name||''))return;
    const b=symbol(i,kind,name,name+(type?': '+type:''),{type,block,init});
    locals.push(b);
    return b;
  }
  function fields(owner,open){
    const end=t[open].pair??t.length;
    let expected=true;
    for(let i=open+1;i<end;i++){
      if(v(i)===','){expected=true;continue;}
      if(t[i].pair>i){i=t[i].pair;continue;}
      if(!expected && v(i+1)===':' && /\n/.test(code.slice(t[i-1].e,t[i].s)))expected=true;
      if(!expected || !ident.test(v(i)) || ['pub','priv'].includes(v(i)))continue;
      const variant=owner.kind==='enum';
      if(!variant && v(i+1)!==':')continue;
      const type=variant?owner.name:v(i+2);
      const sig=variant?owner.name+'.'+v(i):v(i)+': '+type;
      const field=symbol(i,variant?'variant':'field',v(i),sig,{type});
      owner.fields.set(v(i),field);
      expected=false;
    }
  }
  function functionDecl(i){
    if(!ident.test(v(i+1)||''))return;
    let key=i+1;
    while(v(key+1)==='.' && ident.test(v(key+2)||''))key+=2;
    const name=code.slice(t[i+1].s,t[key].e);
    let j=key+1;
    while(j<t.length && j<key+150 && !['(','{','fn',';'].includes(v(j)))j++;
    if(v(j)!=='(' || t[j].pair===undefined)return;
    const end=t[j].pair;
    let body=end+1;
    while(body<t.length && body<end+160 && !['fn',';','}'].includes(v(body))){
      if(v(body)==='{'){
        if(['needs','fails','from','ensures'].includes(v(body-1)) && t[body].pair){body=t[body].pair+1;continue;}
        break;
      }
      body++;
    }
    const start=['pub','priv'].includes(v(i-1))?i-1:i;
    const stop=t[body]?.s??text.length;
    const sig=code.slice(t[start].s,stop).trim().replace(/\s+/g,' ');
    const entry=symbol(key,'local',name,sig,{body:t[body]?.body,fullStart:t[start].s});
    const service=types.get(t[i].scope.owner);
    const comment=[];
    let cursor=text.lastIndexOf('\n',entry.fullStart-1);
    for(let count=0;cursor>0&&count<12;count++){
      const prev=text.lastIndexOf('\n',cursor-1);
      const match=text.slice(prev+1,cursor).match(/^\s*\/\/\/?\s?(.*)/);
      if(!match)break;
      comment.unshift(match[1].trim());
      cursor=prev;
    }
    if(comment.length)entry.doc=comment.join('\n');
    if(service?.kind==='service'&&service.body===t[i].scope){
      entry.name=service.name+'.'+name;
      if(service.external){
        entry.external=true;
        for(let k=end+1;k<body;k++){
          if(v(k)!=='='||!t[k+1]?.literal)continue;
          const literal=text.slice(t[k+1].s,t[k+1].e);
          entry.native=literal.match(/^"([^"\r\n]+)"$/)?.[1];
          break;
        }
      }
      entry.sig=sig.replace(/\s*=.*$/,'').replace('fn '+name,'fn '+entry.name);
      service.methods.set(name,entry);
      roots.set(entry.name,entry);
    }
    const parsed=lib.call(entry);
    if(!parsed)return;
    if(t[i].scope===root){roots.set(name,entry);decls.push(entry);}
    if(t[body]?.body){
      let k=j+1;
      for(const p of parsed.params){
        while(k<end && !(v(k)===p.key && v(k+1)===':'))k++;
        if(k<end)addBinding(k++,'parameter',p.type,t[body].body);
      }
    }
  }
  for(let i=0;i<t.length;i++){
    const a=t[i],next=v(i+1);
    if(a.v==='fn'){functionDecl(i);continue;}
    if(declarations.has(a.v) && ident.test(next||'') && a.scope===root){
      let j=i+2;
      while(j<Math.min(i+90,t.length)&&!['{','fn',';','=','}'].includes(v(j)))j++;
      const e=symbol(i+1,a.v,next,a.v+' '+next,{fields:new Map(),methods:new Map(),body:t[j]?.body,fullStart:a.s});
      if(a.v==='service'&&v(i-1)==='extern'){
        e.external=true;
        e.sig='extern '+e.sig;
      }
      roots.set(next,e);types.set(next,e);decls.push(e);
      if(e.body && ['struct','enum'].includes(a.v))fields(e,j);
    }
    if((a.v==='let'||a.v==='const') && ident.test(next||'')){
      let j=i+2,ty;
      if(v(j)===':'){
        j++;
        if(v(j)==='view')j++;
        const start=j;
        while(j<t.length && j<i+80 && v(j)!=='=' && v(j)!=='{' && v(j)!=='}' && v(j)!=='let')j++;
        if(t[start])ty=code.slice(t[start].s,t[j]?.s??code.length).trim();
      }
      const b=addBinding(i+1,a.v==='const'?'const':'variable',ty,a.scope,v(j)==='='?j+1:undefined);
      if(a.v==='const'&&b&&a.scope===root)decls.push(b);
    }
    if(a.v==='for'&&ident.test(next||'')&&v(i+2)==='in'){
      let k=i+3;
      while(k<t.length&&k<i+60&&v(k)!=='{')k++;
      if(t[k]?.body)addBinding(i+1,'variable',undefined,t[k].body);
    }
    if(a.v==='test' && t[i+1]?.literal && t[i+2]?.body){
      const label=text.slice(t[i+1].s+1,t[i+1].e-1);
      decls.push({name:label,kind:'test',sig:'test',start:t[i+1].s,end:t[i+1].e,fullStart:a.s,body:t[i+2].body});
    }
  }
  for(const e of roots.values()){
    if(e.kind!=='local'||!e.name.includes('.'))continue;
    const owner=types.get(e.name.split('.')[0]);
    if(owner)owner.methods.set(lib.leaf(e.name),e);
  }

  const byLocal=new Map();
  for(const b of locals){
    if(!byLocal.has(b.name))byLocal.set(b.name,[]);
    byLocal.get(b.name).push(b);
  }
  function binding(name,at){
    const xs=byLocal.get(name);
    if(!xs)return;
    let best;
    for(let j=xs.length-1;j>=0;j--){
      const e=xs[j];
      if(e.start>at || e.block.start>at || e.block.end<at)continue;
      if(!best||e.block.depth>best.block.depth)best=e;
    }
    return best;
  }
  function resolvedType(ty){
    const base=normalize(ty);
    const item=vectorItem(ty);
    if(item && item!=='T' && !types.has(base))return 'std.Vec<'+item+'>';
    return types.has(base)?base:lib.receiverType(ty||'');
  }
  function membersOf(ty,instance=true){
    const owner=types.get(ty);
    if(!owner)return instance?lib.methods(normalize(ty)).filter(s=>compatible(ty,s.entry)):lib.members(ty);
    const out=[];
    if(instance===(owner.kind!=='enum')){
      for(const [label,entry] of owner.fields)out.push({label,entry});
    }
    for(const [label,entry] of owner.methods){
      const receiver=normalize(lib.call(entry)?.params[0]?.type)===owner.name;
      if(!instance || receiver)out.push({label,entry,receiver:instance});
    }
    return out;
  }
  function chainEnd(j,depth=0){
    if(j<0||!t[j]||depth>12)return;
    if(v(j)==='?')j--;
    if(t[j]?.literal)return 'std.text';
    if(v(j)===']')return 'std.Vec';
    if(v(j)==='}'&&t[j].pair!==undefined)return resolvedType(v(t[j].pair-1));
    let explicit;
    if(v(j)===')'){
      const start=t[j].pair;
      if(start===undefined)return;
      j=start-1;
      if(v(j)==='>'){
        let level=1;
        const end=j;
        while(j>0 && level){
          j--;
          if(v(j)==='<')level--;
          else if(v(j)==='>')level++;
        }
        if(t[j] && j+1<end)explicit=code.slice(t[j].e,t[end].s).trim();
        j--;
      }
    }
    const entry=resolveToken(j,depth+1);
    if(!entry)return;
    let ty=entry.type||resultType(entry);
    if(ty && entry.name.startsWith('std.Vec.') && (ty==='T'||vectorItem(ty)==='T')){
      let item=explicit;
      if(!item && v(j-1)==='.' && !['std','Vec'].includes(v(j-2)))item=vectorItem(chainEnd(j-2,depth+1));
      if(item && /^[\w.]+$/.test(item))ty=ty==='T'?item:'std.Vec<'+item+'>';
    }
    if(ty)return resolvedType(ty)||resolvedType(entry.name.split('.').slice(0,-2).concat(ty).join('.'));
    if(types.has(entry.name))return entry.name;
  }
  function pathEnding(i){
    let k=i;
    while(k>=2 && i-k<28 && v(k-1)==='.' && ident.test(v(k-2)))k-=2;
    return t[k]?code.slice(t[k].s,t[i].e).replace(/\s/g,''):'';
  }
  function resolveToken(i,depth=0){
    if(!t[i]||depth>12||!ident.test(t[i].v))return;
    if(t[i].decl)return t[i].decl;
    const name=v(i);
    if(v(i+1)===':' && types.has(t[i].scope.owner)){
      const member=types.get(t[i].scope.owner).fields.get(name);
      if(member)return member;
    }
    if(v(i-1)!=='.')return binding(name,t[i].s)||roots.get(name)||lib.byName.get(lib.qualify(name));
    const path=pathEnding(i);
    const exact=path.includes('.')&&(roots.get(path)||lib.byName.get(lib.qualify(path)));
    if(exact)return exact;
    if(types.has(v(i-2)))return types.get(v(i-2)).fields.get(name);
    const receiver=chainEnd(i-2,depth+1);
    if(!receiver)return;
    const owner=normalize(receiver);
    if(!compatible(receiver,lib.byName.get(owner+'.'+name)))return;
    return types.get(owner)?.fields.get(name)||types.get(owner)?.methods.get(name)
      ||lib.byName.get(owner+'.'+name)||lib.data.fields[owner]?.find(x=>x.name===name);
  }
  for(const b of locals){
    if(b.type||!t[b.init])continue;
    let i=b.init;
    // Consume a constructor, calls and dotted chains without scanning a whole function.
    for(let n=0;n<30 && t[i];n++){
      if(v(i+1)==='.'&&ident.test(v(i+2)||'')){i+=2;continue;}
      if(v(i+1)==='<'){
        let j=i+2;
        while(j<t.length && j<i+50 && !['>','{',';','('].includes(v(j)))j++;
        if(v(j)==='>'&&v(j+1)==='('){i=j;continue;}
      }
      if(v(i+1)==='(' && t[i+1].pair){i=t[i+1].pair;continue;}
      if(v(i+1)==='?'){i++;continue;}
      break;
    }
    const ty=chainEnd(i);
    if(ty){b.type=ty==='std.text'?'str':ty;b.sig=b.name+': '+b.type;}
  }
  function lookup(i){
    const entry=resolveToken(i);
    if(!entry)return;
    const receiver=v(i-1)==='.'&&!types.has(v(i-2))&&!lib.byName.has(lib.qualify(pathEnding(i)));
    return {entry,label:v(i),receiver,object:receiver&&ident.test(v(i-2))?v(i-2):undefined};
  }
  function beforeIndex(offset){
    let lo=0,hi=t.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(t[mid].s<offset)lo=mid+1;else hi=mid;}
    return lo-1;
  }
  function atOffset(at){
    const i=beforeIndex(at+1);
    return t[i]&&at<t[i].e?i:beforeIndex(at);
  }
  function memberList(dot){
    const index=beforeIndex(dot);
    if(index<0)return [];
    const path=pathEnding(index);
    if(types.has(path))return membersOf(path,false);
    const ty=chainEnd(index);
    return ty?membersOf(ty):[];
  }
  function visible(at){
    const list=[];
    for(const [label,entry] of roots)if(!label.includes('.'))list.push({label,entry});
    for(const label of byLocal.keys()){
      const entry=binding(label,at);
      if(entry)list.push({label,entry});
    }
    return list;
  }
  // Produce non-overlapping ranges for the optional Blood-specific palette.
  for(let i=0;i<t.length;i++){
    const a=t[i],w=a.v,prev=v(i-1),next=v(i+1);
    if(a.literal)continue;
    let kind,entry;
    if(w==='?'||w==='??')kind='effect';
    else if(!ident.test(w))continue;
    else if(prev==='@')kind='attribute';
    else if(prev!=='.' && effects.has(w))kind='effect';
    else if(prev!=='.' && control.has(w))kind='control';
    else if(prev!=='.' && (keywords.has(w)||declarations.has(w)))kind='keyword';
    else if(scalars.has(w))kind='type';
    else if(w==='true'||w==='false')kind='constant';
    else {
      entry=resolveToken(i);
      const k=entry?.kind;
      if(k==='module'||prev==='namespace'||w==='std')kind='namespace';
      else if(k==='service'||k==='trait')kind='service';
      else if(k==='field')kind='field';
      else if(k==='const'||k==='variant'||/^[A-Z][A-Z0-9_]+$/.test(w))kind='constant';
      else if(k==='local'||k==='fn'||k==='operation'||next==='(')kind='function';
      else if(k==='parameter')kind='parameter';
      else if(k==='variable')kind='variable';
      else if(k||/^[A-Z]/.test(w))kind='type';
      else if(prev==='.'||next===':')kind='field';
    }
    if(kind)marks.push({s:a.s,e:a.e,kind});
    if(entry)references.push({s:a.s,e:a.e,entry,write:!!a.decl||next==='='||(entry.kind==='field'&&next===':')});
  }
  for(const span of spans){
    if(!span.interpolated)continue;
    const raw=text.slice(span.start,span.end);
    for(const m of raw.matchAll(/\$\$|\$\{?([a-zA-Z_]\w*)/g)){
      if(!m[1])continue;
      const s=span.start+m.index+m[0].length-m[1].length,e=s+m[1].length;
      const entry=binding(m[1],s)||roots.get(m[1]);
      marks.push({s,e,kind:'parameter'});
      if(entry){const ref={s,e,entry,write:false};references.push(ref);interpolations.push(ref);}
    }
  }
  function at(at){
    const i=atOffset(at);
    if(!t[i]||at>t[i].e)return;
    if(!ident.test(v(i))&&i>0&&t[i-1].e===at&&!t[i].literal)return lookup(i-1);
    if(t[i].literal)return interpolations.find(r=>r.s<=at&&at<=r.e);
    return lookup(i);
  }
  return {source:text,tokens:t,spans,code,marks,decls,roots,references,visible,memberList,at,lookup,beforeIndex,types};
}
function validName(name){
  return ident.test(name)&&name!=='_'&&!['true','false','region','recur','self','as'].includes(name)&&
    ![keywords,declarations,control,effects,scalars].some(set=>set.has(name));
}
module.exports={analyze,codeAt,scan,shortNames,validName};
