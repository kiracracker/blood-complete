'use strict';
const {scan}=require('./model');
// Only change the leading indentation of code lines. Keep literal content intact.
function indent(source,{insertSpaces,tabSize}){
  if(source.length>220000||source.includes('/*'))return [];
  const {code,spans}=scan(source);
  const unit=insertSpaces?' '.repeat(Math.max(1,Math.min(16,tabSize||4))):'\t';
  const edits=[],stack=[];
  let offset=0,line=0,index=0;
  for(const raw of source.split('\n')){
    const masked=code.slice(offset,offset+raw.length);
    while(spans[index]?.end<=offset)index++;
    const literal=spans[index]?.start<offset&&spans[index]?.end>offset;
    const closing=masked.trimStart().match(/^[}\])]+/)?.[0].length||0;
    if(!literal&&raw.trim()){
      const before=raw.match(/^[ \t]*/)[0];
      const after=unit.repeat(Math.max(0,stack.length-closing));
      if(before!==after)edits.push({line,length:before.length,after});
    }
    for(const ch of masked){
      const open='([{'.indexOf(ch);
      if(open>=0)stack.push(')]}'[open]);
      else if(')]}'.includes(ch)&&stack.pop()!==ch)return [];
      if(stack.length>128)return [];
    }
    offset+=raw.length+1;line++;
  }
  return stack.length?[]:edits;
}
function register(v,context){
  context.subscriptions.push(v.languages.registerDocumentFormattingEditProvider({language:'blood'},{
    provideDocumentFormattingEdits(doc,options){
      return indent(doc.getText(),options).map(e=>v.TextEdit.replace(new v.Range(e.line,0,e.line,e.length),e.after));
    }
  }));
}
module.exports={indent,register};
