'use strict';
const {validName}=require('./model');

// This is deliberately a small declaration reader, not a C preprocessor. Never
// invent layouts, callback signatures, ownership, pointer lengths or nullability.
const scalars=new Map(Object.entries({
  float:'f32',double:'f64',bool:'bool',_Bool:'bool',
  'signed char':'i8','unsigned char':'u8',short:'i16','short int':'i16',
  'unsigned short':'u16','unsigned short int':'u16',int:'i32','signed int':'i32',
  unsigned:'u32','unsigned int':'u32','long long':'i64','unsigned long long':'u64',
  size_t:'std.ffi.CSize',long:'std.ffi.CLong','unsigned long':'std.ffi.CULong'
}));
for(const n of [8,16,32,64]){
  scalars.set('int'+n+'_t','i'+n);
  scalars.set('uint'+n+'_t','u'+n);
}
function bloodName(c){
  const s=c.replace(/([A-Z]+)([A-Z][a-z])/g,'$1_$2').replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase();
  return validName(s)?s:s+'_';
}
function convert(source,service){
  if(!/^[A-Z][A-Za-z0-9_]*$/.test(service))throw Error('Choose a service name such as Raylib.');
  if(source.length>100000)throw Error('Select fewer than 100,000 characters of C declarations.');
  if(/^\s*#/m.test(source))throw Error('Select declarations without preprocessor directives.');
  const text=source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,' ').replace(/\s+/g,' ').trim();
  const blocks=[],skipped=[],records=new Map(),functions=new Map(),symbols=[];
  const skip=(decl,reason)=>skipped.push(reason+' — '+decl.slice(0,110));
  const typeOf=s=>scalars.get(s.trim().replace(/^const /,''))||records.get(s.trim().replace(/^const /,''));
  function param(s,i){
    let type=s,name='arg'+(i+1);
    const string=/^(?:const char|char const)\s*\*\s*([A-Za-z_]\w*)?$/.exec(s);
    if(string)return bloodName(string[1]||name)+': std.ffi.CStr';
    if(!typeOf(s)){
      const m=/^(.+) ([A-Za-z_]\w*)$/.exec(s);
      if(!m)return;
      type=m[1];name=m[2];
    }
    const mapped=typeOf(type);
    if(mapped)return (records.has(mapped)?'move ':'')+bloodName(name)+': '+mapped;
  }
  function declaration(decl){
    decl=decl.trim().replace(/^(?:extern |RLAPI )/,'');
    if(!decl)return;
    const record=/^typedef struct(?: [A-Za-z_]\w*)? \{([^{}]+)\}\s*([A-Z]\w*)$/.exec(decl.replace(/(\w)\{/g,'$1 {'));
    if(record){
      const [,body,name]=record;
      const fields=new Map();
      if(records.has(name)||name===service)return skip(decl,'Name collision');
      for(const field of body.split(';').map(s=>s.trim()).filter(Boolean)){
        const m=/^(.+?) ([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)$/.exec(field);
        if(!m||!scalars.has(m[1]))return skip(decl,'Unsupported record layout');
        for(const key of m[2].split(/\s*,\s*/)){
          if(fields.has(bloodName(key)))return skip(decl,'Field name collision');
          fields.set(bloodName(key),scalars.get(m[1]));
        }
      }
      if(!fields.size)return skip(decl,'Empty record');
      records.set(name,name);
      blocks.push('@repr(C)\nstruct '+name+' {\n'+[...fields].map(([k,t])=>'    '+k+': '+t+',').join('\n')+'\n}');
      return;
    }
    const match=/^([\w ]+) ([A-Za-z_]\w*)\s*\(([^()]*)\)$/.exec(decl);
    if(!match)return skip(decl,'Unsupported declaration');
    const [,ret,native,raw]=match,alias=bloodName(native);
    if(!raw.trim())return skip(decl,'Unspecified parameters, use (void) for zero arguments');
    if(ret!=='void'&&!typeOf(ret))return skip(decl,'Unsupported return type');
    const args=raw.trim()==='void'?[]:raw.split(',').map((s,i)=>param(s.trim(),i));
    if(args.includes(undefined))return skip(decl,'Unsupported parameter');
    if(new Set(args.map(a=>a.split(':')[0].replace(/^move /,''))).size!==args.length)
      return skip(decl,'Parameter name collision');
    if(functions.has(alias))return skip(decl,'Duplicate or ambiguous name');
    const result=ret==='void'?'':' -> '+typeOf(ret);
    functions.set(alias,'    fn '+alias+'('+args.join(', ')+')'+result+' = "'+native+'"');
    symbols.push(native);
  }
  let start=0,depth=0;
  for(let i=0;i<text.length;i++){
    if(text[i]==='{')depth++;
    if(text[i]==='}'&&--depth<0)throw Error('Select complete declarations.');
    if(text[i]===';'&&!depth){declaration(text.slice(start,i));start=i+1;}
  }
  if(text.slice(start).trim())skip(text.slice(start).trim(),'Incomplete declaration');
  if(functions.size)blocks.push('extern service '+service+' {\n'+[...functions.values()].join('\n')+'\n}');
  const notes=['// Draft from selected C declarations. Check widths, layout and linking before use.',
    '// Assumes 32-bit int, 16-bit short and standard C calling conventions.'];
  if([...functions.values()].some(fn=>fn.includes('std.ffi.CStr')))
    notes.push('// Each const char * is assumed to be non-null, NUL-terminated and borrowed.');
  if(symbols.length)notes.push('// package.blood · ffi.symbols\n// symbols: '+JSON.stringify(symbols));
  if(skipped.length)notes.push('// Skipped '+skipped.length+' declaration(s)',...skipped.map(s=>'// '+s));
  return {symbols,skipped,content:notes.join('\n')+'\n\n'+blocks.join('\n\n')+'\n'};
}
function missingSymbol(line){
  const match=line.match(/(?:undefined (?:symbol:|reference to)|unresolved external symbol)\s*["'‘\x60]?(?:__declspec\(dllimport\)\s*)?(?:__imp_)?([A-Za-z_]\w*)(?=[\s'"’\x60@]|$)/i);
  return match?.[1];
}
function bindings(model){
  return [...model.roots.values()].filter(e=>e.external&&e.native);
}
function lint(model){
  const t=model.tokens,issues=[],names=new Map();
  const add=(a,message,title,replace)=>issues.push({s:a.s,e:a.e,message,title,replace});
  for(const e of bindings(model)){
    const owner=e.name.split('.')[0];
    names.set(owner+'.'+e.native,e);
  }
  for(let i=0;i<t.length;i++){
    const a=t[i];
    if(a.decl?.external&&t[i+1]?.v==='('){
      const end=t[i+1].pair;
      for(let j=i+2;j<end;j++){
        const tok=t[j];
        if(tok.v==='str'&&t[j-1]?.v===':'&&[',',')'].includes(t[j+1]?.v))
          add(tok,'str cannot cross the C ABI directly. Confirm the C parameter type.',
            'Use std.ffi.CStr for a NUL-terminated const char *','std.ffi.CStr');
      }
    }
    if(t[i-1]?.v!=='.'||t[i+1]?.v!=='('||!t[i+1].pair||!model.types.get(t[i-2]?.v)?.external)continue;
    const owner=t[i-2].v;
    if(model.lookup(i-2)?.entry!==model.types.get(owner))continue;
    const target=model.types.get(owner).methods.get(a.v);
    if(!target){
      const alias=names.get(owner+'.'+a.v);
      if(alias)add(a,a.v+' is a native symbol. Call '+alias.name+' in Blood.','Call '+alias.name,alias.name.slice(owner.length+1));
      continue;
    }
    const params=require('./catalog').call(target)?.params;
    if(!params)continue;
    const end=t[i+1].pair;
    let arg=0;
    for(let j=i+2;j<end;j++){
      const tok=t[j];
      if(tok.v===','){arg++;continue;}
      if(tok.pair>j){j=tok.pair;continue;}
      if(tok.v==='<'||tok.v==='|')break;
      if(!tok.literal||params[arg]?.type!=='std.ffi.CStr'||!['(',','].includes(t[j-1].v)||![',',')'].includes(t[j+1].v))continue;
      const raw=model.source.slice(tok.s,tok.e);
      if(/^"[^"\\$\x00\r\n]*"$/.test(raw))
        add(tok,'This parameter expects std.ffi.CStr.','Convert to a C string literal','c'+raw);
    }
  }
  return issues;
}
module.exports={convert,missingSymbol,bindings,lint};
