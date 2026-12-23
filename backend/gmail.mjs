// Mi Energía: a private, single-owner authorization vault. No messages or PDFs
// are retrieved by this Worker; the browser continues to read/parse invoices.
// A private deployment must supply a trusted identity from its authenticated gateway.
function appOrigin(env){const u=new URL(env.APP_ORIGIN);if(u.protocol!=='https:'||u.origin!==env.APP_ORIGIN)throw Error('Invalid APP_ORIGIN');return u.origin;}
const redirectUri=env=>appOrigin(env)+'/oauth/gmail/callback';
const SCOPE='https://www.googleapis.com/auth/gmail.readonly';
const TOKEN_URL='https://oauth2.googleapis.com/token';
const UTF8=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const rnd=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
async function hash(s){return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',UTF8.encode(s))))}
const headers={'Cache-Control':'no-store, private','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json=(body,status=200)=>Response.json(body,{status,headers});
const back=(env,status)=>new Response(null,{status:303,headers:{...headers,Location:appOrigin(env)+'/?gmail='+status}});
async function aes(env){const bytes=unb64(env.GMAIL_VAULT_KEY||'');if(bytes.length!==32)throw Error('vault unavailable');return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])}
export async function seal(env,user,kind,value){const iv=crypto.getRandomValues(new Uint8Array(12));const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:UTF8.encode(user+'|'+kind)},await aes(env),UTF8.encode(value));return b64url(iv)+'.'+b64url(new Uint8Array(cipher))}
export async function unseal(env,user,kind,value){const [iv,cipher]=value.split('.');const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:UTF8.encode(user+'|'+kind)},await aes(env),unb64(cipher));return new TextDecoder().decode(data)}
const readConfig=(db,user)=>db.prepare('SELECT * FROM gmail_config WHERE user_id = ?').bind(user).first();
async function exchange(params){const r=await fetch(TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),redirect:'error'});let d;try{d=await r.json()}catch{d={}}return {ok:r.ok,data:d}}
const granted=d=>typeof d.scope==='string'&&d.scope.split(/\s+/).includes(SCOPE);
const hasReadAccess=d=>typeof d.access_token==='string'&&!!d.access_token&&(!d.scope||granted(d));
async function callback(req,env,user,email){
 const q=new URL(req.url).searchParams,state=q.get('state'),code=q.get('code');if(!state||!/^[A-Za-z0-9_-]{43}$/.test(state))return back(env,'invalid_state');
 const h=await hash(state);
 // Atomic one-time state consumption, connected to a trusted authenticated user ID.
 const row=await env.DB.prepare('DELETE FROM gmail_oauth_state WHERE state_hash=? AND user_id=? AND expires_at>? RETURNING verifier_enc').bind(h,user,Date.now()).first();
 if(!row)return back(env,'invalid_state');if(q.has('error')||!code)return back(env,'denied');
 const c=await readConfig(env.DB,user);if(!c)return back(env,'not_configured');
 const result=await exchange({client_id:c.client_id,client_secret:await unseal(env,user,'client',c.client_secret_enc),code,code_verifier:await unseal(env,user,'verifier',row.verifier_enc),redirect_uri:redirectUri(env),grant_type:'authorization_code'});
 const d=result.data;if(!result.ok||!hasReadAccess(d)||!granted(d)||!d.refresh_token)return back(env,'no_refresh');
 const profile=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+d.access_token},redirect:'error'});
 if(!profile.ok)return back(env,'gmail_api'); const p=await profile.json();
 if(!p.emailAddress||!email||p.emailAddress.toLowerCase()!==email.toLowerCase())return back(env,'account_mismatch');
 await env.DB.prepare('UPDATE gmail_config SET refresh_enc=?, gmail_email=? WHERE user_id=? AND client_id=? AND client_secret_enc=?').bind(await seal(env,user,'refresh',d.refresh_token),p.emailAddress,user,c.client_id,c.client_secret_enc).run();
 return back(env,'connected');
}
export const handlesGmail=pathname=>pathname==='/oauth/gmail/callback'||pathname.startsWith('/api/gmail/');
export async function gmailHandler(req,env,identity){
 // Never derive identity from client-controlled headers. The adapter verifies login first.
 const path=new URL(req.url).pathname,user=identity?.id,email=identity?.email;
 if(!user||!email||email.toLowerCase()!==String(env.OWNER_EMAIL||'').toLowerCase())return json({error:'Inicia sesión en Mi Energía.'},401);
 if(!env.DB||!env.GMAIL_VAULT_KEY||!env.APP_ORIGIN)return json({error:'La conexión permanente aún no está disponible.'},503);
 if(path==='/oauth/gmail/callback'){
  if(req.method!=='GET')return json({error:'Método no permitido.'},405);
  try{return await callback(req,env,user,email)}catch{return back(env,'error')}
 }
 if(path==='/api/gmail/status'&&req.method==='GET'){
  try{const c=await readConfig(env.DB,user);return json({configured:!!c,connected:!!c?.refresh_enc,email:c?.gmail_email||''})}catch{return json({error:'No se pudo consultar la conexión.'},503)}
 }
 if(req.method!=='POST')return json({error:'Método no permitido.'},405);
 if(req.headers.get('origin')!==appOrigin(env)||!req.headers.get('content-type')?.startsWith('application/json'))return json({error:'Petición no autorizada.'},403);
 try{
 const c=await readConfig(env.DB,user);
 if(path==='/api/gmail/config'){
  if(c?.refresh_enc)return json({error:'Desconecta primero la autorización actual.'},409);
  const raw=await req.text();if(raw.length>8192)return json({error:'Archivo demasiado grande.'},400);
  const {clientId,clientSecret}=JSON.parse(raw);
  if(clientId!==env.GOOGLE_CLIENT_ID)return json({error:'Cliente OAuth no autorizado.'},400);
  if(typeof clientId!=='string'||!/^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)||typeof clientSecret!=='string'||!/^[-A-Za-z0-9_]{12,200}$/.test(clientSecret))return json({error:'Credenciales de aplicación web no válidas.'},400);
  const encrypted=await seal(env,user,'client',clientSecret);
  await env.DB.batch([env.DB.prepare('DELETE FROM gmail_oauth_state WHERE user_id=?').bind(user),env.DB.prepare('INSERT INTO gmail_config(user_id,client_id,client_secret_enc) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET client_id=excluded.client_id,client_secret_enc=excluded.client_secret_enc,refresh_enc=NULL,gmail_email=NULL').bind(user,clientId,encrypted)]);
  return json({configured:true,connected:false});
 }
 if(path==='/api/gmail/start'){
  if(!c)return json({error:'Guarda primero las credenciales de Google.'},409);
  const state=rnd(),verifier=rnd();await env.DB.batch([env.DB.prepare('DELETE FROM gmail_oauth_state WHERE user_id=?').bind(user),env.DB.prepare('INSERT INTO gmail_oauth_state(state_hash,user_id,verifier_enc,expires_at) VALUES(?,?,?,?)').bind(await hash(state),user,await seal(env,user,'verifier',verifier),Date.now()+10*60*1000)]);
  const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');for(const [k,v] of Object.entries({client_id:c.client_id,redirect_uri:redirectUri(env),response_type:'code',scope:SCOPE,access_type:'offline',prompt:'consent',include_granted_scopes:'false',state,code_challenge:await hash(verifier),code_challenge_method:'S256',login_hint:email}))auth.searchParams.set(k,v);
  return json({url:auth.href});
 }
 if(path==='/api/gmail/token'){
  if(!c?.refresh_enc)return json({error:'Conecta Gmail una vez desde Ajustes.',reconnect:true},409);
  const result=await exchange({client_id:c.client_id,client_secret:await unseal(env,user,'client',c.client_secret_enc),refresh_token:await unseal(env,user,'refresh',c.refresh_enc),grant_type:'refresh_token'});
  const d=result.data;
  if(!result.ok||!hasReadAccess(d)){
   if(d.error==='invalid_grant'){await env.DB.prepare('UPDATE gmail_config SET refresh_enc=NULL,gmail_email=NULL WHERE user_id=? AND refresh_enc=?').bind(user,c.refresh_enc).run();return json({error:'Google revocó el permiso. Vuelve a conectar Gmail desde Ajustes.',reconnect:true},409)}
   return json({error:'No se pudo renovar Google. Reintenta más tarde.'},502);
  }
  if(d.refresh_token)await env.DB.prepare('UPDATE gmail_config SET refresh_enc=? WHERE user_id=? AND refresh_enc=?').bind(await seal(env,user,'refresh',d.refresh_token),user,c.refresh_enc).run();
  return json({access_token:d.access_token,expires_in:Math.min(Number(d.expires_in)||3600,3600),email:c.gmail_email});
 }
 if(path==='/api/gmail/disconnect'){
  let revoked=true;
  if(c?.refresh_enc){try{const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:await unseal(env,user,'refresh',c.refresh_enc)}),redirect:'error'});revoked=r.ok}catch{revoked=false}}
  await env.DB.batch([env.DB.prepare('DELETE FROM gmail_oauth_state WHERE user_id=?').bind(user),env.DB.prepare('DELETE FROM gmail_config WHERE user_id=?').bind(user)]);
  return json({configured:false,connected:false,revoked});
 }
 return json({error:'Ruta no encontrada.'},404);
 }catch{return json({error:'No se pudo completar la conexión. Comprueba los ajustes e inténtalo de nuevo.'},503)}
}
