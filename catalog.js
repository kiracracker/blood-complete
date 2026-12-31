'use strict';
const data = require('./stdlib.json');
const byName = new Map(), children = new Map(), aliases = new Map();
const leaf = path => path.slice(path.lastIndexOf('.') + 1);
const parent = path => path.slice(0, Math.max(0, path.lastIndexOf('.')));
const escapeName = name => name.replace(/^std\.test\b/, 'std.r#test');
const canonical = name => name.replace(/\br#/g, '');
function index(entry) {
  const name = entry.name;
  byName.set(name, entry);
  const owner = parent(name);
  if (!children.has(owner)) children.set(owner, new Map());
  children.get(owner).set(leaf(name), entry);
  if (entry.prelude) aliases.set(leaf(name), name);
  if (owner && !byName.has(owner)) {
    index({ name: owner, kind: 'module', sig: 'namespace ' + escapeName(owner), doc: '' });
  }
}
for (const s of data.symbols) index(s);
for (const type of ['i8','i16','i32','i64','u8','u16','u32','u64','f32','f64','bool']) {
  if (byName.has('std.'+type)) aliases.set(type, 'std.'+type);
}
function qualify(path) {
  const parts = canonical(path).split('.');
  parts[0] = aliases.get(parts[0]) || parts[0];
  return parts.join('.');
}

// Split parameters at outer commas only, even in nested generics and closure types.
function parseCall(sig) {
  const fn = /\bfn\s+[\w.#]+/.exec(sig);
  if (!fn) return;
  let depth = 0, start = -1, from = -1, bar = false;
  const params = [];
  function add(end) {
    const raw = sig.slice(from, end);
    const label = raw.trim();
    if (!label) return;
    const match = /^(?:\.\.\.)?(?:(move|mut)\s+)?(?:r#)?(\w+)\s*:\s*(.*)$/.exec(label);
    const offset = from + raw.indexOf(label);
    params.push({
      label, span: [offset, offset + label.length],
      key: match ? match[2] : 'arg' + (params.length + 1),
      mode: match?.[1] || '', type: match?.[3] || ''
    });
  }
  for (let i=fn.index+fn[0].length; i<sig.length; i++) {
    const c = sig[i];
    if (c==='(' && depth===0) { start=i; from=i+1; }
    if ('(<[{'.includes(c)) depth++;
    else if (')>]}'.includes(c) && !(c==='>' && sig[i-1]==='-')) {
      if (c===')' && depth===1 && start>=0) {
        add(i);
        return { params, tail: sig.slice(i+1).trim(), start, end: i };
      }
      depth--;
    } else if (depth===1 && start>=0) {
      if (c==='|') bar=!bar;
      if (c===',' && !bar) { add(i); from=i+1; }
    }
  }
}
const cache = new WeakMap();
function call(entry) {
  if (!entry || !['fn','operation','local'].includes(entry.kind)) return;
  if (!cache.has(entry)) cache.set(entry, parseCall(entry.sig));
  return cache.get(entry);
}
const baseType = type => type.replace(/^(?:view|mut|move)\s+/, '').split(/[<\s]/)[0];
function receiverType(type) {
  const base = baseType(type);
  if (base==='str') return 'std.text';
  if (base.startsWith('[')) return 'std.slice';
  const path = qualify(base);
  if (byName.has(path)) return path;
}
function methods(owner) {
  const result = [];
  for (const e of children.get(owner)?.values() || []) {
    const first = call(e)?.params[0];
    if (!first || e.kind!=='fn') continue;
    if (receiverType(first.type) === owner || baseType(first.type)===leaf(owner)) {
      result.push({ entry:e, label:leaf(e.name), receiver:true });
    }
  }
  for (const field of data.fields[owner] || []) result.push({entry:field,label:field.name});
  return result;
}
function publicLabel(entry) {
  return entry.name==='std.test' ? 'r#test' : leaf(entry.name);
}
function members(path) {
  return Array.from(children.get(qualify(path))?.values() || [], entry=>({entry,label:publicLabel(entry)}));
}
function roots() {
  return ['std', ...aliases.keys()].map(label=>({entry:byName.get(qualify(label)),label}));
}
function displaySig(entry) {
  const sig=entry.sig.replace(/\bstd\.test\b/g,'std.r#test');
  if(entry.external)return sig+(entry.native?' = "'+entry.native+'"':'')+'  // extern';
  if (entry.kind!=='operation') return sig;
  const parts=sig.replace(/ = "[^"]*"$/, '').split(' fails ');
  parts[0]+=' needs { '+escapeName(parent(entry.name))+' }';
  return parts.join(' fails ');
}
function argumentsFor(suggestion) {
  const parsed = call(suggestion.entry);
  return parsed?.params.slice(suggestion.receiver ? 1 : 0);
}
function insertion(suggestion, after='', insertArguments=true) {
  const {entry} = suggestion;
  const label = suggestion.qualified ? escapeName(entry.name) : suggestion.label;
  const args = argumentsFor(suggestion);
  if (!args || !insertArguments || /^\s*[(<]/.test(after)) return label;
  const placeholders = args.map((p,i) => (p.mode ? p.mode+' ' : '') +
    '$'+'{'+(i+1)+':'+p.key+'}');
  return label+'('+placeholders.join(', ')+')$0';
}
module.exports={ data,byName,leaf,escapeName,canonical,qualify,members,methods,roots,receiverType,
  parseCall,call,displaySig,argumentsFor,insertion };
