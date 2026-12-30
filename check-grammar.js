'use strict';
// Optional integration test: use vscode-textmate and vscode-oniguruma from NODE_PATH.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const tm=require('vscode-textmate'),onig=require('vscode-oniguruma');
const root=process.env.BLOOD_EXTENSION_PATH||__dirname;
async function run(){
  const wasm=fs.readFileSync(process.env.ONIG_WASM||require.resolve('vscode-oniguruma/release/onig.wasm'));
  await onig.loadWASM(wasm.buffer.slice(wasm.byteOffset,wasm.byteOffset+wasm.byteLength));
  const manifest=require(path.join(root,'package.json'));
  const grammar=require(path.join(root,manifest.contributes.grammars[0].path));
  const registry=new tm.Registry({onigLib:Promise.resolve(onig),loadGrammar:async id=>id===grammar.scopeName?grammar:null});
  const grammarImpl=await registry.loadGrammar(manifest.contributes.grammars[0].scopeName);
  function scopes(line){
    return grammarImpl.tokenizeLine(line,tm.INITIAL).tokens.map(t=>[line.slice(t.startIndex,t.endIndex),t.scopes.at(-1)]);
  }
  for(const [line,word,scope] of [
    ['pub fn main() needs { std.sys.Stdio } {','main','entity.name.function'],
    ['fn Player.label(player: Player) -> str {','player','variable.parameter'],
    ['std.sys.Stdio.write_out("Hi")?','write_out','entity.name.function'],
    ['let n = 0xFFu64','0xFFu64','constant.numeric'],
    ['// fn test()','// fn test()','comment.line'],
    ['let sample = r#"fn test()"#','fn test()','string.'],
    ['let msg = "$name"','$name','variable.interpolation'],
    ['let msg = "$'+'{player.score}"','score','variable.other.property'],
    ['fn run() fails { std.Malformed }','fails','keyword.control'],
    ['struct Player {','Player','entity.name.type']
  ])assert(scopes(line).some(([s,k])=>s===word&&k.startsWith(scope)),line+' '+JSON.stringify(scopes(line)));
  let state=tm.INITIAL;
  const src=fs.readFileSync(path.join(root,'playground.blood'),'utf8');
  for(const line of src.split(/\r?\n/)){
    const result=grammarImpl.tokenizeLine(line,state);
    assert(!result.stoppedEarly);
    state=result.ruleStack;
  }
  assert.equal(state.depth,1);
  console.log('TextMate grammar passed all 10 token checks and the complete playground.');
  registry.dispose();
}
run().catch(e=>{console.error(e);process.exitCode=1;});
