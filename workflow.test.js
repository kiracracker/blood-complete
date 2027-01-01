'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path');
const root=process.env.BLOOD_EXTENSION_PATH||__dirname;
const {convert,lint,missingSymbol,bindings}=require(path.join(root,'bindings'));
const {analyze}=require(path.join(root,'model'));
const {matchLinker}=require(path.join(root,'native'));
const {graph,register}=require(path.join(root,'impact'));
const header=[
  'typedef struct Color { unsigned char r, g, b, a; } Color;',
  'RLAPI void InitWindow(int width, int height, const char *title);',
  'RLAPI void ClearBackground(Color color); // Pass by value',
  'RLAPI bool WindowShouldClose(void);',
  'RLAPI double GetTime(void);'
].join('\r\n');
test('flat C record, parameters and symbols survive generation and the Blood analyzer',()=>{
  const {content,symbols,skipped}=convert(header,'Raylib');
  assert.deepEqual(symbols,['InitWindow','ClearBackground','WindowShouldClose','GetTime']);
  assert.deepEqual(skipped,[]);
  assert.match(content,/fn clear_background\(move color: Color\) = "ClearBackground"/);
  assert.match(content,/fn window_should_close\(\) -> bool/);
  assert.match(content,/title: std\.ffi\.CStr/);
  const model=analyze(content);
  assert.equal(model.types.get('Color').fields.size,4);
  assert.deepEqual(bindings(model).map(e=>e.native),symbols);
  assert.deepEqual(lint(model),[]);
});
test('C conversion reports unsupported cases without guessing signatures',()=>{
  const result=convert('void Buf(char *x); int V(int n,...); void F(void (*f)(int)); void Unknown(MyType value); '+
    'const char *GetName(void); void Flag(int x, int x); typedef struct Bad { int *p; } Bad; int Read(); '+
    'void ReadU32(uint32_t test); void ReadU32(double value);','Demo');
  assert.deepEqual(result.symbols,['ReadU32']);
  assert.equal(result.skipped.length,9);
  assert.match(result.content,/test_: u32/);
  assert.throws(()=>convert('#ifdef A\nvoid f(void);\n#endif','Foo'));
  assert.throws(()=>convert('int Read(void);','bad service'));
});
test('C quick fixes handle simple strings and avoid runtime strings, nested calls and comments',()=>{
  const text=convert(header,'Raylib').content+'\nfn f(){\nRaylib.InitWindow(1,2,"hi")\n'+
    'Raylib.init_window(max(1,2),4,"demo")\nRaylib.init_window(1,2,"$name")\n'+
    'Raylib.init_window(1,2,"a\\0")\n// Raylib.ClearBackground()\nRaylib.init_window(1,2,c"ok")\n}';
  const findings=lint(analyze(text));
  assert.deepEqual(findings.map(i=>i.replace),['init_window','c"demo"']);
  assert.deepEqual(findings.map(i=>text.slice(i.s,i.e)),['InitWindow','"demo"']);
  const decl='extern service UI { fn title(s:str) = "Title" }';
  assert.equal(lint(analyze(decl))[0].replace,'std.ffi.CStr');
  assert.equal(lint(analyze('fn title(s:str) {}')).length,0);
});
test('linker lookup understands common lld, GNU and MSVC messages',()=>{
  for(const text of ['lld-link: error: undefined symbol: __declspec(dllimport) InitWindow',
    'error LNK2019: unresolved external symbol __imp_InitWindow referenced in function main',
    "ld: undefined reference to 'InitWindow'",'ld.lld: error: undefined symbol: InitWindow'])
    assert.equal(missingSymbol(text),'InitWindow');
  assert.equal(missingSymbol('no problems'),undefined);
});
test('linker diagnostics use the declaration and reject changed or unrelated buffers',()=>{
  const cwd=path.resolve('demo'),m=analyze(convert(header,'Raylib').content);
  const doc={languageId:'blood',uri:{scheme:'file',fsPath:path.join(cwd,'api.blood')},version:1,
    positionAt:s=>({line:m.source.slice(0,s).split('\n').length-1,character:7})};
  const outside={...doc,uri:{...doc.uri,fsPath:path.resolve('demo2','api.blood')}};
  const items=[],feed=matchLinker({workspace:{textDocuments:[doc,outside]}},cwd,(_,item)=>items.push(item),()=>m);
  feed('lld-link: error: undefined symbol: InitWindow');
  doc.version++;feed('undefined reference to ClearBackground');
  assert.equal(items.length,1);
  assert.equal(items[0].file,doc.uri.fsPath);
  assert.match(m.source.split('\n')[items[0].line],/fn init_window/);
  assert.match(items[0].message,/Raylib.init_window/);
});
const src='extern service R { fn paint() = "Paint" }\nfn leaf() { R.paint() }\nfn worker() { leaf() leaf() }\n'+
  'fn a() { worker() b() }\nfn b() { a() }\ntest "second" { b() }\ntest "first" { leaf() }\ntest "ignored" { "leaf()" }';
test('impact walks nested and recursive calls without duplicating cases',()=>{
  const g=graph(analyze(src)),node=name=>g.nodes.find(n=>n.name===name);
  assert.deepEqual(g.related.get(node('R.paint')).map(n=>n.name),['second','first']);
  assert.deepEqual(g.related.get(node('worker')).map(n=>n.name),['second']);
  assert.equal(g.incoming.get(node('leaf')).get(node('worker')).length,2);
  assert.equal(g.outgoing.get(node('ignored')).size,0);
  assert.equal(graph(analyze('test "foo" {} test "foo bar" {}')).named,false);
});
test('related-test lenses run only matching tests, track result, respect edits, stop and trust',async()=>{
  const idle=()=>({dispose(){}});
  const doc={languageId:'blood',uri:{scheme:'file',toString:()=>'/test.blood'},version:1,positionAt:x=>x,getText:()=>src};
  const model=analyze(src),ran=[];
  let lens,click,stopping=false;
  const v={workspace:{isTrusted:true,getConfiguration:()=>({get:(k,d)=>d}),onDidChangeConfiguration:idle,onDidGrantWorkspaceTrust:idle},
    window:{activeTextEditor:{document:doc},setStatusBarMessage:idle},EventEmitter:class{fire(){}},Range:class{},
    CodeLens:class{constructor(r,command){this.command=command;}},
    commands:{registerCommand:(id,f)=>{click=f;return idle();}},
    languages:{registerCodeLensProvider:(s,f)=>{lens=f;return idle();},registerCallHierarchyProvider:idle}};
  register(v,{subscriptions:[]},()=>model,async(d,n)=>{ran.push(n);return stopping?undefined:n==='first'?1:0;});
  const commands=()=>lens.provideCodeLenses(doc).map(l=>l.command);
  const link=commands().find(c=>c.title==='Run 2 related tests');
  await click(...link.arguments);
  assert.deepEqual(ran,['second','first']);
  assert.ok(commands().some(c=>c.title.includes('Passed')));
  assert.ok(commands().some(c=>c.title.includes('Failed')));
  stopping=true;await click(...link.arguments);assert.equal(ran.length,3);
  doc.version++;await click(...link.arguments);assert.equal(ran.length,3);
  assert.ok(!commands().some(c=>c.title.includes('Passed')));
  v.workspace.isTrusted=false;assert.equal(commands().length,0);
});
test('Win32 lookup is exact, maps x86 import names and links only to known documentation',()=>{
  const {lookup}=require(path.join(root,'winlibs'));
  assert.equal(lookup('__imp__GetDC@4').library,'User32.lib');
  assert.equal(lookup('wglCreateContext').library,'Opengl32.lib');
  assert.equal(lookup('CreateWindowExW').url,'https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-createwindowexw');
  assert.equal(lookup('CreateWindowExW_more'),undefined);
  assert.equal(lookup('undefined symbol: unknown_func'),undefined);
});
test('compiler resolution respects explicit paths, PATH priority and user install fallback',t=>{
  const fs=require('node:fs'),{compilerPath}=require(path.join(root,'server'));
  const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'blood-user-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const name=process.platform==='win32'?'blood.exe':'blood';
  const bin=path.join(home,'.blood','bin');
  fs.mkdirSync(bin,{recursive:true});
  fs.writeFileSync(path.join(bin,name),'');
  fs.writeFileSync(path.join(home,name),'');
  assert.equal(compilerPath('',{PATH:'.'},home),path.join(bin,name));
  assert.equal(compilerPath('',{PATH:home},home),path.join(home,name));
  assert.equal(compilerPath(process.execPath,{PATH:home},home),process.execPath);
  assert.equal(compilerPath('./untrusted',{PATH:home},home),undefined);
});
