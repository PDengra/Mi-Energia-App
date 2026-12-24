import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('cold iPhone unlock migrates history, keeps Google tokens server-side and automatically checks invoices',async()=>{
 const html=readFileSync(new URL('../dist-private/index.html',import.meta.url),'utf8');
 function element(id){return {id,value:'',hidden:false,checked:false,textContent:'',children:[],classList:{toggle(){}},replaceChildren(){this.children=[]},append(x){this.children.push(x)}}}
 const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,element(id)]));
 const tabs=['total','kwh'].map(chart=>({...element(chart),dataset:{chart}}));
 const get=id=>{assert.ok(elements.has(id),id);return elements.get(id)};
 const sample={id:'old',date:'2026-11-15',periodStart:'2026-10-14',periodEnd:'2026-11-15',supplier:'Comercializadora Demo',total:50,kwh:100,status:'confirmed',warnings:[]};
 const storage=new Map([['mi-energia-v1-records',JSON.stringify([sample])]]),session=new Map(),calls=[];let unlocked=false,connected=true,configured=true,reloaded=false,submitted=null;
 const listeners={};const local=m=>({getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)});
 Object.defineProperty(globalThis,'navigator',{value:{userAgent:'iPhone',standalone:true,clipboard:{writeText:async()=>{}}},configurable:true});
 globalThis.localStorage=local(storage);globalThis.sessionStorage=local(session);
 globalThis.document={getElementById:get,querySelectorAll:selector=>selector==='.chartTab'?tabs:[],addEventListener(type,fn){(listeners[type]??=[]).push(fn)},dispatchEvent(ev){for(const fn of listeners[ev.type]||[])fn(ev)},createElement:()=>element(''),visibilityState:'visible'};
 globalThis.location={origin:'https://energia.example.test',pathname:'/',search:'',reload(){reloaded=true}};
 globalThis.window={addEventListener(){},scrollTo(){}};globalThis.confirm=()=>true;
 const normalTimeout=setTimeout,normalInterval=setInterval;globalThis.setTimeout=(fn,ms,...a)=>{const t=normalTimeout(fn,ms,...a);if(ms>10000)t.unref();return t};globalThis.setInterval=(...a)=>normalInterval(...a).unref();
 const expiry=()=>({idleUntil:Date.now()+900000,expiresAt:Date.now()+28800000});
 globalThis.fetch=async(url,opts={})=>{
  calls.push(String(url));const body=opts.body?JSON.parse(opts.body):null;
  if(url==='/api/security/status')return Response.json({configured:true,unlocked,...expiry()});
  if(url==='/api/security/unlock'){assert.equal(body.code,'123456');unlocked=true;return Response.json({unlocked:true,...expiry()})}
  if(url==='/api/security/session'){assert.equal(unlocked,true);return Response.json({key:Buffer.alloc(32,99).toString('base64url'),...expiry()})}
  if(url==='/api/security/events')return Response.json({events:[]});
  if(url==='/api/security/lock'){unlocked=false;return Response.json({unlocked:false})}
  if(url==='/api/gmail/status')return Response.json({configured,connected,email:'test@example.test'});
  if(url==='/api/gmail/list'){assert.equal(unlocked,true);assert.ok(body.after);assert.equal(opts.credentials,'same-origin');assert.ok(!opts.headers.Authorization);return Response.json({messages:[]})}
  if(url==='/api/gmail/disconnect'){connected=false;configured=false;return Response.json({configured:false,connected:false,revoked:true})}
  if(url==='/api/gmail/config'){submitted=body;configured=true;assert.equal(opts.credentials,'same-origin');return Response.json({configured:true,connected:false})}
  throw Error('unexpected network '+url)
 };
 try{
  await import('../dist-private/security-v14.js');await new Promise(r=>normalTimeout(r,15));
  assert.equal(get('app').hidden,true);assert.equal(get('unlockForm').hidden,false);assert.equal(calls.some(u=>u.startsWith('/api/gmail/')),false);
  get('unlockCode').value='123456';await get('unlockForm').onsubmit({preventDefault(){}});
  for(let i=0;i<60&&!storage.has('mi-energia-last-success');i++)await new Promise(r=>normalTimeout(r,10));
  assert.equal(get('app').hidden,false,get('securityStatus').textContent);assert.match(get('total').textContent,/50,00\s€/);
  assert.match(get('chart').innerHTML,/period-days"><span>14<\/span><i aria-hidden="true">–<\/i><span>15<\/span><\/span><span class="period-months"><span>oct<\/span><span>nov/);assert.match(get('chart').innerHTML,/50€/);
  tabs[1].onclick();assert.match(get('chart').innerHTML,/100 kWh/);assert.match(get('chart').innerHTML,/period-days"><span>14<\/span><i aria-hidden="true">–<\/i><span>15<\/span><\/span><span class="period-months"><span>oct<\/span><span>nov/);
  assert.ok(storage.has('mi-energia-v2-records-encrypted'));assert.ok(!storage.has('mi-energia-v1-records'));assert.ok(!JSON.stringify([...storage]).includes('"old"'));
  assert.ok(storage.has('mi-energia-last-success'),get('syncStatus').textContent);assert.ok(calls.includes('/api/gmail/list'));assert.ok(!calls.includes('/api/gmail/token'));assert.ok(!calls.some(u=>u.startsWith('https://gmail.googleapis.com')));
  await get('permanentDisconnect').onclick();const secret='GOCSPX-test-only-manual-secret';get('permanentSecret').value=secret;await get('permanentSaveSecret').onclick();
  assert.equal(submitted.clientSecret,secret);assert.equal(get('permanentSecret').value,'');assert.ok(!JSON.stringify([...storage]).includes(secret));
  get('quickLock').onclick();await new Promise(r=>normalTimeout(r,15));assert.equal(get('app').hidden,true);assert.equal(reloaded,true);assert.ok(calls.includes('/api/security/lock'));
 }finally{globalThis.setTimeout=normalTimeout;globalThis.setInterval=normalInterval}
});
