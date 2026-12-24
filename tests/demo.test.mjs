import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
test('public demo opens with fictional totals, has no Gmail network request and hides credentials',async()=>{
 const html=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');const els=new Map([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,{id,value:'',hidden:false,checked:false,textContent:'',classList:{toggle(){}}}]));
 const get=id=>{assert.ok(els.has(id),id);return els.get(id)};const storage=new Map();let calls=0;const tabs=['total','kwh'].map(chart=>({dataset:{chart},classList:{toggle(){}}}));
 Object.defineProperty(globalThis,'navigator',{value:{userAgent:'iPhone',standalone:true},configurable:true});globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 globalThis.document={getElementById:get,querySelectorAll:sel=>sel==='.chartTab'?tabs:[],addEventListener(){},visibilityState:'visible'};globalThis.location={origin:'https://demo.example.test',search:'',pathname:'/'};
 globalThis.window={matchMedia:()=>({matches:true}),scrollTo(){},addEventListener(){}};globalThis.fetch=async()=>{calls++;throw Error('no network expected')};
 await import('../docs/app.js');assert.equal(get('connection').textContent,'Demo pública');assert.match(get('total').textContent,/476/);assert.match(get('kwh').textContent,/1890|1[.\s]890/);assert.equal(els.has('permanentPanel'),false);assert.equal(els.has('sync'),false);assert.match(get('chart').innerHTML,/period-days/);assert.match(get('chart').innerHTML,/period-months/);assert.match(get('forecastKwh').textContent,/kWh/);tabs[1].onclick();assert.match(get('chart').innerHTML,/kWh/);assert.equal(calls,0);get('leaveDemo').onclick();assert.equal(get('importPdf').disabled,false);assert.equal(calls,0);
 const bytes=readFileSync(new URL('../docs/examples/factura-demo.pdf',import.meta.url));
 get('importSupplier').value='Comercializadora ficticia';get('pdfInput').files=[{name:'factura-demo.pdf',arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}];
 await get('pdfInput').onchange();assert.match(get('total').textContent,/66,31/);assert.match(get('kwh').textContent,/240,5 kWh/);assert.match(get('billList').innerHTML,/Comercializadora ficticia/);assert.equal(calls,0);
});
