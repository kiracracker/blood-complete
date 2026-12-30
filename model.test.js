'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {analyze,scan}=require('./model');
const {complete,signature}=require('./context');
const lib=require('./catalog');
const labels=source=>complete(source).map(s=>s.label);
test('vector completion filters byte-only operations by element type',()=>{
  for (const init of ['let v = Vec.new<str>()','let v: Vec<str> = []','let v = "a,b".split(",")']){
    const offered=labels(init+'\nv.');
    assert(offered.includes('push'));
    for(const name of ['push_byte','push_bytes','push_hex'])assert(!offered.includes(name),init+' '+name);
    assert(labels(init+'\nv.get(0)?.').includes('trim'));
  }
  assert(labels('let v = Vec.new<u8>()\nv.').includes('push_byte'));
  assert(!labels('let v = Vec.new<u64>()\nv.').includes('push_byte'));
  assert(!labels('Vec.new<str>().').includes('push_bytes'));
});
const sample=[
  'struct Player { name: str, score: u64 }',
  'enum Mode { Solo, Team { id: u64 } }',
  'fn Player.greet(',
  '    player: Player,',
  '    prefix: str,',
  ') -> str { player.name }',
  'fn run() {',
  '    let p = Player { name: "Ada", score: 42 }'
].join('\n')+'\n';
test('completes custom structs, methods and enum variants',()=>{
  assert.deepEqual(labels(sample+'p.'),['name','score','greet']);
  assert.deepEqual(labels(sample+'Mode.'),['Solo','Team']);
  assert.deepEqual(labels(sample+'Player.'),['greet']);
  assert.equal(lib.insertion(complete(sample+'p.gr')[0]),'greet($'+'{1:prefix})$0');
  assert.deepEqual(signature(sample+'p.greet(').parameters.map(p=>p.key),['prefix']);
  assert.deepEqual(signature(sample+'Player.greet(').parameters.map(p=>p.key),['player','prefix']);
});
test('chained calls follow known result and field types',()=>{
  for(const path of ['p.name.', 'p.greet("Hi").', 'p.name.trim().','std.sys.Fs.read_text("x")?.trim().']){
    assert(labels(sample+path).includes('split'),path);
  }
  assert(labels(sample+'let names = p.name.trim().split(",")\nnames.').includes('push'));
});
test('parameter and variable completions follow block scope',()=>{
  const code='fn run(text: str) {\n let base = "hi"\n if true {\n let local_value = 1u64\n }\n';
  assert(!labels(code+'loc').includes('local_value'));
  assert(labels(code+'te').includes('text'));
  assert(labels(code+'ba').includes('base'));
  assert(!labels(code+'}\nfn next() {\n te').includes('text'));
});
test('short names generate full paths and respect local names and settings',()=>{
  const short=complete('write_ou').find(s=>s.label==='write_out');
  assert.equal(lib.insertion(short),'std.sys.Stdio.write_out($'+'{1:bytes})$0');
  assert.equal(lib.insertion(short,'(s)?'),'std.sys.Stdio.write_out');
  assert(!complete('read_te','read_te',{shortNames:false}).some(s=>s.qualified));
  assert(complete('fn write_out() {}\nwrite_ou').filter(s=>s.label==='write_out').every(s=>!s.qualified));
});
test('colors distinguish roles and do not leak into comments or raw strings',()=>{
  const code='fn run(s: str) needs { std.sys.Stdio } {\n std.sys.Stdio.eprintln(s)\n // std.sys.Stdio\n r#"hello $s"#\n}';
  const m=analyze(code);
  const categories=Object.fromEntries(m.marks.map(a=>[code.slice(a.s,a.e),a.kind]));
  assert.equal(categories.run,'function');assert.equal(categories.Stdio,'service');
  assert.equal(categories.std,'namespace');assert.equal(categories.eprintln,'function');
  assert.equal(categories.needs,'effect');assert.equal(categories.s,'parameter');
  assert(!m.marks.some(a=>a.s>=code.indexOf('//')));
});
test('declarations, uses and interpolation agree across nested scopes',()=>{
  const code='fn f(x: str) {\n let a = x\n if true { let x = "inner"\n x.trim() }\n "$x" \n x.trim()\n}';
  const m=analyze(code);
  const outer=m.at(code.indexOf('x:')).entry;
  const inner=m.at(code.indexOf('x =')).entry;
  assert.notEqual(outer,inner);
  assert.equal(m.at(code.indexOf('$x')+1).entry,outer);
  assert.equal(m.references.filter(r=>r.entry===outer).length,4);
  assert.equal(m.references.filter(r=>r.entry===inner).length,2);
});
test('UTF-16 offsets, CRLF and unterminated strings',()=>{
  const src='// ☕️ العربية\r\nlet icon = "✨"\r\nlet s = r##"fn ghost() {}"##\r\nfn real() {}';
  const m=analyze(src);
  assert.equal(m.decls[0].name,'real');assert.equal(m.decls[0].start,src.indexOf('real'));
  assert.equal(scan(src).code.length,src.length);
  for(const before of ['r"std.', 'b"std.', 'c"std.', '"""'+ '\nstd.',"'std.",'// std.']){
    assert.deepEqual(labels(before),[]);
  }
});
test('incomplete edits are safe to analyze',()=>{
  for(let i=0;i<sample.length;i++){
    const before=sample.slice(0,i);
    assert.doesNotThrow(()=>{complete(before);signature(before);});
  }
});
