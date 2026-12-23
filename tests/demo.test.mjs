import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
test('public demo opens with fictional totals, has no Gmail network request and hides credentials',async()=>{
 const html=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');const els=new Map([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,{id,value:'',hidden:false,checked:false,textContent:'',classList:{toggle(){}}}]));
 const get=id=>{assert.ok(els.has(id),id);return els.get(id)};const storage=new Map();let calls=0;
 Object.defineProperty(globalThis,'navigator',{value:{userAgent:'iPhone',standalone:true},configurable:true});globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 globalThis.document={getElementById:get,querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible'};globalThis.location={origin:'https://demo.example.test',search:'',pathname:'/'};
 globalThis.window={matchMedia:()=>({matches:true}),scrollTo(){},addEventListener(){}};globalThis.fetch=async()=>{calls++;throw Error('no network expected')};
 await import('../docs/app.js');assert.equal(get('connection').textContent,'Demo pública');assert.match(get('total').textContent,/388/);assert.match(get('kwh').textContent,/1540|1[.\s]540/);assert.equal(get('permanentPanel').hidden,true);assert.equal(get('temporaryPanel').hidden,true);assert.equal(get('sync').hidden,true);assert.equal(calls,0);get('leaveDemo').onclick();assert.equal(get('importPdf').disabled,false);assert.equal(calls,0);
});
