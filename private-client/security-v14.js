import {initializeVault,clearVault} from './local-vault-v12.js';
const $=id=>document.getElementById(id);
let unlocked=false,idleUntil=0,expiresAt=0,timer=0,lastTouch=0,checking=false,loaded=false,setupPending=false;
const FORCE='mi-energia-force-lock';
const status=(msg,err=false)=>{$('securityStatus').textContent=msg;$('securityStatus').classList.toggle('auth-error',err)};
export async function securityCall(endpoint,body){
 const opts={cache:'no-store',credentials:'same-origin'};if(body!==undefined){opts.method='POST';opts.headers={'Content-Type':'application/json'};opts.body=JSON.stringify(body)}
 const r=await fetch('/api/security/'+endpoint,opts);let data;try{data=await r.json()}catch{data={error:'No se pudo verificar el acceso.'}}if(!r.ok){const err=Error(data.error||'No se pudo verificar el acceso.');err.status=r.status;throw err}return data;
}
function force(flag){try{if(flag)sessionStorage.setItem(FORCE,'1');else sessionStorage.removeItem(FORCE)}catch{}}
function isForced(){try{return sessionStorage.getItem(FORCE)==='1'}catch{return false}}
function schedule(){clearTimeout(timer);if(unlocked)timer=setTimeout(()=>void lockApp(),Math.max(1,Math.min(idleUntil,expiresAt)-Date.now()));}
function applyExpiry(d){idleUntil=d.idleUntil;expiresAt=d.expiresAt;schedule()}
function showGate(configured){$('securityGate').hidden=false;$('app').hidden=true;$('securitySetup').hidden=configured;$('unlockForm').hidden=!configured;$('securityEnroll').hidden=true;setupPending=false;}
function showSetup(secret,recovery){
 setupPending=true;$('securitySetup').hidden=true;$('unlockForm').hidden=true;$('securityEnroll').hidden=false;$('totpSecret').textContent=secret;$('recoveryKey').textContent=recovery;$('enrollCode').value='';$('recoverySaved').checked=false;
 status('Añade la clave al autenticador y guarda la clave de recuperación antes de continuar.');
}
function wipeSetup(){$('totpSecret').textContent='';$('recoveryKey').textContent='';$('enrollCode').value='';$('recoverySaved').checked=false;setupPending=false}
async function openApp(){
 const d=await securityCall('session');await initializeVault(d.key);d.key='';unlocked=true;applyExpiry(d);force(false);wipeSetup();
 try{
  if(!loaded){await import('./app-v14.js');loaded=true}
  $('securityGate').hidden=true;$('app').hidden=false;document.dispatchEvent(new Event('energia-unlocked'));void refreshEvents();
 }catch(err){unlocked=false;clearVault();if($('editDialog').open)$('editDialog').close();$('app').hidden=true;$('securityGate').hidden=false;wipeSetup();status('No se pudo abrir el historial cifrado: '+err.message,true)}
}
async function start(){
 try{const d=await securityCall('status');if(d.unlocked&&!isForced()){await openApp();return}
  showGate(d.configured);status(d.lockedUntil>Date.now()?'Demasiados intentos. Podrás volver a intentarlo a las '+new Date(d.lockedUntil).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}):d.configured?'Introduce el código de tu autenticador o tu clave de recuperación.':'Activa el segundo factor antes de acceder a Gmail y a tus facturas.');
 }catch(err){$('securitySetup').hidden=true;$('unlockForm').hidden=true;$('securityEnroll').hidden=true;status(err.message+' Comprueba tu conexión e inicia sesión si es necesario.',true)}
}
async function beginSetup(){
 try{const d=await securityCall('setup',{});showSetup(d.secret,d.recovery)}catch(err){status(err.message,true)}
}
$('setupSecurity').onclick=beginSetup;
$('cancelEnroll').onclick=()=>{wipeSetup();showGate(loaded);if(loaded&&unlocked){$('securityGate').hidden=true;$('app').hidden=false}else void start()};
$('enrollForm').onsubmit=async ev=>{ev.preventDefault();if(!setupPending||!$('recoverySaved').checked){status('Confirma que has guardado la clave de recuperación.',true);return}
 const code=$('enrollCode').value.trim();$('enrollCode').value='';$('activateSecurity').disabled=true;
 try{await securityCall('activate',{code});if(loaded){wipeSetup();force(false);location.reload();return}await openApp()}catch(err){status(err.message,true)}finally{$('activateSecurity').disabled=false}
};
$('unlockForm').onsubmit=async ev=>{ev.preventDefault();const code=$('unlockCode').value.trim();$('unlockCode').value='';$('unlockSecurity').disabled=true;
 try{const result=await securityCall('unlock',{code});force(false);await openApp();if(result.usedRecovery){$('notice').hidden=false;$('notice').textContent='Has utilizado tu clave de recuperación. Ve a Ajustes → Cambiar autenticador y clave de recuperación para generar otra.';}}catch(err){status(err.message,true)}finally{$('unlockSecurity').disabled=false}
};
$('securityRetry').onclick=()=>void start();
export async function lockApp(all=false,server=true){
 if(!unlocked&&!loaded)return;unlocked=false;force(true);clearTimeout(timer);clearVault();if($('editDialog').open)$('editDialog').close();$('app').hidden=true;$('securityGate').hidden=false;wipeSetup();
 try{if(server)await Promise.race([securityCall(all?'lock-all':'lock',{}),new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout')),2500))])}catch{}finally{location.reload()}
}
export const isUnlocked=()=>unlocked&&Date.now()<Math.min(idleUntil,expiresAt);
async function touch(event){
 if(!event.isTrusted||!unlocked||Date.now()-lastTouch<30000)return;if(!isUnlocked()){void lockApp();return}
 lastTouch=Date.now();try{applyExpiry(await securityCall('touch',{}))}catch(err){if(err.status===423)void lockApp(false,false)}
}
async function verify(){
 if(!unlocked||checking||document.visibilityState==='hidden')return;if(!isUnlocked()){void lockApp();return}
 checking=true;try{const d=await securityCall('status');if(!d.unlocked){void lockApp(false,false);return}applyExpiry(d)}catch{ /* Local timer still expires; no insecure server requests are possible. */ }finally{checking=false}
}
for(const type of ['pointerdown','keydown','touchstart'])document.addEventListener(type,touch,{passive:true});
document.addEventListener('visibilitychange',verify);window.addEventListener('focus',verify);window.addEventListener('pageshow',verify);setInterval(verify,60000);
$('quickLock').onclick=()=>void lockApp();
$('lockNow').onclick=()=>void lockApp();$('lockAll').onclick=()=>{if(confirm('¿Bloquear Mi Energía en todos tus dispositivos? No se cerrará tu conexión de Gmail.'))void lockApp(true)};
$('rotateAuthenticator').onclick=()=>{if(!confirm('¿Configurar un nuevo autenticador? El anterior seguirá siendo válido hasta confirmar el nuevo.'))return;$('app').hidden=true;$('securityGate').hidden=false;void beginSetup()};
const eventLabels={enabled:'Protección activada',rotated:'Autenticador renovado',unlocked:'Acceso correcto',recovery:'Acceso con clave de recuperación',failed:'Código incorrecto',blocked:'Intento limitado',locked_all:'Sesiones bloqueadas'};
async function refreshEvents(){if(!unlocked)return;try{const d=await securityCall('events');const list=$('securityEvents');list.replaceChildren();for(const ev of d.events||[]){const li=document.createElement('li');li.textContent=(eventLabels[ev.event]||'Evento de seguridad')+' · '+new Date(ev.at).toLocaleString('es-ES');list.append(li)}if(!list.children.length)list.textContent='Todavía no hay eventos.'}catch{}}
$('refreshEvents').onclick=refreshEvents;
// Exclude all sensitive requests and credentials from the service worker cache.
void start();
if('serviceWorker' in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js').catch(()=>{});
