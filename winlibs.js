'use strict';
const {missingSymbol}=require('./bindings');
// Library names are from the Requirements tables of the linked Microsoft Learn pages.
// Never open a URL supplied by a program or a build log.
const index=new Map();
for(const [header,lib,symbols] of [
  ['winuser','User32','CreateWindowExW DispatchMessageW GetCursorPos RegisterClassExW DestroyWindow GetDC ReleaseDC LoadCursorW PeekMessageW'],
  ['wingdi','Gdi32','ChoosePixelFormat SetPixelFormat SwapBuffers'],
  ['wingdi','Opengl32','wglCreateContext wglGetProcAddress'],
  ['timeapi','Winmm','timeBeginPeriod timeEndPeriod timeGetTime'],
  ['shellapi','Shell32','DragQueryFileW'],
  ['combaseapi','Ole32','CoInitializeEx'],
  ['winsock2','Ws2_32','WSAStartup']
]){
  for(const symbol of symbols.split(' ')){
    const url='https://learn.microsoft.com/en-us/windows/win32/api/'+header+'/nf-'+header+'-'+symbol.toLowerCase();
    index.set(symbol,{symbol,library:lib+'.lib',url});
  }
}
function lookup(line){
  const raw=missingSymbol(line)||line.trim().replace(/^__imp_/,'').replace(/@\d+$/,'');
  return index.get(raw)||index.get(raw.replace(/^_/,''));
}
function summary(hits){
  const groups=new Map();
  for(const {symbol,library} of hits){
    if(!groups.has(library))groups.set(library,new Set());
    groups.get(library).add(symbol);
  }
  return [...groups].map(([lib,names])=>'  '+lib+'  ←  '+[...names].join(', ')).join('\n');
}
function register(v,context){
  context.subscriptions.push(v.commands.registerCommand('bloodComplete.windowsLibrary',async()=>{
    const editor=v.window.activeTextEditor;
    const selection=editor&&!editor.selection.isEmpty?editor.document.getText(editor.selection).slice(0,20000):'';
    const selected=new Set(selection.split(/\r?\n/).map(lookup).filter(Boolean));
    const list=[...index.values()].sort((a,b)=>Number(selected.has(b))-Number(selected.has(a))||a.symbol.localeCompare(b.symbol));
    const choice=await v.window.showQuickPick(list.map(hit=>({label:hit.symbol,description:hit.library,url:hit.url,
      detail:selected.has(hit)?'Matched selection · Open Microsoft Learn':undefined})),{
      title:'Windows import libraries · Select a function to open Microsoft Learn',
      placeHolder:'Find a Win32 symbol or library',matchOnDescription:true});
    if(choice)await v.env.openExternal(v.Uri.parse(choice.url));
  }));
}
module.exports={lookup,summary,register};
