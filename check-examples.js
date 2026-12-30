'use strict';
// Exercise the actual default snippet expansions and generated calls in an isolated package.
const fs = require('node:fs'), assert=require('node:assert/strict');
const path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const snippets=Object.values(require('./snippets.json'));
const lib=require('./catalog');
const ctx=require('./context');
const compiler=process.argv[2] || process.env.BLOOD_COMPILER || 'blood';
const cwd=fs.mkdtempSync(path.join(process.env.BLOOD_BUILD_TEMP || os.tmpdir(),'blood-complete-check-'));
const fill = (text,values=[])=>text.replace(/\$\{(\d+):([^}]+)\}/g,(_,n,k)=>values[n-1]??k).replace(/\$0/g,'');
const snippet = name =>fill(snippets.find(s=>s.prefix===name).body.join('\n'));
function call(before,label,values) {
  const s=ctx.complete(before).find(x=>x.label===label);
  assert(s, 'Expected '+label);
  return fill(lib.insertion(s),values);
}
const src=[
  'namespace check_completion',
  snippet('bstruct'),snippet('benum'),snippet('bconst'),
  'fn number(flag: bool) -> u64 {',snippet('bif'),'}',
  'fn fallback(result: Result<u64, str>) -> u64 {',snippet('bresult'),'}',
  'test "additional templates" {',
  snippet('bvec'),'let value: u64 = LIMIT',snippet('bpush'),snippet('bmap'),
  'let text = " test "',snippet('btrim'),'assert clean == "test"',
  'assert scores.len() == 0','assert items.len() == 1',
  'assert number(true) == 1','assert fallback(.Ok(1)) == 1','}',
  snippet('bmain'),snippet('bfn'),snippet('btest'),
  'fn output() needs { std.sys.Stdio } fails { std.sys.IoError } {',
  snippet('bout'),snippet('berr'),'std.sys.Stdio.'+call('std.sys.Stdio.w','write_out',['"OK"'])+'?', '}',
  'fn read() -> str needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {',
  snippet('bread'),'text','}',
  'fn encode(value: u64) -> str {',snippet('bjson'),'json','}',
  'fn unwrap(option: Option<u64>) -> u64 {',snippet('boption'),'}',
  'fn count() {',snippet('bfor'),'}',
  'test "calls inserted by Blood Complete" {',
  'let s = " abc "',
  'assert s.'+call('let s = " abc "\ns.tr','trim',[])+' == "abc"',
  'let xs = Vec.new<u64>()','let x: u64 = 7',
  'xs.'+call('let xs = Vec.new<u64>()\nxs.pu','push',['x']),
  'assert xs.len() == 1',
  'assert std.path.'+call('std.path.jo','join',['"a"','"b"'])+'.len() == 3',
  'assert encode(7) == "7"', 'assert unwrap(.Some(8)) == 8','assert double(3) == 6','}'
].join('\n');
fs.writeFileSync(path.join(cwd,'package.blood'),'Package { name: "check_completion", version: "0.1.0", entry: "check_completion.main" }\n');
fs.writeFileSync(path.join(cwd,'main.blood'),src+'\n');
console.log('Testing '+snippets.length+' snippets and generated calls in '+cwd);
for(const action of ['check','test'])execFileSync(compiler,[action],{cwd,windowsHide:true,stdio:'inherit'});
const demo=path.join(cwd,'demo');
fs.mkdirSync(demo);
fs.writeFileSync(path.join(demo,'package.blood'),'Package { name: "playground", version: "0.1.0", entry: "playground.main" }\n');
fs.copyFileSync(path.join(__dirname,'playground.blood'),path.join(demo,'main.blood'));
for(const action of ['check','test'])execFileSync(compiler,[action],{cwd:demo,windowsHide:true,stdio:'inherit'});
