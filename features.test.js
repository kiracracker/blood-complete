'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=process.env.BLOOD_EXTENSION_PATH||__dirname;
const {analyze}=require(path.join(root,'model'));
const {references,localRename,hints}=require(path.join(root,'symbols'));
const {discover,selectable,register}=require(path.join(root,'explorer'));
const idle=()=>({dispose(){}});
test('local references include interpolation, exclude comments and separate same-name bindings',()=>{
  const text='fn one(n: i32) { // n\n let x = n\n "n $n" }\nfn two(n: i32) { n }';
  const m=analyze(text),at=text.indexOf('n:');
  assert.equal(references(m,at,false).length,2);
  assert.equal(localRename(m,at,'count').length,3);
  for(const name of ['fn','new name','x','1n','_'])assert.throws(()=>localRename(m,at,name));
  assert.throws(()=>localRename(m,text.indexOf('one'),'three'),/local binding/);
});
test('type hints skip annotations and handle external bindings and nested argument lists',()=>{
  const code='extern service Graphics { fn draw(width: u32, height: u32) -> bool = "Draw" }\nfn max(x:u32,y:u32) -> u32 { x }\nfn f() { let size:u32 = 20\n let ok = Graphics.draw(max(1, 2), size) }';
  const m=analyze(code);
  assert.deepEqual(hints(m,0,code.length,true,true).map(h=>h.label),[': bool','width:','x:','y:','height:']);
  assert.deepEqual(hints(m,0,code.length,true,false).map(h=>h.label),[': bool']);
  assert.deepEqual(hints(m,code.indexOf('size)'),code.length,false,true).map(h=>h.label),['height:']);
});
test('test scanning ignores strings, handles CRLF and groups overlapping filters',()=>{
  const tests=discover('// test "ignore" {}\r\nlet s = r#"test "skip" {}"#\r\n test "one" {}\ntest "one two" {}');
  assert.deepEqual(tests.map(t=>[t.name,t.line,t.col]),[['one',2,1],['one two',3,0]]);
  assert.equal(selectable(tests),false);
  assert.equal(selectable([tests[0]]),true);
});
function testHarness(t){
  const uri={scheme:'file',fsPath:path.resolve('example.blood'),toString:()=>'/example.blood'};
  const doc={uri,getText:()=>doc.text,text:'test "one" {}\ntest "two" {}'};
  const events=[],calls=[],subscriptions=[];
  function collection(parent){
    const map=new Map();
    map.add=item=>{item.parent=parent;map.set(item.id,item);};
    map.replace=()=>map.clear();
    return map;
  }
  const controller={...idle(),items:collection(),
    createTestItem:(id,label,uri)=>{const item={id,label,uri};item.children=collection(item);return item;},
    createRunProfile(name,mode,callback){this.run=callback;},
    createTestRun(){return Object.fromEntries(['enqueued','started','skipped','passed','failed','errored','appendOutput','end']
      .map(kind=>[kind,item=>events.push([kind,item?.label])]));}
  };
  const workspace={isTrusted:true,textDocuments:[doc],getWorkspaceFolder:()=>true,findFiles:async()=>[uri],
    openTextDocument:async()=>doc,asRelativePath:()=>uri.fsPath,onDidSaveTextDocument:idle,
    onDidGrantWorkspaceTrust:idle,onDidChangeWorkspaceFolders:idle,
    createFileSystemWatcher:()=>({...idle(),onDidCreate:idle,onDidChange:idle,onDidDelete:idle})};
  const v={workspace,tests:{createTestController:()=>controller},Range:class{},TestMessage:class{},TestRunProfileKind:{Run:1}};
  register(v,{subscriptions},async(d,name)=>{calls.push(name);return name==='two'?1:0;});
  t.after(()=>subscriptions.forEach(s=>s.dispose()));
  return {workspace,controller,events,calls,doc};
}
test('Test Explorer honors excluded tests, cancellation and the selected result',async t=>{
  const {controller,events,calls}=testHarness(t);
  await controller.resolveHandler();
  const file=[...controller.items.values()][0];
  const [one,two]=file.children.values();
  await controller.run({exclude:[one]},{});
  assert.deepEqual(calls,['two']);assert.ok(events.some(([kind])=>kind==='failed'));
  await controller.run({include:[one,two]},{isCancellationRequested:true});
  assert.deepEqual(calls,['two']);
  await controller.run({include:[one]},{});
  assert.deepEqual(calls,['two','one']);assert.ok(events.some(([kind])=>kind==='passed'));
  assert.equal(events.filter(([kind])=>kind==='end').length,3);
});
test('Test Explorer executes nothing in untrusted workspaces or for stale test names',async t=>{
  const {workspace,controller,doc,calls,events}=testHarness(t);
  workspace.isTrusted=false;
  await controller.refreshHandler();assert.equal(controller.items.size,0);
  workspace.isTrusted=true;await controller.refreshHandler();
  doc.text='test "renamed" {}';
  await controller.run({},{});
  assert.deepEqual(calls,[]);assert.ok(events.some(([kind])=>kind==='errored'));
});
