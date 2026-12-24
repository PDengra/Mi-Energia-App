// Additional app-level TOTP gate, independent from Sites authentication.
// Secrets are encrypted; sessions are opaque random cookies, hashed in D1.
import {seal,unseal,gmailHandler,handlesGmail,appOrigin,trustedOwner} from './gmail.mjs';

const enc=new TextEncoder(), IDLE=15*60*1000, ABSOLUTE=8*60*60*1000, WINDOW=15*60*1000, MAX=5;
const cookieName='__Host-mi-energia-session';
const common={'Cache-Control':'no-store, private','Pragma':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...common,...extra}});
const lockError=()=>json({error:'Desbloquea Mi Energía primero.',locked:true},423);
const b64=b=>btoa(String.fromCharCode(...b)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const randomBytes=n=>crypto.getRandomValues(new Uint8Array(n));
const random=()=>b64(randomBytes(32));
const digest=async s=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))));
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes){let bits=0,v=0,out='';for(const byte of bytes){v=(v<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(v>>>(bits-=5))&31]}}if(bits)out+=alphabet[(v<<(5-bits))&31];return out}
function fromBase32(s){let bits=0,v=0,out=[];for(const c of s){const i=alphabet.indexOf(c);if(i<0)throw Error('invalid secret');v=(v<<5)|i;bits+=5;if(bits>=8)out.push((v>>>(bits-=8))&255)}return Uint8Array.from(out)}
export async function totp(secret,step){
 const counter=new Uint8Array(8);new DataView(counter.buffer).setBigUint64(0,BigInt(step),false);
 const key=await crypto.subtle.importKey('raw',fromBase32(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
 const mac=new Uint8Array(await crypto.subtle.sign('HMAC',key,counter)),o=mac[mac.length-1]&15;
 const n=(new DataView(mac.buffer).getUint32(o,false)&0x7fffffff)%1000000;return String(n).padStart(6,'0');
}
function timingEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0}
async function matchStep(secret,code,now=Date.now()){if(!/^\d{6}$/.test(code))return null;const step=Math.floor(now/30000);for(const offset of [0,-1,1])if(timingEqual(await totp(secret,step+offset),code))return step+offset;return null}
const normalizedRecovery=s=>String(s||'').trim().toUpperCase().replace(/[-\s]/g,'');
const recoveryValue=()=>base32(randomBytes(20)).match(/.{1,8}/g).join('-');
const getUser=(identity,env)=>trustedOwner(identity,env)?identity.id:null;
const config=(db,user)=>db.prepare('SELECT * FROM app_security WHERE user_id=?').bind(user).first();
function tokenCookie(req){const match=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-mi-energia-session=([A-Za-z0-9_-]{43})(?:;|$)/);return match?.[1]||''}
const setCookie=token=>cookieName+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800';
const clearCookie=cookieName+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
export async function activeSession(req,env,user=null,now=Date.now()){
 if(!user||!env.DB)return null;const token=tokenCookie(req);if(!token)return null;
 return (await env.DB.prepare('SELECT * FROM app_sessions WHERE session_hash=? AND user_id=? AND idle_until>? AND expires_at>?').bind(await digest(token),user,now,now).first())||null;
}
async function record(env,user,event,now=Date.now()){
 // Store only event type and time. Keep recent entries, not addresses or codes.
 await env.DB.batch([
  env.DB.prepare('INSERT INTO app_security_events(id,user_id,event,at) VALUES(?,?,?,?)').bind(random(),user,event,now),
  env.DB.prepare('DELETE FROM app_security_events WHERE user_id=? AND id NOT IN (SELECT id FROM app_security_events WHERE user_id=? ORDER BY at DESC LIMIT 50)').bind(user,user)
 ]);
}
async function issueSession(env,user,now=Date.now(),extra={}){
 const token=random(),hash=await digest(token);await env.DB.batch([
  env.DB.prepare('DELETE FROM app_sessions WHERE user_id=? AND (idle_until<=? OR expires_at<=?)').bind(user,now,now),
  env.DB.prepare('INSERT INTO app_sessions(session_hash,user_id,idle_until,expires_at) VALUES(?,?,?,?)').bind(hash,user,now+IDLE,now+ABSOLUTE)
 ]);
 return json({unlocked:true,idleUntil:now+IDLE,expiresAt:now+ABSOLUTE,...extra},200,{'Set-Cookie':setCookie(token)});
}
async function reserve(env,user,now){
 // Reserve each attempt atomically before verifying; concurrent guesses count.
 return env.DB.prepare('INSERT INTO app_attempts(user_id,count,window_end) VALUES(?,1,?) ON CONFLICT(user_id) DO UPDATE SET count=CASE WHEN window_end<=? THEN 1 ELSE count+1 END,window_end=CASE WHEN window_end<=? THEN excluded.window_end ELSE window_end END WHERE window_end<=? OR count<? RETURNING count,window_end').bind(user,now+WINDOW,now,now,now,MAX).first();
}
async function readObject(req){const raw=await req.text();if(raw.length>2000)throw Error('oversize');return JSON.parse(raw||'{}')}
export async function securityHandler(req,env,identity){
 const user=getUser(identity,env),path=new URL(req.url).pathname,endpoint=path.slice('/api/security/'.length),now=Date.now();
 if(!user)return json({error:'Inicia sesión con la cuenta propietaria autorizada.'},401);
 if(!env.DB||!env.GMAIL_VAULT_KEY)return json({error:'El servicio de seguridad no está disponible.'},503);
 if(req.method!=='GET'&&(req.method!=='POST'||req.headers.get('Origin')!==appOrigin(env)||!req.headers.get('content-type')?.startsWith('application/json')))return json({error:'Petición no autorizada.'},403);
 try{
 const c=await config(env.DB,user),session=await activeSession(req,env,user,now);
 if(endpoint==='status'&&req.method==='GET'){
  const attempts=await env.DB.prepare('SELECT count,window_end FROM app_attempts WHERE user_id=?').bind(user).first();
  return json({configured:!!c,unlocked:!!session,idleUntil:session?.idle_until||0,expiresAt:session?.expires_at||0,lockedUntil:attempts?.count>=MAX&&attempts.window_end>now?attempts.window_end:0});
 }
 if(endpoint==='session'&&req.method==='GET'){
  if(!c||!session)return lockError();
  return json({key:await unseal(env,user,'local-data-key',c.data_key_enc),idleUntil:session.idle_until,expiresAt:session.expires_at});
 }
 if(endpoint==='events'&&req.method==='GET'){
  if(!session)return lockError();const r=await env.DB.prepare('SELECT event,at FROM app_security_events WHERE user_id=? ORDER BY at DESC LIMIT 12').bind(user).all();return json({events:r.results||[]});
 }
 if(req.method!=='POST')return json({error:'Método no permitido.'},405);
 if(endpoint==='setup'){
  if(c&&!session)return lockError();
  // Initial creation requires the platform owner's signed-in identity. Rotation
  // keeps existing encryption key; only an unlocked user can start it.
  const secret=base32(randomBytes(20)),recovery=recoveryValue(),pendingEnc=await seal(env,user,'pending-totp',secret);
  await env.DB.prepare('INSERT INTO app_security_pending(user_id,totp_enc,recovery_hash,expires_at,session_hash) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET totp_enc=excluded.totp_enc,recovery_hash=excluded.recovery_hash,expires_at=excluded.expires_at,session_hash=excluded.session_hash').bind(user,pendingEnc,await digest(normalizedRecovery(recovery)),now+10*60*1000,session?.session_hash||'').run();
  return json({secret,recovery,expiresAt:now+10*60*1000});
 }
 if(endpoint==='activate'||endpoint==='unlock'){
  const attempt=await reserve(env,user,now);
  if(!attempt){await record(env,user,'blocked',now);return json({error:'Demasiados intentos. Espera 15 minutos antes de volver a probar.'},429,{'Retry-After':'900'})}
  const {code}=await readObject(req),value=String(code||'').trim();
  if(endpoint==='activate'){
   if(c&&!session)return lockError();
   const pending=await env.DB.prepare('SELECT * FROM app_security_pending WHERE user_id=? AND expires_at>? AND session_hash=?').bind(user,now,session?.session_hash||'').first();
   if(!pending)return json({error:'La configuración caducó. Inicia de nuevo.'},409);
   const secret=await unseal(env,user,'pending-totp',pending.totp_enc),step=await matchStep(secret,value,now);
   if(step===null){await record(env,user,'failed',now);return json({error:'Código incorrecto. Comprueba el autenticador.'},401)}
   // Consume pending atomically and preserve the existing data key on rotation.
   const used=await env.DB.prepare('DELETE FROM app_security_pending WHERE user_id=? AND totp_enc=? RETURNING user_id').bind(user,pending.totp_enc).first();
   if(!used)return json({error:'La configuración se ha renovado. Inténtalo de nuevo.'},409);
   const dataKey=c?.data_key_enc||await seal(env,user,'local-data-key',random());
   await env.DB.batch([
    env.DB.prepare('INSERT INTO app_security(user_id,totp_enc,recovery_hash,data_key_enc,last_step) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET totp_enc=excluded.totp_enc,recovery_hash=excluded.recovery_hash,last_step=excluded.last_step').bind(user,await seal(env,user,'totp',secret),pending.recovery_hash,dataKey,step),
    env.DB.prepare('DELETE FROM app_sessions WHERE user_id=?').bind(user),
    env.DB.prepare('DELETE FROM app_attempts WHERE user_id=?').bind(user)
   ]);
   await record(env,user,c?'rotated':'enabled',now);return issueSession(env,user,now);
  }
  if(!c)return json({error:'Configura primero el autenticador.'},409);
  let accepted=false,usedRecovery=false;
  if(/^\d{6}$/.test(value)){
   const step=await matchStep(await unseal(env,user,'totp',c.totp_enc),value,now);
   if(step!==null){
    const used=await env.DB.prepare('UPDATE app_security SET last_step=? WHERE user_id=? AND last_step<? AND totp_enc=? RETURNING user_id').bind(step,user,step,c.totp_enc).first();accepted=!!used;
   }
  }else if(c.recovery_hash&&/^[A-Z2-7]{32}$/.test(normalizedRecovery(value))){
   const h=await digest(normalizedRecovery(value));
   if(timingEqual(h,c.recovery_hash)){accepted=!!(await env.DB.prepare('UPDATE app_security SET recovery_hash=NULL WHERE user_id=? AND recovery_hash=? RETURNING user_id').bind(user,h).first());usedRecovery=accepted}
  }
  if(!accepted){await record(env,user,'failed',now);return json({error:'Código incorrecto o ya utilizado. Espera al siguiente código del autenticador.'},401)}
  await env.DB.prepare('DELETE FROM app_attempts WHERE user_id=?').bind(user).run();
  await record(env,user,usedRecovery?'recovery':'unlocked',now);return issueSession(env,user,now,{usedRecovery});
 }
 if(endpoint==='lock'){
  if(session)await env.DB.prepare('DELETE FROM app_sessions WHERE user_id=? AND session_hash=?').bind(user,session.session_hash).run();
  return json({unlocked:false},200,{'Set-Cookie':clearCookie});
 }
 if(endpoint==='lock-all'){
  if(!session)return lockError();
  await env.DB.prepare('DELETE FROM app_sessions WHERE user_id=?').bind(user).run();await record(env,user,'locked_all',now);return json({unlocked:false},200,{'Set-Cookie':clearCookie});
 }
 if(endpoint==='touch'){
  if(!session)return lockError();const end=Math.min(now+IDLE,session.expires_at);
  const updated=await env.DB.prepare('UPDATE app_sessions SET idle_until=? WHERE session_hash=? AND user_id=? AND idle_until>? AND expires_at>? RETURNING idle_until,expires_at').bind(end,session.session_hash,user,now,now).first();
  return updated?json({idleUntil:updated.idle_until,expiresAt:updated.expires_at}):lockError();
 }
 return json({error:'Ruta no encontrada.'},404)
 }catch{return json({error:'No se pudo completar la comprobación de seguridad. Inténtalo de nuevo.'},503)}
}
export async function securedApi(req,env,identity){
 const path=new URL(req.url).pathname;
 if(path.startsWith('/api/security/'))return securityHandler(req,env,identity);
 if(!handlesGmail(path))return null;
 const user=getUser(identity,env);if(!user)return json({error:'Inicia sesión en Mi Energía.'},401);
 // OAuth callback is bound to the single-use PKCE state created while unlocked.
 if(path==='/oauth/gmail/callback')return gmailHandler(req,env,identity);
 // Old clients must never receive Google tokens, even if they still have cached JS.
 if(path==='/api/gmail/token')return json({error:'Actualiza Mi Energía. Los tokens ya no se entregan al navegador.'},410);
 try{if(!await activeSession(req,env,user))return lockError()}catch{return json({error:'Servicio de seguridad no disponible.'},503)}
 return gmailHandler(req,env,identity);
}
