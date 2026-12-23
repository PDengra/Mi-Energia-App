import {config} from './config.js';
import {permanentRequest,readGoogleCredential,callbackMessage,personalClientId,redirectUri} from './permanent-gmail-v9.js';
import {isIOSStandalone,oauthErrorMessage} from './google-auth-v8.js';
import {autoSyncDecision} from './auto-sync-v7.js';
import {pdfTextVariants} from './pdf-text-v4.js';
import {extractInvoice,extractPdfInvoice,mergeUnique,mergeRetry,summarize,billDate,isReady,gmailQuery,senderMatches,validDate} from './parser-v4.js';
const $=id=>document.getElementById(id),e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
const fmt=n=>new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(n);
const day=s=>validDate(s)?s.split('-').reverse().join('/'):'Sin fecha';
const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const STORE='mi-energia-portfolio-records',SETTINGS='mi-energia-portfolio-settings',LAST_SYNC='mi-energia-portfolio-last-success';const SCOPE='https://www.googleapis.com/auth/gmail.readonly';
const APP_CLIENT_ID=config.googleClientId;
const defaultSettings={clientId:APP_CLIENT_ID,supplier:'',sender:'',subject:'Factura',after:(new Date().getFullYear()-1)+'-01-01',pdfOnly:true,autoSync:true};
let rows=[],settings={...defaultSettings},token='',tokenExpiry=0,account='',busy=false,view='dashboard',chartType='total',demoMode=config.demoOnly,googleLoading=false;
let loadError='',lastAttempt=0,lastSync=0,authAttempt=0,authTimer=0,authPending=false;
let permanent={configured:false,connected:false},permanentBusy=false,permanentCheck=0,permanentMode=false;
const iosStandalone=isIOSStandalone(navigator,window.matchMedia.bind(window));
try{lastSync=Number(localStorage.getItem(LAST_SYNC)||0)||0}catch{}
try{const stored=JSON.parse(localStorage.getItem(STORE)||'[]'),prefs=JSON.parse(localStorage.getItem(SETTINGS)||'{}');if(Array.isArray(stored))rows=stored;if(prefs&&typeof prefs==='object')settings={...defaultSettings,...prefs}}catch{loadError='No se pudo leer el almacenamiento de este navegador.'}
function saveRows(next){try{localStorage.setItem(STORE,JSON.stringify(next));rows=next}catch{throw Error('No se pudieron guardar los datos en este dispositivo. Exporta una copia.')}render()}
function notify(message){$('notice').hidden=!message;$('notice').textContent=message||''}
function setScreen(screen){view=screen;document.querySelectorAll('.screen').forEach(el=>el.hidden=el.id!==screen);document.querySelectorAll('.bottom button').forEach(b=>b.classList.toggle('active',b.dataset.screen===screen));window.scrollTo({top:0,behavior:'instant'});if(screen==='settings')fillSettings();render()}
document.querySelectorAll('[data-screen]').forEach(b=>b.addEventListener('click',()=>setScreen(b.dataset.screen)));
const samples=[['2026-07-14',78.30,310],['2026-08-14',72.40,295],['2026-09-14',61.20,220],['2026-10-14',48.50,195],['2026-11-14',56.80,240],['2026-12-14',70.80,280]].map(([date,total,kwh],i)=>({id:'demo-'+i,supplier:'Ejemplo ficticio',date,periodEnd:'',total,kwh,status:'confirmed',warnings:[]}));
const currentRows=()=>demoMode?samples:rows;
function render(){
 const filter=$('yearFilter'),old=filter.value,years=[...new Set(currentRows().map(r=>billDate(r).slice(0,4)).filter(x=>/^\d{4}$/.test(x)))].sort().reverse();
 filter.innerHTML='<option value="">Todo</option>'+years.map(y=>'<option>'+e(y)+'</option>').join('');
 if(years.includes(old))filter.value=old;
 const s=summarize(currentRows(),filter.value);
 $('total').textContent=s.amountCount?money(s.total):'—';$('kwh').textContent=s.kwhCount?fmt(s.kwh):'—';$('average').textContent=s.amountCount?money(s.average):'—';$('latest').textContent=s.latest?money(s.latest.total):'—';
 $('totalNote').textContent=s.recordCount?s.amountCount+' de '+s.recordCount+' facturas con importe':'Todavía no hay facturas';$('consumptionNote').textContent=s.recordCount?s.kwhCount+' de '+s.recordCount+' facturas con consumo':'kWh facturados';$('metricNote').textContent=s.amountCount?'Media de '+s.amountCount+' facturas con importe':'Importe medio';
 $('demoBanner').hidden=!demoMode;$('demo').hidden=demoMode;$('reviewBanner').hidden=!s.pending;$('reviewText').textContent=s.pending+' factura'+(s.pending===1?'':'s')+' pendiente'+(s.pending===1?'':'s')+' de revisar';
 renderChart(s.months);
 const list=currentRows().slice().sort((a,b)=>billDate(b).localeCompare(billDate(a)));$('billEmpty').hidden=!!list.length;if(config.demoOnly)$('billEmpty').textContent='No hay facturas locales. Importa el PDF ficticio de ejemplo desde Archivos.';
 $('billList').innerHTML=list.map(r=>{
  const ready=isReady(r),label=r.status==='confirmed'?'Confirmada':ready?'Extraída · por verificar':'Pendiente de revisar';
  return '<article class="bill-row"><div><h3>'+e(r.supplier||'Factura de luz')+'</h3><time>'+e(day(billDate(r)))+'</time><span class="badge '+(ready?'':'pending')+'">'+e(label)+'</span>'+(r.invoiceNumber?'<small>Referencia: '+e(r.invoiceNumber)+'</small>':'')+(r.status==='pending'&&r.warnings?.length?'<small class="warning">'+e(r.warnings.join(' '))+'</small>':'')+'</div><div class="amount">'+(typeof r.total==='number'?e(money(r.total)):'—')+'<small>'+(typeof r.kwh==='number'?e(fmt(r.kwh))+' kWh':'Consumo sin confirmar')+'</small></div>'+(demoMode?'':'<div class="actions-row"><button data-edit="'+e(r.id)+'">Revisar / editar</button><button class="danger" data-delete="'+e(r.id)+'">Eliminar</button></div>')+'</article>';
 }).join('');
 const connected=!!token&&Date.now()<tokenExpiry;
 $('sync').hidden=config.demoOnly;$('retryPending').hidden=config.demoOnly;$('configurarCorreo').hidden=config.demoOnly;$('sync').textContent=connected||permanent.connected?'Sincronizar Gmail':settings.autoSync&&settings.clientId?'Autorizar y actualizar':'Sincronizar Gmail';
 $('lastSync').textContent=config.demoOnly?'Modo demostración: no se conecta a ninguna cuenta de Gmail.':lastSync?'Última actualización: '+new Date(lastSync).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'}):'Aún no hay una actualización registrada en esta versión.';$('connection').textContent=config.demoOnly?'Demo pública':connected?'Gmail conectado':'Gmail sin conectar';$('connection').classList.toggle('connected',connected);
 $('gmailState').textContent=connected?'Cuenta: '+(account||'verificando…'):'Sin autorización activa. Los datos guardados se pueden consultar.';
 $('sync').disabled=busy||demoMode;$('retryPending').disabled=busy||demoMode;$('connect').disabled=busy||authPending||permanentBusy; $('cancelAuth').hidden=!authPending;$('cancelAuthDashboard').hidden=!authPending; $('sync').disabled=busy||demoMode||authPending||permanentBusy; $('retryPending').disabled=busy||demoMode||authPending;$('disconnect').disabled=busy||!token||permanentMode;$('addManual').disabled=demoMode;$('importPdf').disabled=busy||demoMode;$('exportCsv').disabled=demoMode||!rows.length;
 renderPermanent();
}
function renderPermanent(){
 $('permanentPanel').hidden=config.demoOnly||!config.useBackend;$('temporaryPanel').hidden=config.demoOnly;$('filterPanel').hidden=config.demoOnly;
 $('permanentReady').textContent=permanent.connected?'Conexión automática activa · '+(permanent.email||'Gmail'):permanent.configured?'Credenciales guardadas. Falta autorizar Gmail una sola vez.':'Sin configurar. Puedes conservar la conexión temporal mientras tanto.';
 $('permanentConnect').hidden=!permanent.configured||permanent.connected;$('permanentConnect').disabled=permanentBusy||busy;
 $('permanentFile').disabled=permanentBusy||permanent.connected||busy;$('permanentUpload').disabled=permanentBusy||permanent.connected||busy; $('manualSecretPanel').hidden=permanent.connected; $('permanentSecret').disabled=permanentBusy||permanent.connected||busy; $('permanentSaveSecret').disabled=permanentBusy||permanent.connected||busy;
 $('permanentDisconnect').hidden=!permanent.configured;$('permanentDisconnect').disabled=permanentBusy||busy;
}
function permanentNotice(msg){$('permanentStatus').textContent=msg;}
async function checkPermanent(force=false){
 if(config.demoOnly||!config.useBackend||!force&&Date.now()-permanentCheck<15000)return;
 permanentCheck=Date.now();try{permanent=await permanentRequest('status');render()}catch{ /* The existing temporary connection remains available. */ }
}
async function restorePermanentToken(){
 if(!permanent.connected||permanentBusy)return false;
 if(permanentMode&&token&&Date.now()<tokenExpiry)return true;
 permanentBusy=true;render();
 try{const d=await permanentRequest('token',{});token=d.access_token;tokenExpiry=Date.now()+Math.max(0,Number(d.expires_in||3600)-30)*1000;account=d.email||permanent.email||'';permanentMode=true;return true}
 catch(err){if(err.reconnect){permanent.connected=false;token='';tokenExpiry=0;account='';permanentMode=false;}permanentNotice(err.message);$('syncStatus').textContent=err.message;return false}
 finally{permanentBusy=false;render()}
}
$('permanentClientId').textContent=personalClientId||'Configura tu propio ID';$('permanentRedirect').textContent=redirectUri;
$('permanentUpload').onclick=()=>$('permanentFile').click();
$('permanentFile').onchange=async()=>{
 const file=$('permanentFile').files[0];$('permanentFile').value='';if(!file||permanentBusy)return;
 permanentBusy=true;render();permanentNotice('Guardando las credenciales de forma segura…');
 try{if(file.size>8192)throw Error('El archivo JSON es demasiado grande.');const creds=readGoogleCredential(JSON.parse(await file.text()));permanent=await permanentRequest('config',creds);permanentNotice('Credenciales cifradas y guardadas. Pulsa Conectar Gmail automáticamente.');}
 catch(err){permanentNotice(err instanceof SyntaxError?'El archivo no es un JSON de Google válido.':err.message)}finally{permanentBusy=false;render()}
};
$('permanentSaveSecret').onclick=async()=>{
 if(config.demoOnly)return;
 if(permanentBusy||permanent.connected)return;
 const secret=$('permanentSecret').value.trim();
 if(!/^[-A-Za-z0-9_]{12,200}$/.test(secret)){permanentNotice('Pega el secreto de cliente completo que te muestra Google.');return}
 $('permanentSecret').value='';permanentBusy=true;render();permanentNotice('Guardando el secreto de forma segura…');
 try{permanent=await permanentRequest('config',{clientId:personalClientId,clientSecret:secret});permanentNotice('Secreto cifrado y guardado. Pulsa Conectar Gmail automáticamente.');}
 catch(err){permanentNotice(err.message+' Si es necesario, copia el secreto de nuevo desde Google.')}finally{permanentBusy=false;render()}
};
$('permanentConnect').onclick=async()=>{
 if(permanentBusy)return;permanentBusy=true;render();permanentNotice('Abriendo Google…');
 try{const d=await permanentRequest('start',{});const url=new URL(d.url);if(url.origin!=='https://accounts.google.com')throw Error('Dirección de Google inválida.');location.assign(url.href)}catch(err){permanentBusy=false;render();permanentNotice(err.message)}
};
$('permanentDisconnect').onclick=async()=>{
 if(permanentBusy||!confirm('¿Eliminar las credenciales y revocar la conexión automática de Gmail? Tus facturas locales se conservarán.'))return;
 permanentBusy=true;render();try{const d=await permanentRequest('disconnect',{});permanent=d;if(permanentMode){token='';tokenExpiry=0;account='';permanentMode=false}permanentNotice(d.revoked?'Conexión y credenciales eliminadas.':'Credenciales eliminadas. Si Google sigue mostrando acceso, revócalo desde tu cuenta de Google.')}catch(err){permanentNotice(err.message)}finally{permanentBusy=false;render()}
};
function renderChart(data){
 let chart=$('chart');chart.classList.toggle('consumption-chart',chartType==='kwh');data=data.filter(m=>chartType==='total'?m.totalCount:m.kwhCount);if(!data.length){chart.innerHTML='<p class="empty">No hay datos de esta métrica con fecha de facturación.</p>';return}
 const items=data.slice(-18),max=Math.max(...items.map(m=>Math.abs(m[chartType])),1);
 chart.innerHTML=items.map(m=>{const val=m[chartType],height=Math.max(3,Math.round(Math.abs(val)/max*104)),year=m.month.slice(0,4),mon=months[Number(m.month.slice(5,7))-1];return '<div class="bar-wrap" title="'+e(m.month)+' · '+e(chartType==='total'?money(val):fmt(val)+' kWh')+'"><span class="bar-value">'+e(chartType==='total'?fmt(val)+'€':fmt(val)+' kWh')+'</span><div class="bar '+(val<0?'rebate':'')+'" style="height:'+height+'px"></div><span class="bar-label">'+e(mon)+' '+e(year.slice(-2))+'</span></div>'}).join('')
}
$('yearFilter').onchange=render;document.querySelectorAll('.chartTab').forEach(b=>b.onclick=()=>{chartType=b.dataset.chart;document.querySelectorAll('.chartTab').forEach(x=>x.classList.toggle('selected',x===b));render()});
$('demo').onclick=()=>{demoMode=true;render()};$('leaveDemo').onclick=()=>{demoMode=false;render();if(config.demoOnly)setScreen('bills');maybeAutoSync()};
function fillSettings(){for(const key of ['clientId','supplier','sender','subject','after'])$(key).value=settings[key]||'';$('pdfOnly').checked=!!settings.pdfOnly;$('autoSync').checked=settings.autoSync!==false;$('origin').textContent=location.origin;$('iosAuthHelp').hidden=!iosStandalone}
function readSettings(){return {clientId:$('clientId').value.replace(/\s+/g,''),supplier:$('supplier').value.trim().slice(0,80),sender:$('sender').value.trim(),subject:$('subject').value.trim().slice(0,80),after:$('after').value,pdfOnly:$('pdfOnly').checked,autoSync:$('autoSync').checked}}
function persistSettings(){
 const next=readSettings();if(next.clientId&&!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(next.clientId))throw Error('El Client ID debe terminar en .apps.googleusercontent.com.');
 if(next.sender)gmailQuery(next);if(next.after&&!validDate(next.after))throw Error('Fecha incorrecta.');
 if(settings.clientId!==next.clientId){token='';account='';tokenExpiry=0}
 localStorage.setItem(SETTINGS,JSON.stringify(next));settings=next;$('settingsStatus').textContent='Ajustes guardados en este dispositivo.';render();
}
$('saveSettings').onclick=()=>{try{persistSettings();maybeAutoSync({force:true})}catch(err){$('settingsStatus').textContent=err.message}};
$('copyOrigin').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin);$('settingsStatus').textContent='Origen copiado.'}catch{$('settingsStatus').textContent='Copia manualmente el origen de la línea inferior.'}};
function authStatus(message,{error=false}={}){
 $('authStatus').textContent=message; $('authStatus').classList.toggle('auth-error',error);$('authStatus').hidden=!message;
 if(view!=='settings'&&(error||authPending||message.startsWith('Intento cancelado'))) $('syncStatus').textContent=message;
 if(error){$('authFallback').hidden=false;notify(message)}
}
function finishAuth(attempt){if(attempt!==authAttempt)return false;clearTimeout(authTimer);authPending=false;authAttempt++;render();return true}
function failAuth(attempt,type){if(attempt!==authAttempt)return;token='';tokenExpiry=0;account='';if(finishAuth(attempt))authStatus(oauthErrorMessage(type)+' '+(iosStandalone?'Abre Mi Energía en Safari con el acceso directo indicado abajo.':'Vuelve a intentarlo en Safari o permite ventanas emergentes para esta página.'),{error:true})}
function loadGoogle(){
 if(config.demoOnly||window.google?.accounts?.oauth2||googleLoading)return;
 googleLoading=true;const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;
 const failed=()=>{googleLoading=false;script.remove();authStatus('No se pudo cargar Google. Comprueba tu conexión y pulsa Conectar Gmail de nuevo.',{error:true})};
 const loadingTimer=setTimeout(()=>{if(googleLoading)failed()},15000);
 script.onload=()=>{clearTimeout(loadingTimer);googleLoading=false;if(!window.google?.accounts?.oauth2){failed();return}if(!authPending)authStatus('Google preparado. Pulsa Conectar Gmail para autorizar.');};
 script.onerror=()=>{clearTimeout(loadingTimer);failed()};document.head.append(script);
}
function getToken(thenSync=false){
 if(config.demoOnly)return;
 if(busy||authPending)return;
 if(!settings.clientId){setScreen('settings');authStatus('Pulsa Usar ID configurado o introduce tu Client ID de Google.',{error:true});return}
 if(!window.google?.accounts?.oauth2){loadGoogle();authStatus('Google se está cargando. Cuando esté preparado, vuelve a pulsar el botón.');return}
 const attempt=++authAttempt;authPending=true;notify('');authStatus('Esperando autorización de Google… Si no aparece, puedes cancelar el intento.');render();
 authTimer=setTimeout(()=>failAuth(attempt,'timeout'),90000);
 try{
 const client=window.google.accounts.oauth2.initTokenClient({client_id:settings.clientId,scope:SCOPE,include_granted_scopes:false,callback:async resp=>{
  if(attempt!==authAttempt)return;
  if(resp.error||!resp.access_token){failAuth(attempt,resp.error);return}
  if(!window.google.accounts.oauth2.hasGrantedAllScopes(resp,SCOPE)){failAuth(attempt,'access_denied');return}
  permanentMode=false;token=resp.access_token;tokenExpiry=Date.now()+Math.max(0,Number(resp.expires_in||3600)-30)*1000;
  try{const profile=await gmail('users/me/profile');if(!finishAuth(attempt))return;account=profile.emailAddress||'';render();$('authFallback').hidden=true;authStatus('Gmail conectado correctamente.');notify('Gmail conectado. Solo se consultará el remitente configurado.');if(thenSync)await syncGmail();else if(settings.autoSync&&settings.sender)await maybeAutoSync({force:true})}catch(err){if(!finishAuth(attempt))return;token='';tokenExpiry=0;account='';render();authStatus(err.message,{error:true})}
 },error_callback:err=>failAuth(attempt,err.type)});
 client.requestAccessToken({prompt:thenSync?'':'select_account'});
 }catch{failAuth(attempt,'unknown')}
}
$('connect').onclick=()=>{try{persistSettings();if(permanent.connected){void syncGmail();return}getToken()}catch(err){authStatus(err.message,{error:true})}};
$('cancelAuthDashboard').onclick=$('cancelAuth').onclick=()=>{if(authPending){token='';tokenExpiry=0;account='';finishAuth(authAttempt);authStatus('Intento cancelado. Puedes volver a conectar.',{error:true})}};
$('useConfiguredId').onclick=()=>{$('clientId').value=APP_CLIENT_ID;authStatus('ID configurado. Pulsa Conectar Gmail.');};
$('copySafariLink').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/');authStatus('Dirección copiada. Pégala en Safari para conectar.')}catch{authStatus('Abre Safari y escribe la dirección de Mi Energía indicada abajo.')}};
$('safariAddress').textContent=location.origin+'/';
$('disconnect').onclick=()=>{const t=token;token='';tokenExpiry=0;account='';try{if(t&&google?.accounts?.oauth2)google.accounts.oauth2.revoke(t,()=>{})}catch{}render();notify('Gmail desconectado. Las facturas guardadas se conservan.')};
async function gmail(path,params={}){
 if(!token||Date.now()>=tokenExpiry)throw Error('La autorización de Gmail ha caducado. Reconecta para continuar.');
 const url=new URL('https://gmail.googleapis.com/gmail/v1/'+path);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!=='')url.searchParams.set(k,String(v));
 const res=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit'});
 if(res.status===401){token='';tokenExpiry=0;account='';render();throw Error('La autorización de Gmail ha caducado. Vuelve a conectar.')}
 if(res.status===403)throw Error('Gmail ha denegado la lectura. Comprueba que la API está habilitada y que tu cuenta es usuaria de prueba.');
 if(!res.ok)throw Error('Gmail devolvió un error '+res.status+'. No se modificó ningún correo.');
 return res.json();
}
function base64Bytes(data){const str=String(data||'').replace(/-/g,'+').replace(/_/g,'/');const raw=atob(str.padEnd(Math.ceil(str.length/4)*4,'='));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
function flatten(part){return [part,...(part?.parts||[]).flatMap(flatten)].filter(Boolean)}
async function hashBytes(bytes){if(!crypto.subtle)return '';return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('')}
function pendingInvoice(meta,message){const x=extractInvoice('',meta);x.warnings=[message];return x}
async function fromPdf(bytes,meta){const hash=await hashBytes(bytes);try{return extractPdfInvoice(await pdfTextVariants(bytes),{...meta,hash})}catch(err){return pendingInvoice({...meta,hash},err.message||'No se pudo leer este PDF.')}}
function emailDate(n){const d=new Date(Number(n));return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):''}
async function syncGmail({automatic=false}={}){
 if(config.demoOnly)return;
 if(busy||demoMode||authPending||permanentBusy)return;let query;try{query=gmailQuery(settings)}catch(err){setScreen('settings');notify(err.message);return}
 if(!token||Date.now()>=tokenExpiry){if(permanent.connected){if(!await restorePermanentToken())return}else{if(!automatic)getToken(true);else $('syncStatus').textContent='Toca Autorizar y actualizar para recuperar el acceso de Google.';return}}
 lastAttempt=Date.now();busy=true;render();$('syncStatus').textContent=automatic?'Actualizando automáticamente tus facturas…':'Buscando facturas del remitente indicado…';let imported=0,duplicates=0,checked=0,reprocessed=0,truncated=false;
 try{
  const ids=[];let pageToken='';do{const data=await gmail('users/me/messages',{q:query,maxResults:Math.min(100,250-ids.length),pageToken});ids.push(...(data.messages||[]));pageToken=data.nextPageToken||'';if(ids.length>=250){truncated=!!pageToken;break}}while(pageToken);
  for(const entry of ids){const message=await gmail('users/me/messages/'+encodeURIComponent(entry.id),{format:'full'}),headers=message.payload?.headers||[],field=name=>headers.find(x=>x.name.toLowerCase()===name)?.value||'';
   if(!senderMatches(field('from'),settings.sender)||settings.subject&&!field('subject').toLowerCase().includes(settings.subject.toLowerCase()))continue;
   checked++;$('syncStatus').textContent='Procesando correo '+checked+' de '+ids.length+'…';
   const parts=flatten(message.payload),pdfs=parts.filter(p=>p.mimeType==='application/pdf'||/\.pdf$/i.test(p.filename||'')),added=[];
   for(const [index,part] of pdfs.entries()){
    const key='gmail:'+entry.id+':'+(part.partId||index);if(rows.some(r=>r.sourceKey===key&&isReady(r))){duplicates++;continue}
    const meta={supplier:settings.supplier||settings.sender,sourceSender:settings.sender,receivedDate:emailDate(message.internalDate),source:'gmail',sourceKey:key,fileName:part.filename||'Factura PDF'};
    if((part.body?.size||0)>20*1024*1024){added.push(pendingInvoice(meta,'PDF mayor de 20 MB.'));continue}
    try{const data=part.body?.data||(part.body?.attachmentId?(await gmail('users/me/messages/'+encodeURIComponent(entry.id)+'/attachments/'+encodeURIComponent(part.body.attachmentId))).data:'');
     if(!data)throw Error('El PDF no contiene datos descargables.');added.push(await fromPdf(base64Bytes(data),meta))
    }catch(err){added.push(pendingInvoice(meta,err.message||'Error al leer el adjunto.'))}
   }
   if(!pdfs.length&&!settings.pdfOnly){
    const key='gmail:'+entry.id+':body';if(rows.some(r=>r.sourceKey===key&&isReady(r))){duplicates++;continue}
    const meta={supplier:settings.supplier||settings.sender,sourceSender:settings.sender,receivedDate:emailDate(message.internalDate),source:'gmail',sourceKey:key,fileName:'Cuerpo del correo'};
    let b=parts.find(p=>p.mimeType==='text/plain'&&p.body?.data)||parts.find(p=>p.mimeType==='text/html'&&p.body?.data);
    if(b){let text=new TextDecoder().decode(base64Bytes(b.body.data));if(b.mimeType==='text/html'){const doc=new DOMParser().parseFromString(text,'text/html');doc.querySelectorAll('script,style').forEach(n=>n.remove());text=doc.body.textContent||''}added.push(extractInvoice(text,meta))}
    else added.push(pendingInvoice(meta,'El cuerpo del correo no contiene texto legible.'));
   }
   if(added.length){const merged=mergeRetry(rows,added);duplicates+=merged.duplicates;imported+=merged.inserted;reprocessed+=merged.updated;saveRows(merged.rows)}
  }
  lastSync=Date.now();try{localStorage.setItem(LAST_SYNC,String(lastSync))}catch{}
  $('syncStatus').textContent=checked+' correos coincidentes · '+imported+' facturas nuevas · '+reprocessed+' reanalizadas · '+duplicates+' duplicadas · '+rows.filter(r=>typeof r.kwh==='number').length+' facturas con kWh'+(truncated?' · límite de 250 correos, cambia la fecha inicial si necesitas más.':'');
  if(!checked)notify('No se encontraron correos que coincidan. Comprueba remitente, asunto y fecha inicial.');else if(automatic&&!imported&&!reprocessed)notify('Facturas al día. No hay nuevas.');else notify('Sincronización terminada. Los registros incompletos aparecen en Facturas para revisar.');
 }catch(err){$('syncStatus').textContent='Sincronización interrumpida. Las facturas ya guardadas se conservan.';notify(err.message)}
 finally{busy=false;render()}
}
async function maybeAutoSync({force=false}={}){
 if(config.demoOnly)return;
 if(authPending||permanentBusy||busy||demoMode||document.visibilityState!=='visible')return;
 await checkPermanent(force);
 if(permanent.connected&&settings.autoSync!==false&&settings.sender){if(!await restorePermanentToken())return;}
 const decision=autoSyncDecision({enabled:settings.autoSync!==false,configured:!!settings.clientId&&!!settings.sender,visible:document.visibilityState==='visible',busy,demo:demoMode,hasToken:!!token,hasAccount:!!account,expiresAt:tokenExpiry,lastAttempt:force?0:lastAttempt});
 if(decision==='sync'){await syncGmail({automatic:true});return}
 if(decision==='authorize'){$('syncStatus').textContent='Actualización automática activada. Google requiere que autorices la sesión para continuar.';render()}
 if(decision==='disabled')$('syncStatus').textContent='Actualización automática desactivada. Puedes sincronizar manualmente.';
}
$('sync').onclick=()=>syncGmail();$('retryPending').onclick=()=>syncGmail();
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void maybeAutoSync()});
window.addEventListener('pageshow',()=>void maybeAutoSync());
window.addEventListener('online',()=>void maybeAutoSync());
window.addEventListener('focus',()=>void maybeAutoSync());

$('importPdf').onclick=()=>$('pdfInput').click();
$('pdfInput').onchange=async()=>{
 if(busy||demoMode)return;const files=[...$('pdfInput').files];$('pdfInput').value='';if(!files.length)return;
 busy=true;render();let imported=0,dup=0;try{for(const f of files){notify('Leyendo '+f.name+' en tu dispositivo…');const meta={supplier:settings.supplier||'',source:'manual',fileName:f.name};const item=await fromPdf(new Uint8Array(await f.arrayBuffer()),meta);const merged=mergeRetry(rows,[item]);dup+=merged.duplicates;imported+=merged.inserted+merged.updated;saveRows(merged.rows)}notify(imported+' PDF añadidos o actualizados · '+dup+' duplicados. Revisa los datos extraídos.')}catch(err){notify(err.message)}finally{busy=false;render()}
};
function openEdit(record){const x=record||{};$('editTitle').textContent=record?'Revisar factura':'Añadir factura';$('editWarnings').textContent=(x.warnings||[]).join(' ')||'Comprueba los datos con la factura original.';$('editId').value=x.id||'';$('editSupplier').value=x.supplier||settings.supplier||'';$('editNumber').value=x.invoiceNumber||'';$('editDate').value=x.date||'';$('editStart').value=x.periodStart||'';$('editEnd').value=x.periodEnd||'';$('editTotal').value=x.total??'';$('editKwh').value=x.kwh??'';$('editError').textContent='';$('editDialog').showModal()}
$('addManual').onclick=()=>openEdit(null);$('closeEdit').onclick=()=>$('editDialog').close();
$('billForm').onsubmit=ev=>{
 ev.preventDefault();const date=$('editDate').value,start=$('editStart').value,end=$('editEnd').value,total=Number($('editTotal').value),kwh=Number($('editKwh').value);
 if(!validDate(end||date)||date&&!validDate(date)||start&&!validDate(start)||end&&!validDate(end)||start&&end&&start>end||!Number.isFinite(total)||!Number.isFinite(kwh)||kwh<0||!$('editTotal').value||!$('editKwh').value){$('editError').textContent='Comprueba las fechas, el importe y el consumo.';return}
 const old=rows.find(x=>x.id===$('editId').value),next={...(old||{id:crypto.randomUUID?.()||String(Date.now()),source:'manual',sourceKey:'',hash:'',fileName:'Entrada manual',receivedDate:''}),supplier:$('editSupplier').value.trim().slice(0,80),invoiceNumber:$('editNumber').value.trim().slice(0,80),date,periodStart:start,periodEnd:end,total,kwh,status:'confirmed',warnings:[]};
 try{saveRows(old?rows.map(r=>r.id===old.id?next:r):[...rows,next]);$('editDialog').close();notify('Factura guardada.' )}catch(err){$('editError').textContent=err.message}
};
$('billList').onclick=ev=>{const b=ev.target.closest('button');if(!b||demoMode)return;if(b.dataset.edit)openEdit(rows.find(x=>x.id===b.dataset.edit));if(b.dataset.delete&&confirm('¿Eliminar esta factura del historial de este dispositivo?')){try{saveRows(rows.filter(r=>r.id!==b.dataset.delete));notify('Factura eliminada.')}catch(err){notify(err.message)}}};
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
const csvCell=s=>'"'+String(s??'').replace(/^[=+@-](?=\D)/,"'$&").replace(/"/g,'""')+'"';
$('exportCsv').onclick=()=>{const data=[['Compañía','Factura','Emisión','Desde','Hasta','Importe EUR','Consumo kWh','Estado'],...rows.map(r=>[r.supplier,r.invoiceNumber,r.date,r.periodStart,r.periodEnd,r.total===null?'':String(r.total).replace('.',','),r.kwh===null?'':String(r.kwh).replace('.',','),r.status])];download('facturas-luz.csv','\ufeff'+data.map(row=>row.map(csvCell).join(';')).join('\n'),'text/csv;charset=utf-8')};
$('backup').onclick=()=>download('mi-energia-copia.json',JSON.stringify({version:1,records:rows},null,2),'application/json');
$('restore').onclick=()=>$('backupFile').click();
$('backupFile').onchange=async()=>{try{const f=$('backupFile').files[0];$('backupFile').value='';if(!f)return;if(f.size>5*1024*1024)throw Error('Copia demasiado grande.');const data=JSON.parse(await f.text());if(data.version!==1||!Array.isArray(data.records)||data.records.length>10000)throw Error('Formato de copia no reconocido.');
 const imported=data.records.map(r=>{if(!r||typeof r.id!=='string'||!['pending','extracted','confirmed'].includes(r.status))throw Error('Copia inválida.');let x={};for(const k of ['id','supplier','invoiceNumber','fileName','source','sourceKey','hash'])x[k]=String(r[k]||'').slice(0,250);for(const k of ['date','periodStart','periodEnd','receivedDate'])x[k]=validDate(r[k])?r[k]:'';x.total=typeof r.total==='number'&&Number.isFinite(r.total)?r.total:null;x.kwh=typeof r.kwh==='number'&&Number.isFinite(r.kwh)&&r.kwh>=0?r.kwh:null;x.status=r.status;x.warnings=Array.isArray(r.warnings)?r.warnings.map(w=>String(w).slice(0,150)).slice(0,5):[];return x});
 const ids=new Set(rows.map(r=>r.id)),merged=mergeUnique(rows,imported.filter(r=>!ids.has(r.id)));if(confirm('¿Añadir '+(merged.rows.length-rows.length)+' facturas de esta copia sin borrar las existentes?')){saveRows(merged.rows);notify('Copia importada.')}}
 catch(err){notify(err.message)}};
$('clear').onclick=()=>{if(confirm('¿Borrar todo el historial local? No se eliminará ningún correo de Gmail.')){try{saveRows([]);notify('Historial local eliminado.')}catch(err){notify(err.message)}}};
if(config.demoOnly){$('demoInfo').hidden=false;$('syncStatus').textContent='Ejemplos ficticios. El análisis PDF se ejecuta en tu dispositivo.';$('privacyDescription').textContent='La demo no solicita acceso al correo ni utiliza credenciales. Los campos importados permanecen localmente en este navegador; no se envían a ningún servidor.';}
fillSettings();render();if(loadError)notify(loadError);loadGoogle();
const reached=config.demoOnly?null:new URLSearchParams(location.search).get('gmail');if(reached){history.replaceState(null,'',location.pathname);setScreen('settings');permanentNotice(callbackMessage(reached));}
void maybeAutoSync({force:!!reached});
if('serviceWorker' in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js').catch(()=>{});
