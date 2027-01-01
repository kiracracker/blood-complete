'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const root=process.env.BLOOD_EXTENSION_PATH||__dirname;
const {register}=require(path.join(root,'tasks'));
const {parse}=require(path.join(root,'issues'));
const {plain}=require(path.join(root,'runner'));
const idle=()=>({dispose(){}});
class Emitter{
  event=fn=>{this.fn=fn;return idle();};
  fire(s){this.fn(s);}
  dispose(){}
}
function setup(t,sample){
  const subscriptions=[],terminals=[],commands={},errors=[],failures=[],issues=new Map();
  const cwd=sample?path.dirname(sample):fs.mkdtempSync(path.join(os.tmpdir(),'bc test '));
  const file=sample||path.join(cwd,'main.blood');
  if(!sample){
    fs.writeFileSync(path.join(cwd,'package.blood'),'');
    fs.writeFileSync(file,'');
    t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
  }
  // Node stands in for the compiler, executing an actual process per command.
  const config={compilerPath:sample?'':process.execPath,runArguments:[]};
  let changed;
  const doc={languageId:'blood',uri:{scheme:'file',fsPath:file}};
  const api={
    commands:{registerCommand(id,fn){commands[id.split('.')[1]]=fn;return idle();}},
    get tasks(){assert.fail('Must never dispatch task events');},
    EventEmitter:Emitter,Uri:{file:fsPath=>({scheme:'file',fsPath})},
    Range:class{constructor(...coords){this.coords=coords;}},
    Diagnostic:class{constructor(range,message,severity){Object.assign(this,{range,message,severity});}},
    DiagnosticSeverity:{Error:0,Warning:1},
    languages:{createDiagnosticCollection:()=>({...idle(),clear:()=>issues.clear(),
      set:(uri,list)=>issues.set(uri.fsPath,list),delete:uri=>issues.delete(uri.fsPath)})},
    workspace:{isTrusted:true,textDocuments:[doc],getWorkspaceFolder:()=>({uri:{fsPath:cwd}}),
      onDidChangeTextDocument:f=>{changed=f;return idle();},
      getConfiguration:()=>({get:(k,d)=>config[k]??d})},
    window:{activeTextEditor:{document:doc},
      showOpenDialog:async()=>[api.Uri.file(process.execPath)],
      createOutputChannel:name=>({...idle(),appendLine:s=>(name==='Blood Failures'?failures:errors).push(s),show(){}}),
      createTerminal({name,pty}){
        const term={name,pty,text:'',show(){if(!this.opened){this.opened=true;setImmediate(()=>pty.open());}},
          dispose:()=>pty.close()};
        terminals.push(term);
        pty.onDidWrite(s=>{term.text+=s;});
        return term;
      }}
  };
  const execute=register(api,{subscriptions});
  t.after(()=>{for(const s of subscriptions)s.dispose();});
  return {api,commands,config,terminals,errors,failures,execute,doc,issues,cwd,file,
    edit:()=>changed({document:doc,contentChanges:[{}]}),
    script:(command,code)=>fs.writeFileSync(path.join(cwd,command),code)};
}

test('restricted mode and missing compiler stay silent without starting a terminal',async t=>{
  const s=setup(t);
  s.api.workspace.isTrusted=false;
  await s.commands.run();
  assert.match(s.errors[0],/trusted/);
  s.api.workspace.isTrusted=true;
  s.config.compilerPath=path.join(s.cwd,'missing');
  await s.commands.test();
  assert.match(s.errors[1],/ENOENT/);
  assert.equal(s.terminals.length,0);
});

test('all actions bypass tasks and keep separate arguments, exit codes and silent output',async t=>{
  const s=setup(t);
  for(const c of ['run','build','check','test'])s.script(c,`
    process.stdout.write('\\x07نجاح\\x07'+JSON.stringify(process.argv.slice(2))+'\\n');
    process.stderr.write('\\x1b[31merror\\x1b[0m\\x07\\x1b]633;D;1\\x07');
    process.exitCode=${c==='test'?1:0};`);
  s.config.runArguments=['hello world','& x','$(echo unwanted)'];
  for(const [action,expected] of Object.entries({run:['--',...s.config.runArguments],runFile:[s.file,'--',...s.config.runArguments],
    check:[],test:[],build:[],release:['--release']})){
    const code=await s.commands[action]();
    assert.equal(code,action==='test'?1:0);
    const output=s.terminals.at(-1).text;
    assert.ok(output.includes('نجاح'+JSON.stringify(expected)),output);
    assert.doesNotMatch(output,/[\x07\x1b\x9b\x9d]/);
    assert.match(output,/error/);
    assert.ok(output.includes('Exit '+code));
  }
  s.config.runArguments=['-e','process.stdout.write("direct\\x07")'];
  assert.equal(await s.commands.runBuilt(),0);
  assert.match(s.terminals.at(-1).text,/direct/);
  assert.equal(s.terminals.length,7);
  s.script('run','process.exitCode=9');
  assert.equal(await s.commands.run(),9);
  s.script('test','process.exitCode=0');
  assert.equal(await s.commands.test(),0);
  assert.equal(s.terminals.length,7);
  assert.equal(s.errors.length,9);
  assert.ok(s.errors.some(line=>line.includes('Test · Exit 1')));
  assert.ok(s.errors.some(line=>line.includes('Run · Exit 9')));
});

test('CLI tracks source coordinates, ignores external files and clears stale results',async t=>{
  const s=setup(t);
  s.script('check',`
    process.stderr.write('\\x07main.blo');
    setTimeout(()=>process.stderr.write('od:12:4: error: unknown function\\nmain.blood:12:4: error: unknown function\\n'+
      '../outside.blood:4:1: error: ignore\\nmain.blood:17:2: warning: unused'),15);
    process.exitCode=1;`);
  assert.equal(await s.commands.check(),1);
  assert.equal(s.issues.size,1);
  const problems=s.issues.get(s.file);
  assert.equal(problems.length,2);
  assert.deepEqual(problems[0].range.coords,[11,3,11,4]);
  assert.equal(problems[1].severity,1);
  s.edit();assert.equal(s.issues.size,0);
  await s.commands.check();assert.equal(s.issues.size,1);
  await s.commands.clearProblems();assert.equal(s.issues.size,0);
  await s.commands.check();
  s.script('check','console.log("ok")');
  assert.equal(await s.commands.check(),0);assert.equal(s.issues.size,0);
});

test('source reports include Windows paths, checker failures, compiler arrows and traps',()=>{
  assert.deepEqual(parse('C:\\My Project\\src\\demo.blood:32:4: error: type mismatch'),
    {file:'C:\\My Project\\src\\demo.blood',line:31,column:3,message:'error: type mismatch',warning:false});
  assert.equal(parse('error  [access] rejected at src/main.blood:2:1').file,'src/main.blood');
  assert.equal(parse('fail cases=1: blood trap: division_by_zero in test at main.blood:7').line,6);
  assert.equal(parse('--> lib.blood:9:10','error: invalid argument').message,'error: invalid argument');
  assert.equal(parse('lld-link: error: undefined symbol'),undefined);
  for(const chunk of ['\x1b]633;', 'D;1\x07','\x9d','\x07\x07','\x1b[30m'])assert.doesNotMatch(plain(chunk),/[\x07\x1b\x9d]/);
});

async function ready(s){
  for(let i=0;i<200;i++){
    if(s.terminals.at(-1)?.text.includes('ready'))return s.terminals.at(-1);
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('Program did not start');
}
test('interactive input, backspace and tab reuse stay quiet',async t=>{
  const s=setup(t);
  s.script('run','console.log("ready");process.stdin.once("data",chunk=>{console.log("got:"+chunk);process.exit(0)})');
  const result=s.commands.run(),term=await ready(s);
  term.pty.handleInput('abc\x07\x7fd\r');
  assert.equal(await result,0);
  assert.match(term.text,/got:abd/);assert.doesNotMatch(term.text,/\x07/);
});
test('Stop, Ctrl+C and closing a terminal cancel only the running command',async t=>{
  const s=setup(t);
  s.script('run','console.log("ready");setInterval(()=>{},1000)');
  for(const how of ['stop','interrupt','close']){
    const result=s.commands.run(),term=await ready(s);
    await s.commands.test();
    assert.match(s.errors.at(-1),/already running/);
    if(how==='stop')await s.commands.stop();
    else if(how==='close')term.dispose();
    else term.pty.handleInput('\x03');
    assert.equal(await result,undefined);
    assert.doesNotMatch(term.text,/\x07/);
    term.text='';
  }
});
test('compiler smoke test with Blood',{skip:!process.env.BLOOD_SAMPLE},async t=>{
  const s=setup(t,process.env.BLOOD_SAMPLE);
  for(const action of ['check','build','release','test','runFile']){
    assert.equal(await s.commands[action](),0,s.terminals.at(-1)?.text||s.errors.join(' '));
  }
  assert.match(s.terminals.at(-1).text,/hello from demo/);
});
test('failed runs capture the final output and Stop is excluded',async t=>{
  const s=setup(t);
  s.script('run','console.error("blood trap: division_by_zero in demo at main.blood:8\\x07");process.exitCode=101');
  assert.equal(await s.commands.run(),101);
  assert.equal(s.failures.length,1);
  assert.match(s.failures[0],/Exit 101/);assert.match(s.failures[0],/division_by_zero/);
  assert.doesNotMatch(s.failures[0],/\x07/);
  assert.equal(s.issues.get(s.file)[0].range.coords[0],7);
  s.script('run','console.log("ready");setInterval(()=>{},1000)');
  const result=s.commands.run();await ready(s);await s.commands.stop();await result;
  assert.equal(s.failures.length,1);
});
test('Explorer targets the selected file even if another editor is active',async t=>{
  const s=setup(t);
  s.api.window.activeTextEditor=undefined;
  s.script('test','console.log(JSON.stringify(process.argv.slice(2))+"\\x07")');
  const out=[];
  const token={onCancellationRequested:idle};
  assert.equal(await s.execute(s.doc,'two words',token,line=>out.push(line)),0);
  assert.deepEqual(JSON.parse(out[0]),['-k','two words','.'+path.sep+'main.blood']);
  assert.doesNotMatch(out[0],/\x07/);
  await s.execute(s.doc,undefined,{isCancellationRequested:true},line=>out.push(line));
  assert.equal(out.length,1);
});
test('failed link suggests grouped Windows import libraries inside the silent terminal',async t=>{
  const s=setup(t);
  s.script('build','console.error("lld-link: error: undefined symbol: __declspec(dllimport) CreateWindowExW\\x07\\n'+
    'lld-link: error: undefined symbol: __imp_GetDC\\nlld-link: error: undefined symbol: __imp_SwapBuffers");process.exitCode=1');
  assert.equal(await s.commands.build(),1);
  const text=s.terminals[0].text;
  assert.match(text,/User32\.lib  ←  CreateWindowExW, GetDC/);
  assert.match(text,/Gdi32\.lib  ←  SwapBuffers/);
  assert.doesNotMatch(text,/\x07/);
  assert.match(s.failures[0],/User32\.lib/);
});
test('Lint runs only the read-only lint command',async t=>{
  const s=setup(t);
  s.script('lint','console.log("args="+JSON.stringify(process.argv.slice(2)))');
  assert.equal(await s.commands.lint(),0);
  assert.match(s.terminals[0].text,/args=\[\]/);
});
