'use strict';
const lib=require('./catalog');
const {help}=require('./help');
const fs=require('node:fs');
const path=require('node:path');
async function library(v){
  const selected=await v.window.showQuickPick(lib.data.symbols.map(entry=>({
    label:lib.escapeName(entry.name),description:entry.kind,detail:lib.displaySig(entry),entry
  })),{title:'Blood standard library · '+lib.data.version,placeHolder:'Search by name or signature',matchOnDetail:true});
  if(!selected)return;
  const h=help(selected);
  const comment=s=>'// '+s.split(/\r?\n/).join('\n// ');
  const content=comment(lib.displaySig(selected.entry))+'\n\n'+comment(h?.description||selected.entry.doc||selected.label)+
    (h?'\n\n// Example · adapt the values to your project\n'+h.code:'')+'\n';
  return v.window.showTextDocument(await v.workspace.openTextDocument({language:'blood',content}),{preview:false});
}
const shapes={
 plus:'M12 5v14M5 12h14',play:'M6 4l13 8-13 8z',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 header:'M8 4H4v16h4M16 4h4v16h-4M9 9l-3 3 3 3M15 9l3 3-3 3',
 arrow:'M6 18L18 6M7 6h11v11',
 chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3'
};
function icon(name){return '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[name]+'"/></svg>';}
function render(){
 const nonce=require('node:crypto').randomBytes(18).toString('base64');
 const logo=fs.readFileSync(path.join(__dirname,'icon.png')).toString('base64');
 const rows=[['playground','play','Open playground','Try completions and tests in a sample file.'],
   ['importHeader','header','Import C header','Draft an external service from a .h file.'],
   ['library','book','Explore standard library','Browse '+lib.data.symbols.length.toLocaleString('en-US')+' symbols and open call examples.']];
 return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<title>Blood Complete</title><style nonce="${nonce}">
*{box-sizing:border-box}
body{margin:0;background:var(--vscode-editor-background,#151619);color:var(--vscode-editor-foreground,#f4f4f6);font:14px/1.48 var(--vscode-font-family,system-ui);--muted:var(--vscode-descriptionForeground,#afb0b8);--line:color-mix(in srgb,currentColor 16%,transparent);--red:#ff697b}
body.vscode-light{--red:#b41234}
main{width:min(840px,88%);margin:clamp(32px,9vh,112px) auto 36px}
header,.actions,.tool,.links,button,.row,.brand{display:flex;align-items:center}
header,.row,.tool{justify-content:space-between}
.brand{gap:11px;font-size:17px;font-weight:650;letter-spacing:-.4px}
.brand img{width:31px;height:31px;object-fit:contain}
small{color:var(--muted);font-size:12px}
header small{padding:3px 9px;border:1px solid var(--line);border-radius:7px;font-family:monospace}
.hero{display:grid;grid-template-columns:1fr 1fr;gap:6%;align-items:center;margin:48px 0 44px}
h1{font-weight:650;font-size:clamp(32px,4.8vw,48px);line-height:1.09;letter-spacing:-1.8px;margin:0}
h1 span{color:var(--red)}
p{color:var(--muted);margin:14px 0 24px;max-width:340px}
button{background:none;border:0;color:inherit;cursor:pointer;text-align:left;font:inherit;padding:0;gap:8px}
button:focus-visible{outline:2px solid var(--vscode-focusBorder,#82baff);outline-offset:3px}
button:hover{color:var(--red)}
button.primary{font-weight:600;background:#c81e40;color:white;padding:11px 18px;border-radius:7px}
button.primary:hover{background:#a91936}
.code{background:#121317;color:#e3e5f1;border:1px solid #35363d;border-radius:12px;overflow:hidden;box-shadow:0 8px 28px #0002}
.code div{font-size:12px;color:#c4c6cf;padding:12px 18px;border-bottom:1px solid #313238;display:flex;align-items:center;gap:8px}
.code img{width:14px}
pre{font:clamp(12px,1.48vw,14px)/1.8 var(--vscode-editor-font-family,monospace);margin:0;padding:21px 18px;overflow:auto}
b{color:#ef99ba;font-weight:500}i{color:#77d9d2;font-style:normal}em{color:#f9d685;font-style:normal}
h2{font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted);margin:0 0 12px}
.row{width:100%;padding:16px 5px;gap:18px;border-top:1px solid var(--line)}
.row>svg:first-child{color:var(--red)}
.row>svg:last-child{opacity:.62;width:15px}
.row span{flex:1;display:grid;grid-template-columns:43% 57%;align-items:center}
strong{font-weight:600}
.row small{font-size:13px}
.tool{margin-top:26px;border-radius:10px;padding:18px;background:color-mix(in srgb,currentColor 4%,transparent);border:1px solid var(--line);gap:14px;flex-wrap:wrap}
.tool>div:first-of-type{flex:1;min-width:165px}
.tool small{display:block;overflow-wrap:anywhere;margin-top:2px}
.links{gap:16px;flex-wrap:wrap;font-size:13px}
.links button{color:var(--vscode-textLink-foreground,#99c9ff)}
.links button:hover{text-decoration:underline}
[hidden]{display:none!important}
@media(max-width:740px){.hero{grid-template-columns:1fr;margin:30px 0}.code{display:none}.row span{grid-template-columns:1fr;gap:3px}.tool{align-items:flex-start}.links{width:100%}p{margin-bottom:16px}}
</style></head><body><main>
<header><div class="brand"><img alt="" src="data:image/png;base64,${logo}">Blood Complete</div><small>v4.0</small></header>
<section class="hero"><div><h1>Write <span>Blood.</span><br>Run it here.</h1><p>Start with a working example. Explore a function, run its tests and make it yours.</p>
<button class="primary" data-action="newProject">${icon('plus')} New project</button></div>
<div class="code"><div><img alt="" src="data:image/png;base64,${logo}">main.blood</div>
<pre><b>fn</b> <em>greet</em>() -&gt; <i>str</i> {
    <i>"Hello, Blood!\\n"</i>
}

<b>test</b> <i>"returns the greeting"</i> {
    <b>assert</b> <em>greet</em>() == <i>"Hello, Blood!\\n"</i>
}</pre></div></section>
<h2>Explore</h2>
${rows.map(([id,image,title,text])=>'<button class="row" data-action="'+id+'">'+icon(image)+'<span><strong>'+title+'</strong><small>'+text+'</small></span>'+icon('arrow')+'</button>').join('')}
<section class="tool" aria-label="Toolchain">${icon('chip')}<div aria-live="polite"><strong id="state">Blood compiler</strong><small id="path">Checking local paths…</small></div>
<div class="links"><button data-action="checkCompiler" hidden>Check version</button><button data-action="chooseCompiler" hidden>Choose compiler</button><button data-action="installCompiler" hidden>Install</button></div></section>
</main><script nonce="${nonce}">
const vscode=acquireVsCodeApi();
for(const btn of document.querySelectorAll('button'))btn.onclick=()=>vscode.postMessage(btn.dataset.action);
window.addEventListener('message',({data})=>{
 if(data.type!=='status')return;
 const {trusted,file,version}=data;
 document.getElementById('state').textContent=!trusted?'Restricted mode':file?'Compiler found':'Compiler not found';
 document.getElementById('path').textContent=!trusted?'Open a trusted folder to set up Blood.':file||'You can still explore the playground and library.';
 const action=name=>document.querySelector('[data-action="'+name+'"]');
 action('chooseCompiler').hidden=!trusted;
 action('checkCompiler').hidden=!trusted||!file;
 action('installCompiler').hidden=!trusted||!version||!!file;
 action('installCompiler').textContent='Install Blood '+version;
});
vscode.postMessage('ready');
</script></body></html>`;
}
module.exports={render,library};
