// Mi Energía: private authorization vault and constrained read-only Gmail proxy.
// PDFs transit the server without persistence; browser parses them locally.
export function appOrigin(env){const u=new URL(env.APP_ORIGIN);if(u.protocol!=='https:'||u.origin!==env.APP_ORIGIN)throw Error('Invalid APP_ORIGIN');return u.origin}
const redirectUri=env=>appOrigin(env)+'/oauth/gmail/callback';
function invoiceFilter(env){const sender=String(env.INVOICE_SENDER||'').trim().toLowerCase(),subject=String(env.INVOICE_SUBJECT||'Factura').trim();
 if(!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(sender)||!subject||subject.length>80||/[\"\\\r\n]/.test(subject))throw Error('Invalid invoice filter');return {sender,subject};}
export function trustedOwner(identity,env){return !!(identity?.id&&identity?.email&&env.OWNER_EMAIL&&identity.email.toLowerCase()===env.OWNER_EMAIL.toLowerCase())}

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
 // Atomic one-time state consumption, connected to a trusted Sites user ID.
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
 const path=new URL(req.url).pathname,user=identity?.id,email=identity?.email;
 if(!trustedOwner(identity,env))return json({error:'Inicia sesión en Mi Energía.'},401);
 if(!env.DB||!env.GMAIL_VAULT_KEY||!env.APP_ORIGIN||!env.GOOGLE_CLIENT_ID)return json({error:'La conexión permanente aún no está disponible.'},503);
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
  if(clientId!==env.GOOGLE_CLIENT_ID||typeof clientSecret!=='string'||!/^[-A-Za-z0-9_]{12,200}$/.test(clientSecret))return json({error:'Credenciales de aplicación web no válidas.'},400);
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
 if(path==='/api/gmail/token')return json({error:'Los tokens de Google no se entregan al navegador.'},410);
 if(['/api/gmail/list','/api/gmail/message','/api/gmail/attachment'].includes(path)){
  if(!c?.refresh_enc)return json({error:'Conecta Gmail una vez desde Ajustes.',reconnect:true},409);
  const raw=await req.text();if(raw.length>4096)return json({error:'Petición demasiado grande.'},400);const input=JSON.parse(raw);
  return await invoiceProxy(path,input,env,user,c);
 }
 if(path==='/api/gmail/disconnect'){
  let revoked=true;
  if(c?.refresh_enc){try{const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:await unseal(env,user,'refresh',c.refresh_enc)}),redirect:'error'});revoked=r.ok}catch{revoked=false}}
  await env.DB.batch([env.DB.prepare('DELETE FROM gmail_oauth_state WHERE user_id=?').bind(user),env.DB.prepare('DELETE FROM gmail_config WHERE user_id=?').bind(user),env.DB.prepare('DELETE FROM gmail_access_cache WHERE user_id=?').bind(user)]);
  return json({configured:false,connected:false,revoked});
 }
 return json({error:'Ruta no encontrada.'},404);
 }catch{return json({error:'No se pudo completar la conexión. Comprueba los ajustes e inténtalo de nuevo.'},503)}
}

class ProxyFailure extends Error{constructor(message,status,reconnect=false){super(message);this.status=status;this.reconnect=reconnect}}
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,2048}$/.test(s);
const validAfter=s=>!s||typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(new Date(s+'T00:00:00Z').getTime())&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const matchesSender=(from,expected)=>{const s=String(from||'').trim(),addr=s.match(/<([^<>]+)>\s*$/)?.[1]||s;return addr.trim().toLowerCase()===expected};
const parts=p=>[p,...(Array.isArray(p?.parts)?p.parts:[]).flatMap(parts)].filter(Boolean);
const pdfParts=p=>parts(p).filter(x=>x.mimeType==='application/pdf'&&/\.pdf$/i.test(x.filename||''));
const safeHeader=(message,name)=>String(message.payload?.headers?.find(h=>String(h.name).toLowerCase()===name)?.value||'');
const allowedMessage=(m,filter)=>matchesSender(safeHeader(m,'from'),filter.sender)&&safeHeader(m,'subject').toLowerCase().includes(filter.subject.toLowerCase())&&!(m.labelIds||[]).some(l=>l==='TRASH'||l==='SPAM');
async function serverToken(env,user,c){
 const saved=await env.DB.prepare('SELECT * FROM gmail_access_cache WHERE user_id=? AND refresh_enc=? AND expires_at>?').bind(user,c.refresh_enc,Date.now()+30000).first();
 if(saved)return unseal(env,user,'access',saved.access_enc);
 const result=await exchange({client_id:c.client_id,client_secret:await unseal(env,user,'client',c.client_secret_enc),refresh_token:await unseal(env,user,'refresh',c.refresh_enc),grant_type:'refresh_token'});
 const d=result.data;
 if(!result.ok||!hasReadAccess(d)){
  if(d.error==='invalid_grant'){await env.DB.batch([env.DB.prepare('UPDATE gmail_config SET refresh_enc=NULL,gmail_email=NULL WHERE user_id=? AND refresh_enc=?').bind(user,c.refresh_enc),env.DB.prepare('DELETE FROM gmail_access_cache WHERE user_id=?').bind(user)]);throw new ProxyFailure('Google revocó el permiso. Vuelve a conectar Gmail desde Ajustes.',409,true)}
  throw new ProxyFailure('No se pudo renovar Google. Reintenta más tarde.',502);
 }
 let refresh=c.refresh_enc;
 if(d.refresh_token){refresh=await seal(env,user,'refresh',d.refresh_token);await env.DB.prepare('UPDATE gmail_config SET refresh_enc=? WHERE user_id=? AND refresh_enc=?').bind(refresh,user,c.refresh_enc).run()}
 // Do not write a cache for a disconnected or changed credential.
 const current=await readConfig(env.DB,user);if(current?.refresh_enc!==refresh)throw new ProxyFailure('La configuración de Gmail cambió.',409,true);
 await env.DB.prepare('INSERT INTO gmail_access_cache(user_id,refresh_enc,access_enc,expires_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET refresh_enc=excluded.refresh_enc,access_enc=excluded.access_enc,expires_at=excluded.expires_at').bind(user,refresh,await seal(env,user,'access',d.access_token),Date.now()+Math.min(Number(d.expires_in)||3600,3600)*1000).run();
 return d.access_token;
}
async function googleGet(env,user,token,path,params={}){
 const url=new URL('https://gmail.googleapis.com/gmail/v1/users/me/'+path);
 for(const [k,v] of Object.entries(params))if(v!==undefined&&v!=='')url.searchParams.set(k,String(v));
 const r=await fetch(url.href,{headers:{Authorization:'Bearer '+token},redirect:'error',cache:'no-store'});
 if(r.status===401){await env.DB.prepare('DELETE FROM gmail_access_cache WHERE user_id=?').bind(user).run();throw new ProxyFailure('El acceso temporal caducó. Vuelve a sincronizar.',502)}
 if(!r.ok)throw new ProxyFailure('Google no pudo consultar la factura.',r.status===404?404:502);
 return r.json();
}
async function invoiceProxy(path,input,env,user,c){
 try{
 const filter=invoiceFilter(env);
 if(!input||typeof input!=='object'||Array.isArray(input))return json({error:'Petición no válida.'},400);
 if(path==='/api/gmail/list'){
  if(!validAfter(input.after)||input.pageToken&&(!validId(input.pageToken)||input.pageToken.length>250))return json({error:'Filtro no válido.'},400);
  const token=await serverToken(env,user,c),maxResults=Math.min(100,Math.max(1,Number.isInteger(input.maxResults)?input.maxResults:100));
  const q='from:('+filter.sender+') subject:"'+filter.subject+'" '+(input.after?'after:'+input.after.replace(/-/g,'/')+' ':'')+'has:attachment filename:pdf -in:trash -in:spam';
  const d=await googleGet(env,user,token,'messages',{q,maxResults,pageToken:input.pageToken||''});
  return json({messages:(d.messages||[]).filter(m=>validId(m.id)).map(m=>({id:m.id})),nextPageToken:typeof d.nextPageToken==='string'?d.nextPageToken:''});
 }
 if(!validId(input.id))return json({error:'Factura no válida.'},400);
 const token=await serverToken(env,user,c),d=await googleGet(env,user,token,'messages/'+encodeURIComponent(input.id),{format:'full'});
 if(!allowedMessage(d,filter))return json({error:'Factura no disponible.'},404);
 const allowed=pdfParts(d.payload);
 if(!allowed.length)return json({error:'No se localizó un PDF de factura.'},404);
 if(path==='/api/gmail/message'){
  // Return only sender/subject, timestamp, and matching PDF parts. Never return message body or unrelated attachments.
  const selected=allowed.map(p=>({partId:p.partId,mimeType:'application/pdf',filename:String(p.filename).slice(0,250),body:{size:Number(p.body?.size)||0,attachmentId:p.body?.attachmentId||'',...(p.body?.data&&Number(p.body?.size)<=20*1024*1024&&p.body.data.length<29*1024*1024?{data:p.body.data}:{})}}));
  return json({internalDate:d.internalDate,payload:{headers:[{name:'From',value:filter.sender},{name:'Subject',value:filter.subject}],parts:selected}});
 }
 if(!validId(input.attachmentId))return json({error:'Adjunto no válido.'},400);
 const p=allowed.find(a=>a.body?.attachmentId===input.attachmentId);
 if(!p||Number(p.body?.size)>20*1024*1024)return json({error:'Adjunto no disponible o demasiado grande.'},404);
 const data=await googleGet(env,user,token,'messages/'+encodeURIComponent(input.id)+'/attachments/'+encodeURIComponent(input.attachmentId));
 if(typeof data.data!=='string'||data.data.length>29*1024*1024||Number(data.size)>20*1024*1024)return json({error:'Adjunto inválido o demasiado grande.'},400);
 return json({data:data.data,size:Number(data.size)||0});
 }catch(err){return err instanceof ProxyFailure?json({error:err.message,...(err.reconnect?{reconnect:true}:{})},err.status):json({error:'No se pudo consultar la factura.'},503)}
}
