'use strict';
const lib=require('./catalog');
const examples={
 'std.sys.Stdio.write_out':['std.sys.Stdio.write_out("Hello!\\n")?','Writes text to standard output.'],
 'std.sys.Stdio.write_err':['std.sys.Stdio.write_err("Error\\n")?','Writes text to standard error.'],
 'std.sys.Fs.read_text':['let text = std.sys.Fs.read_text("notes.txt")?','Reads a text file and returns its contents.'],
 'std.text.trim':['let clean = "  Ada  ".trim()','Removes surrounding ASCII whitespace.'],
 'std.path.join':['let file = std.path.join("src", "main.blood")','Combines two path segments.'],
 'std.Vec.push':['let items = Vec.new<u64>()\nlet value: u64 = 42\nitems.push(move value)','Appends an element to the vector.'],
 'std.json.encode':['let n: u64 = 42\nlet json = std.json.encode(n)','Serializes a value as JSON.']
};
function help(s){
  const e=s.entry,call=lib.call(e);
  if(!call)return;
  const args=lib.argumentsFor(s);
  const ret=call.tail.match(/^->\s*(.+?)(?=\s+(?:needs|fails|where|requires|ensures)\b|$)/)?.[1];
  const custom=e.kind==='local'?undefined:examples[e.name];
  const note=e.doc&&e.doc!=='Declared in this file.'?e.doc:undefined;
  const facts=(args.length?'Takes '+args.map(a=>a.label).join(', ')+'.':'Takes no arguments.')+
    (ret?' Returns '+ret+'.':'')+(/\bfails\b/.test(call.tail)?' Can fail. Use ? to propagate errors.':'');
  const binding=e.external?(e.native?'External C symbol: '+e.native:'External service function'):'';
  const description=[binding,note||custom?.[1],facts].filter(Boolean).join('\n');
  const name=s.receiver?(s.object||'value')+'.'+lib.leaf(e.name):lib.escapeName(e.name);
  const params=args.map(a=>{
    const value=(!a.mode&&({str:'"hello"',bool:'true','std.ffi.CStr':'c"Hello"',u64:'42',i32:'10',u32:'10',f32:'1.0',f64:'1.0'})[a.type])||a.key;
    return (a.mode?a.mode+' ':'')+value;
  });
  const code=custom?.[0]||name+'('+params.join(', ')+')'+(/\bfails\b/.test(call.tail)?'?':'');
  return {description,code};
}
module.exports={help};
