'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ctx=require('./context');
const lib=require('./catalog');
const labels=before=>ctx.complete(before).map(s=>s.label);
function get(before,label) {
  const found=ctx.complete(before).find(s=>s.label===label);
  assert.ok(found,'Missing '+label+' after '+before);
  return found;
}
test('standard library nesting, keywords and private operations',()=>{
  get('std.','sys'); get('std.sys.','Stdio'); get('std.sys.Stdio.wri','write_out');
  get('std.r#test.','TempDir');
  get('std.sys.Fs.','read_text');get('std.json.de','decode');
  assert(!labels('std.sys.Stdio.').includes('write_out_progress'));
  assert(!labels('std.sys.').includes('write_out'));
  assert.equal(labels('std.').length,new Set(labels('std.')).size);
});
test('snippets, existing call and type arguments',()=>{
  const s=get('std.sys.Stdio.wr','write_out');
  assert.equal(lib.insertion(s),'write_out($'+'{1:bytes})$0');
  assert.equal(lib.insertion(s,'(greet())?'),'write_out');
  assert.equal(lib.insertion(s,'',false),'write_out');
  assert.equal(lib.insertion(get('Vec.n','new'),'<u64>()'),'new');
  assert.equal(lib.insertion(get('std.sys.Stdio.','read_in')),'read_in(mut $'+'{1:into})$0');
  assert.equal(lib.insertion(get('std.sys.Stdio.','stdin_stat')),'stdin_stat()$0');
  assert.match(lib.displaySig(s.entry),/needs \{ std.sys.Stdio \} fails \{ std.sys.IoError \}/);
});
test('every function and service operation has a parseable parameter list',()=>{
  let n=0;
  for (const e of lib.data.symbols) {
    if (!['fn','operation'].includes(e.kind))continue;
    n++;
    const parsed=lib.call(e);
    assert.ok(parsed,e.sig);
    for (const param of parsed.params) {
      assert(param.type,e.sig);
      assert.equal(e.sig.slice(...param.span),param.label);
    }
  }
  assert(n>6000);
});
test('comments, escaped quotes and raw strings suppress suggestions',()=>{
  for(const prefix of ['// std.sys.','let a = "x\\"std.', 'r#"text "std.', 'std.sys. // std.']){
    assert.deepEqual(labels(prefix),[]);
  }
  get('let a = "https://example"\nstd.','text');
  get('// std.sys.\nstd.','sys');
  assert.equal(labels('let ').length,0);
});
test('fallback function completions are scoped to the current document',()=>{
  const source='pub fn greet() -> str { "Hello" }\nfn run() {\n    gre';
  const g=get(source,'greet');
  assert.equal(lib.insertion(g),'greet()$0');
  assert.equal(g.entry.sig,'pub fn greet() -> str');
  assert(!ctx.complete(source,source,{localFunctions:false}).some(s=>s.label==='greet'));
  get(source.replace(/gre$/,'greet().'),'trim');
});
test('typed and literal receivers, fields and enum variants',()=>{
  get('let text = "hello"\ntext.','starts_with');
  get('fn run(s: str) {\n  s.','split');
  get('let v: Vec<u64> = []\nv.','len');
  get('let entry: std.sys.DirEntry = value\nentry.','hidden');
  get('let v = Vec.new<u64>()\nv.','pop');
  assert.equal(lib.insertion(get('let v = Vec.new<u64>()\nv.','push')),'push(move $'+'{1:x})$0');
  assert.equal(lib.insertion(get('let foo = "x"\nfoo.','trim')),'trim()$0');
  assert(!labels('let v: Vec<u64> = []\nv.').includes('new'));
  get('Option.','Some'); get('Result.','Err'); get('std.u64.','MAX');
  assert.deepEqual(labels('unknown_member.'),[]);
  assert.deepEqual(ctx.complete('let a = "foo"\na.','',{receiverMethods:false}),[]);
});
test('signature help skips commas inside strings, nested calls and generics',()=>{
  for (const args of ['"a,b", ','fn_a(x,y), ','Vec.new<Map<str, str>>(), ','[1,2,3], ']){
    const s=ctx.signature('std.path.join('+args);
    assert.equal(s.active,1);
    assert.equal(s.parameters.length,2);
  }
  const call=ctx.signature('let n = "name"\nn.replace("a", ');
  assert.equal(call.parameters.length,2);
  assert.equal(call.parameters[1].key,'to');
  assert.equal(call.active,1);
  assert(!ctx.signature('std.path.join("a", "b")'));
  assert.equal(ctx.signature('std.json.decode<str>(').parameters[0].key,'text');
  const complex=lib.parseCall('fn f<K,V>(map: Map<K, V>, callback: |K, V| -> (), count: u64)');
  assert.deepEqual(complex.params.map(p=>p.key),['map','callback','count']);
});
test('types and hover resolution are deterministic',()=>{
  const s=ctx.findSymbol('std.sys.Stdio.write_out','','');
  assert.match(s.entry.doc,/standard output/);
  assert.equal(ctx.findSymbol('Vec.push','','').entry.name,'std.Vec.push');
  assert.equal(ctx.findSymbol('std.nonexistent','',''),undefined);
  assert.equal(ctx.findSymbol('std.r#test.TempDir','','').entry.name,'std.test.TempDir');
});
