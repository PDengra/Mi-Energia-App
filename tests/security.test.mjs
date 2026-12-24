import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {securedApi,totp} from '../backend/security.mjs';
import {seal,unseal} from '../backend/gmail.mjs';
import {initializeVault,clearVault,saveEncryptedRecords,loadEncryptedRecords,decryptRecords} from '../private-client/local-vault-v12.js';
const origin='https://energia.example.test';const key=Buffer.alloc(32,23).toString('base64url');
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../backend/schema.sql',import.meta.url),'utf8'));
 const env={APP_ORIGIN:origin,OWNER_EMAIL:'owner@example.test',GOOGLE_CLIENT_ID:'example.apps.googleusercontent.com',INVOICE_SENDER:'facturas@demo.test',INVOICE_SUBJECT:'Factura',GMAIL_VAULT_KEY:key,DB:{prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>stmt.run(...args)}}}},batch:async stmts=>{for(const s of stmts)await s.run()}}};
 const req=(path,body,user='owner',cookie='',ref=origin)=>{const headers={};if(user){headers['oai-authenticated-user-id']=user;headers['oai-authenticated-user-email']='owner@example.test'}if(cookie)headers.Cookie=cookie;if(body!==undefined){headers.origin=ref;headers['Content-Type']='application/json'}return new Request(origin+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)})};
 const api=(endpoint,body,user,cookie,ref)=>securedApi(req('/api/security/'+endpoint,body,user,cookie,ref),env,user===null?null:{id:user||'owner',email:'owner@example.test'});
 const gmail=(endpoint,body,user,cookie,ref)=>securedApi(req('/api/gmail/'+endpoint,body,user,cookie,ref),env,user===null?null:{id:user||'owner',email:'owner@example.test'});
 return {db,env,api,gmail};
}
const cookie=r=>r.headers.get('set-cookie').split(';')[0];
async function enroll(f){const s=await (await f.api('setup',{})).json(),code=await totp(s.secret,Math.floor(Date.now()/30000)),r=await f.api('activate',{code});assert.equal(r.status,200);return {s,code,cookie:cookie(r),response:r}}
test('RFC TOTP known vector, manual setup, private boundary, replay and lock',async()=>{
 assert.equal(await totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',1),'287082');
 const f=fixture();assert.equal((await f.api('status',undefined,null)).status,401);assert.equal((await securedApi(new Request(origin+'/api/security/status',{headers:{'oai-authenticated-user-id':'owner','oai-authenticated-user-email':'owner@example.test'}}),f.env,null)).status,401);assert.equal((await f.api('setup',{},'owner','','https://evil.test')).status,403);
 assert.equal((await f.gmail('status')).status,423);assert.equal((await f.gmail('token',{})).status,410);
 const {s,code,cookie:c,response}=await enroll(f);assert.match(response.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Lax/);
 const stored=f.db.prepare('select * from app_security').get();assert.notEqual(stored.totp_enc,s.secret);assert.notEqual(stored.recovery_hash,s.recovery);
 const se=await (await f.api('session',undefined,'owner',c)).json();assert.equal(Buffer.from(se.key,'base64url').length,32);assert.equal((await f.api('session',undefined,'other',c)).status,423);
 assert.equal((await f.api('unlock',{code})).status,401);assert.equal((await f.api('lock',{},'owner',c)).status,200);assert.equal((await f.api('session',undefined,'owner',c)).status,423);
 const recovered=await f.api('unlock',{code:s.recovery});assert.equal(recovered.status,200);assert.equal((await f.api('unlock',{code:s.recovery})).status,401);
 const k2=await (await f.api('session',undefined,'owner',cookie(recovered))).json();assert.equal(k2.key,se.key);
});
test('five attempts limited atomically and expired sessions cannot read Gmail',async()=>{
 const f=fixture(),{cookie:c}=await enroll(f);
 for(let i=0;i<5;i++)assert.equal((await f.api('unlock',{code:'wrong'})).status,401);
 assert.equal((await f.api('unlock',{code:'wrong'})).status,429);
 f.db.prepare('update app_sessions set idle_until=0').run();
 assert.equal((await f.api('session',undefined,'owner',c)).status,423);assert.equal((await f.gmail('list',{},'owner',c)).status,423);
 assert.equal(f.db.prepare("select count(*) n from app_security_events where event='failed'").get().n,5)
});
test('rotation preserves the data key, invalidates other sessions and recovery key',async()=>{
 const f=fixture(),{s,cookie:c}=await enroll(f);
 const key1=(await (await f.api('session',undefined,'owner',c)).json()).key;
 const pending=await (await f.api('setup',{},'owner',c)).json(),code=await totp(pending.secret,Math.floor(Date.now()/30000));
 const changed=await f.api('activate',{code},'owner',c);assert.equal(changed.status,200);
 assert.equal((await f.api('session',undefined,'owner',c)).status,423);assert.equal((await f.api('unlock',{code:s.recovery})).status,401);
 const c2=cookie(changed),key2=(await (await f.api('session',undefined,'owner',c2)).json()).key;assert.equal(key1,key2);
 assert.equal((await f.api('lock-all',{},'owner',c2)).status,200);assert.equal((await f.api('session',undefined,'owner',c2)).status,423)
});
test('server filters Gmail queries/attachments and never returns access tokens or unrelated email data',async()=>{
 const f=fixture(),{cookie:c}=await enroll(f);
 f.db.prepare('insert into gmail_config values(?,?,?,?,?)').run('owner','google-client',await seal(f.env,'owner','client','test-client-secret'),await seal(f.env,'owner','refresh','test-refresh'),'owner@example.test');
 const message=(sender,subject='Factura')=>({internalDate:'1000',labelIds:['INBOX'],payload:{headers:[{name:'From',value:sender},{name:'Subject',value:subject},{name:'To',value:'private address'}],parts:[{mimeType:'text/plain',body:{data:'secret-body'}},{mimeType:'application/pdf',filename:'invoice.pdf',partId:'1',body:{attachmentId:'permitted',size:10}},{mimeType:'image/png',filename:'private.png',body:{attachmentId:'forbidden',size:10}}]}});
 let refreshes=0;const calls=[];const previous=globalThis.fetch;
 globalThis.fetch=async (url,opts)=>{
  calls.push(String(url));
  if(url==='https://oauth2.googleapis.com/token'){refreshes++;return Response.json({access_token:'access-never-to-client',scope:'https://www.googleapis.com/auth/gmail.readonly',expires_in:3600})}
  const parsed=new URL(url);assert.equal(opts.headers.Authorization,'Bearer access-never-to-client');
  if(parsed.pathname.endsWith('/messages')){assert.match(parsed.searchParams.get('q'),/^from:\(facturas@demo.test\) subject:"Factura"/);assert.match(parsed.searchParams.get('q'),/has:attachment filename:pdf -in:trash -in:spam/);return Response.json({messages:[{id:'invoice'}]})}
  if(parsed.pathname.endsWith('/messages/invoice'))return Response.json(message('Facturas <facturas@demo.test>'));
  if(parsed.pathname.endsWith('/messages/other'))return Response.json(message('private@example.test'));
  if(parsed.pathname.endsWith('/messages/notbill'))return Response.json(message('facturas@demo.test','Otra cosa'));
  if(parsed.pathname.endsWith('/attachments/permitted'))return Response.json({data:'QUJD',size:3});
  throw Error('unexpected network')};
 try{
  const list=await f.gmail('list',{after:'2026-01-01',q:'from:private@example.test'},'owner',c);assert.equal(list.status,200);assert.doesNotMatch(await list.text(),/access-never-to-client/);
  const m=await f.gmail('message',{id:'invoice'},'owner',c);const text=await m.text();assert.match(text,/invoice.pdf/);assert.doesNotMatch(text,/private address|secret-body|private.png|access-never-to-client/);
  assert.equal((await f.gmail('message',{id:'other'},'owner',c)).status,404);assert.equal((await f.gmail('message',{id:'notbill'},'owner',c)).status,404);
  assert.equal((await f.gmail('attachment',{id:'invoice',attachmentId:'forbidden'},'owner',c)).status,404);
  assert.deepEqual(await (await f.gmail('attachment',{id:'invoice',attachmentId:'permitted'},'owner',c)).json(),{data:'QUJD',size:3});
  assert.equal((await f.gmail('token',{},'owner',c)).status,410);assert.equal(refreshes,1);
  assert.notEqual(f.db.prepare('SELECT access_enc FROM gmail_access_cache').get().access_enc,'access-never-to-client');
 }finally{globalThis.fetch=previous}
});
test('existing local records migrate only after encrypted persistence and cannot decrypt when locked',async()=>{
 const data=[{id:'existing',total:48.2,kwh:80}],storage=new Map([['mi-energia-v1-records',JSON.stringify(data)]]),local={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 await initializeVault(key);assert.deepEqual(await loadEncryptedRecords(local),data);assert.equal(local.getItem('mi-energia-v1-records'),null);
 const ciphertext=local.getItem('mi-energia-v2-records-encrypted');assert.doesNotMatch(ciphertext,/existing|48.2/);
 clearVault();await assert.rejects(()=>loadEncryptedRecords(local));await initializeVault(Buffer.alloc(32,42).toString('base64url'));await assert.rejects(()=>loadEncryptedRecords(local));
 await initializeVault(key);assert.deepEqual(await loadEncryptedRecords(local),data);const old=new Map([['mi-energia-v1-records',JSON.stringify(data)]]),fail={getItem:k=>old.get(k),setItem(){throw Error('quota')},removeItem:k=>old.delete(k)};await assert.rejects(()=>loadEncryptedRecords(fail));assert.ok(old.has('mi-energia-v1-records'));clearVault();
});
