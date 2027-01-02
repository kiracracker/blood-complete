'use strict';
const vscode=require('vscode');
const assert=require('node:assert/strict');
const fs=require('node:fs');
async function run() {
  const log=[];
  function report(message){log.push(message);console.log(message);}
  try {
    const ext=vscode.extensions.getExtension('kiracracker.blood-complete');
    assert(ext,'Blood Complete VSIX must be installed in the test profile');
    const doc=await vscode.workspace.openTextDocument({language:'blood',content:'std.sys.Stdio.'});
    const editor=await vscode.window.showTextDocument(doc);
    await ext.activate();
    report('Activated '+ext.id+' '+ext.packageJSON.version+' in VS Code '+vscode.version);
    async function input(text) {
      await editor.edit(b=>b.replace(new vscode.Range(doc.positionAt(0),doc.positionAt(doc.getText().length)),text));
      const p=doc.positionAt(text.length);
      editor.selection=new vscode.Selection(p,p);
      return p;
    }
    for(const [prefix,target] of [['std.','sys'],['std.sys.','Stdio'],['std.sys.Stdio.','write_out'],
      ['std.sys.Fs.re','read_text'],['std.json.','encode'],['let x = "hi"\nx.','trim'],
      ['fn greet() -> str { "hello" }\ngre','greet']]){
      const p=await input(prefix);
      const list=await vscode.commands.executeCommand('vscode.executeCompletionItemProvider',doc.uri,p,prefix.endsWith('.')?'.':undefined);
      const item=list.items.find(it=>(it.label.label||it.label)===target);
      assert(item, 'Missing '+target+' for '+prefix);
      report(prefix.split('\n').at(-1)+' -> '+target);
      if(target==='write_out'){
        assert(item.insertText instanceof vscode.SnippetString);
        await editor.insertSnippet(item.insertText,item.range?.replacing||item.range||editor.selection);
        assert.equal(doc.getText(),'std.sys.Stdio.write_out(bytes)');
        assert.equal(doc.getText(editor.selection),'bytes');
        report('Editable argument selected in editor');
        await vscode.commands.executeCommand('leaveSnippet');
      }
    }
    const p=await input('std.path.join("dir", ');
    const help=await vscode.commands.executeCommand('vscode.executeSignatureHelpProvider',doc.uri,p,',');
    assert.equal(help.activeParameter,1);
    assert(help.signatures.some(s=>s.label.includes('std.path.join')));
    report('Signature help for second argument');
    const q=await input('std.sys.Stdio.write_out');
    const h=await vscode.commands.executeCommand('vscode.executeHoverProvider',doc.uri,q.translate(0,-1));
    assert(h.some(x=>x.contents.some(c=>c.value?.includes('std.sys.IoError'))));
    report('Hover displays I/O errors');
    assert((await vscode.commands.getCommands()).includes('bloodComplete.search'));
    report('Search command registered');
    assert(h.some(x=>x.contents.some(c=>c.value?.replaceAll('&nbsp;', ' ').includes('Example call'))));
    if(process.env.BLOOD_SAMPLE){
      const file=await vscode.workspace.openTextDocument(vscode.Uri.file(process.env.BLOOD_SAMPLE));
      await vscode.window.showTextDocument(file);
      for(const action of ['check','build','test','run']){
        report('Starting '+action);
        const status=await vscode.commands.executeCommand('bloodComplete.'+action);
        assert.equal(status,0,action);
        report(action+' OK');
      }
    }
    report('PASS');
  } catch(e) {report('FAIL '+(e.stack||e));throw e;}
  finally {if(process.env.BLOOD_TEST_REPORT)fs.writeFileSync(process.env.BLOOD_TEST_REPORT,log.join('\n'));}
}
module.exports={run};
