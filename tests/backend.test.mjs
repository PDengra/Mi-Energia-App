import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {gmailHandler,seal,unseal} from '../backend/gmail.mjs';
const personalClientId='123456789-testonly.apps.googleusercontent.com';
const origin='https://energy.example.test';
const redirectUri=origin+'/oauth/gmail/callback';
const key=Buffer.alloc(32,23).toString('base64url');
const scope='https://www.googleapis.com/auth/gmail.readonly';
const cred={clientId:personalClientId,clientSecret:'GOCSPX-test-only-secret-12345'};
const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../backend/schema.sql',import.meta.url),'utf8'));
const env={APP_ORIGIN:origin,OWNER_EMAIL:'owner@example.test',GOOGLE_CLIENT_ID:personalClientId,INVOICE_SENDER:"facturas@demo.test",INVOICE_SUBJECT:"Factura",GMAIL_VAULT_KEY:key,DB:{prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {first:async()=>stmt.get(...args),run:async()=>stmt.run(...args)}}}},batch:async stmts=>{for(const s of stmts)await s.run()}}};
function req(path,{method='GET',body,user='owner',ref=origin}={}){const headers={};if(user){headers['oai-authenticated-user-id']=user;headers['oai-authenticated-user-email']='owner@example.test'}if(method==='POST'){headers.origin=ref;headers['Content-Type']='application/json'}return new Request(origin+path,{method,headers,body:method==='POST'?JSON.stringify(body||{}):undefined})}
const invoke=(request)=>{const u=request.headers.get('oai-authenticated-user-id');return gmailHandler(request,env,u?{id:u,email:'owner@example.test'}:null)};
const post=(path,body,user,ref)=>invoke(req('/api/gmail/'+path,{method:'POST',body,user,ref}));

test('rejects spoofed identity headers without verified identity',async()=>{const result=await gmailHandler(req('/api/gmail/status'),env);assert.equal(result.status,401);});
test('vault encryption binds ciphertext to owner and secret purpose',async()=>{
 const s=await seal(env,'owner','client','test secret');assert.notEqual(s,'test secret');assert.equal(await unseal(env,'owner','client',s),'test secret');await assert.rejects(()=>unseal(env,'other','client',s));await assert.rejects(()=>unseal(env,'owner','refresh',s));
});
test('end-to-end permanent OAuth state, token rotation, privacy, and disconnection',async()=>{
 const previousFetch=globalThis.fetch;let refreshCount=0,revoked=false,invalid=false;globalThis.fetch=async (url,opts)=>{
 if(url==='https://oauth2.googleapis.com/token'){
  const p=new URLSearchParams(opts.body);assert.equal(p.get('client_secret'),cred.clientSecret);
  if(p.get('grant_type')==='authorization_code'){assert.equal(p.get('redirect_uri'),redirectUri);assert.equal(p.get('code'),'test-code');assert.ok(p.get('code_verifier'));return Response.json({access_token:'initial-token',refresh_token:'refresh-secret',scope,expires_in:3600})}
  assert.equal(p.get('grant_type'),'refresh_token');assert.equal(p.get('refresh_token'),'refresh-secret');refreshCount++;return invalid?Response.json({error:'invalid_grant'},{status:400}):Response.json({access_token:'renewed-token',expires_in:3600,scope});
 }
 if(url==='https://gmail.googleapis.com/gmail/v1/users/me/profile'){assert.equal(opts.headers.Authorization,'Bearer initial-token');return Response.json({emailAddress:'owner@example.test'})}
 if(String(url).startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?')){assert.equal(opts.headers.Authorization,'Bearer renewed-token');return Response.json({messages:[]})}
 if(url==='https://oauth2.googleapis.com/revoke'){assert.equal(new URLSearchParams(opts.body).get('token'),'refresh-secret');revoked=true;return new Response('ok')}
 throw Error('unexpected network request');};
 try{
 assert.equal((await invoke(req('/api/gmail/status',{user:null}))).status,401);
 assert.equal((await post('config',cred,'owner','https://foreign.test')).status,403);
 assert.equal((await post('config',cred)).status,200);
 const conf=db.prepare('select * from gmail_config').get();assert.notEqual(conf.client_secret_enc,cred.clientSecret);
 const start=await (await post('start')).json(),url=new URL(start.url);assert.equal(url.origin,'https://accounts.google.com');assert.equal(url.searchParams.get('access_type'),'offline');assert.equal(url.searchParams.get('scope'),scope);assert.equal(url.searchParams.get('redirect_uri'),redirectUri);assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.has('client_secret'),false);
 const callback='/oauth/gmail/callback?code=test-code&state='+url.searchParams.get('state');
 assert.match((await invoke(req(callback,{user:'other'}))).headers.get('location'),/invalid_state/);
 assert.match((await invoke(req(callback))).headers.get('location'),/connected/);
 assert.match((await invoke(req(callback))).headers.get('location'),/invalid_state/);
 const item=db.prepare('select * from gmail_config').get();assert.notEqual(item.refresh_enc,'refresh-secret');assert.equal(await unseal(env,'owner','refresh',item.refresh_enc),'refresh-secret');
 const status=await (await invoke(req('/api/gmail/status'))).json();assert.deepEqual(status,{configured:true,connected:true,email:'owner@example.test'});
 assert.equal((await post('list',{},'other')).status,409);
 assert.equal((await post('token',{})).status,410);
 const t=await post('list',{});assert.match(t.headers.get('cache-control'),/no-store/);assert.deepEqual(await t.json(),{messages:[],nextPageToken:''});
 assert.equal(refreshCount,1);assert.equal((await post('config',cred)).status,409);
 assert.deepEqual(await (await post('disconnect',{})).json(),{configured:false,connected:false,revoked:true});assert.equal(revoked,true);assert.equal(db.prepare('select count(*) n from gmail_config').get().n,0);
 // Reconnect and verify revoked/expired Google consent is surfaced instead of silently retrying forever.
 await post('config',cred);const second=new URL((await (await post('start',{})).json()).url);await invoke(req('/oauth/gmail/callback?code=test-code&state='+second.searchParams.get('state')));invalid=true;const denied=await post('list',{});assert.equal(denied.status,409);assert.equal((await denied.json()).reconnect,true);assert.equal(db.prepare('select refresh_enc from gmail_config').get().refresh_enc,null);
 }finally{globalThis.fetch=previousFetch}
});
